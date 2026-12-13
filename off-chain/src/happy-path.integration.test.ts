import { type Budget, type MeshWallet, TxBuilder } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import {
  type AccountInstance,
  type AccountState,
  buildAddPermission,
  buildApplyMembers,
  buildCreateAccount,
  buildDeposit,
  buildMintTusdm,
  buildOwnerPay,
  buildProposeMembers,
  buildPull,
  buildRevoke,
  buildUnsigned,
  fetchAccountState,
  lovelaceToDeposit,
  membersWith,
  membersWithout,
  ONE_TUSDM,
  type Payer,
  paymentKeyHash,
  periodStart,
  pullParts,
  type PullTerms,
  signAndSubmit,
  type Tusdm,
  tusdm,
  type UnsignedTx,
} from "./index.js";
import { waitForTx, waitUntil } from "./node.js";
import {
  canRunOnDevnet,
  devnetBuilder,
  devnetProvider,
  freshWallet,
  missingForDevnet,
} from "./testing/devnet.js";

// End-to-end test of the happy path on a real local devnet (Yaci DevKit), with
// the compiled Smart Wallet and Settings of ContractsLibrary next to our two
// validators:
//
//   create the account → mint and deposit tUSDM → subscribe to merchant B →
//   B charges period 0 → B charges period 1 → the owner revokes → B's next
//   charge fails → the owner pays a third party.
//
// Plus one rejection: a second charge in a period that was already charged.
// The full battery of attacks is a separate test.
//
// It runs only when a devnet is up and the blueprint is bundled, and skips
// otherwise (see ./testing/devnet.ts). This file ends in `.test.ts`, so it is
// excluded from the library build (tsconfig) and never reaches the importable
// package.

if (missingForDevnet !== null) {
  describe("OneSign on a Yaci devnet", () => {
    it("must run under CARDANO_INIT_REQUIRE_DEVNET (devnet is live)", () => {
      throw new Error(missingForDevnet!);
    });
  });
}

// Short times, so the test is quick: a plan of 20 tUSDM every 20 seconds, and
// no delay between proposing members and applying them.
const PERIOD_MS = 20_000;
const APPLY_DELAY_MS = 0;
const MAX_PERMISSIONS = 3;
/** How long a proposal stays valid: the apply has to wait for this window. */
const PROPOSE_TTL_MS = 8_000;
/** Period 0 starts this long after the sign-up, once B is a member. */
const START_IN_MS = 25_000;
const PLAN_AMOUNT = 20n * ONE_TUSDM;

/** What the test measures of each transaction it submits. */
type Measure = {
  tx: string;
  bytes: number;
  fee: bigint;
  mem: bigint;
  steps: bigint;
};

(canRunOnDevnet ? describe : describe.skip)("OneSign on a Yaci devnet", () => {
  const provider = devnetProvider();
  const measures: Measure[] = [];

  // Throwaway actors: no seed phrase is needed, the devnet faucet funds them.
  let builder: TxBuilder;
  let owner: MeshWallet;
  let merchant: MeshWallet;
  let team: MeshWallet;
  let ownerAddress: string;
  let merchantAddress: string;
  let teamAddress: string;
  let thirdPartyAddress: string;
  let token: Tusdm;
  let instance: AccountInstance;
  /** The start of period 0 of merchant B's plan. */
  let planStart: number;

  /** The payer of a build: an address and its UTxOs, read past any cache. */
  const payerOf = (address: string): Promise<Payer> => builder.readPayer(address);

  /** What B sold: the plan the permission is added with. */
  const sold = (): PullTerms => ({
    payee: merchantAddress,
    asset: token,
    amount: PLAN_AMOUNT,
    periodMs: PERIOD_MS,
  });
  const readState = (): Promise<AccountState> =>
    fetchAccountState(provider, instance, builder);

  /**
   * Sign, submit and wait until the transaction is on chain and every address
   * in `seenAt` lists its outputs, so the next read is not stale.
   */
  async function submit(
    name: string,
    tx: UnsignedTx,
    signers: MeshWallet[],
    seenAt: string[],
  ): Promise<string> {
    const txHash = await signAndSubmit(tx, signers);
    measures.push({
      tx: name,
      bytes: tx.built.signedTx!.length / 2,
      fee: tx.fee,
      mem: tx.exUnits.mem,
      steps: tx.exUnits.steps,
    });
    await waitForTx(provider, txHash, undefined, 120_000);
    for (const address of seenAt) await waitForTx(provider, txHash, address, 120_000);
    return txHash;
  }

  const tusdmOf = (state: AccountState): bigint => state.tokens[token.unit] ?? 0n;

  /**
   * A charge the scripts must reject, assembled without the builder's own
   * checks. It is tried twice:
   *
   *   1. built normally: the builder evaluates the scripts, and
   *      `pull_permissions` fails;
   *   2. built without evaluating, signed and submitted: the node runs the
   *      scripts itself and refuses the transaction.
   */
  async function expectChargeRejected(
    state: AccountState,
    charge: { index: number; period: number; validFrom: number; validUntil: number },
  ): Promise<void> {
    const payer = await payerOf(merchantAddress);
    await expect(
      buildUnsigned(builder, pullParts(state, charge), payer),
    ).rejects.toMatchObject({
      code: "EVALUATION_FAILED",
      message: expect.stringContaining(instance.pullPermissions.scriptHash),
    });

    const blind = new TxBuilder({ network: builder.network, provider, evaluator: null });
    const forced = await buildUnsigned(
      blind,
      pullParts(state, { ...charge, budgets }),
      payer,
    );
    const refusal = await signAndSubmit(forced, [merchant]).then(
      () => null,
      (error: unknown) => error as { code?: string; cause?: unknown },
    );
    expect(refusal).toMatchObject({ code: "REJECTED" });
    const cause = refusal?.cause;
    const reason = cause instanceof Error ? cause.message : JSON.stringify(cause);
    // The transaction claims its scripts pass, and they do not.
    expect(reason).toMatch(/ValidationTagMismatch/);
    expect(reason).toMatch(/PlutusFailure/);
  }

  async function tusdmAt(address: string): Promise<bigint> {
    const utxos = await provider.fetchAddressUTxOs(address);
    return utxos
      .flatMap((utxo) => utxo.output.amount)
      .filter((asset) => asset.unit === token.unit)
      .reduce((sum, asset) => sum + BigInt(asset.quantity), 0n);
  }

  it("funds the actors from the faucet", async () => {
    builder = await devnetBuilder(provider);

    // One at a time: the faucet spends one UTxO of its own per top-up.
    owner = await freshWallet(provider, ["1000", "1000"]);
    merchant = await freshWallet(provider, ["1000", "1000"]);
    team = await freshWallet(provider, ["1000"]);
    ownerAddress = await owner.getChangeAddress();
    merchantAddress = await merchant.getChangeAddress();
    teamAddress = await team.getChangeAddress();
    thirdPartyAddress = await (await freshWallet(provider, [])).getChangeAddress();
    token = tusdm(paymentKeyHash(teamAddress));
  }, 180_000);

  it("creates the account: launches the Settings, then mints the wallet", async () => {
    const created = await buildCreateAccount(builder, {
      payer: await payerOf(ownerAddress),
      applyDelayMs: APPLY_DELAY_MS,
      minPeriodMs: PERIOD_MS,
      maxPermissions: MAX_PERMISSIONS,
    });
    instance = created.instance;
    expect(created.launch.requiredSigners).toEqual([instance.params.owner]);

    // The mint is built on top of the launch: they go out one after the other.
    await signAndSubmit(created.launch, [owner]);
    measures.push({
      tx: "createAccount (1/2: launch Settings)",
      bytes: created.launch.built.signedTx!.length / 2,
      fee: created.launch.fee,
      mem: created.launch.exUnits.mem,
      steps: created.launch.exUnits.steps,
    });
    await submit("createAccount (2/2: mint wallet)", created.mint, [owner], [
      instance.wallet.address,
      ownerAddress,
    ]);
    await waitForTx(provider, created.launch.txHash, instance.settings.address, 120_000);

    const state = await readState();
    expect(state.permissions).toEqual([]);
    expect(state.members).toEqual([instance.params.owner]);
    expect(state.threshold).toBe(1);
    expect(state.pendingMembers).toBeNull();
    expect(state.tokens).toEqual({});
  }, 240_000);

  it("mints tUSDM and deposits 100 of it, with the ADA a full list needs", async () => {
    const minted = await buildMintTusdm(builder, {
      payer: await payerOf(teamAddress),
      recipients: [{ address: ownerAddress, quantity: 500n * ONE_TUSDM }],
    });
    expect(minted.tusdm.unit).toBe(token.unit);
    await submit("mint tUSDM", minted, [team], [ownerAddress]);

    const before = await readState();
    const tokens = { [token.unit]: 100n * ONE_TUSDM };
    const ada = await lovelaceToDeposit(builder, before, tokens);
    const deposit = await buildDeposit(builder, {
      state: before,
      payer: await payerOf(ownerAddress),
      deposit: { lovelace: ada, ...tokens },
    });
    await submit("deposit", deposit, [owner], [instance.wallet.address, ownerAddress]);

    const state = await readState();
    expect(tusdmOf(state)).toBe(100n * ONE_TUSDM);
    expect(state.lovelace).toBe(before.lovelace + ada);
  }, 240_000);

  it("subscribes to merchant B: AddPermission, propose, apply", async () => {
    const puller = paymentKeyHash(merchantAddress);

    // 1. The permission. It moves nothing and cannot be charged yet: B is not
    //    a member of the wallet.
    let state = await readState();
    planStart = state.now + START_IN_MS;
    const added = await buildAddPermission(builder, {
      state,
      payer: await payerOf(ownerAddress),
      permission: {
        puller,
        payee: merchantAddress,
        asset: token,
        amount: PLAN_AMOUNT,
        periodMs: PERIOD_MS,
        start: planStart,
      },
    });
    await submit("addPermission", added, [owner], [instance.wallet.address, ownerAddress]);

    state = await readState();
    expect(state.permissions).toHaveLength(1);
    expect(state.permissions[0]).toMatchObject({
      puller,
      payee: merchantAddress,
      amount: PLAN_AMOUNT,
      periodMs: PERIOD_MS,
      start: planStart,
      end: null,
      lastPeriod: -1,
      pullerIsMember: false,
    });
    expect(tusdmOf(state)).toBe(100n * ONE_TUSDM);
    await expect(
      buildPull(builder, { state, payer: await payerOf(merchantAddress), expected: sold() }),
    ).rejects.toMatchObject({ code: "NOT_A_MEMBER" });

    // 2. The proposal that makes B a member.
    const proposed = await buildProposeMembers(builder, {
      state,
      payer: await payerOf(ownerAddress),
      members: membersWith(state, puller),
      ttlMs: PROPOSE_TTL_MS,
    });
    await submit("proposeMembers", proposed, [owner], [
      instance.settings.address,
      ownerAddress,
    ]);
    state = await readState();
    expect(state.pendingMembers).toEqual({
      members: [instance.params.owner, puller],
      threshold: 1,
      applyAfter: proposed.applyAfter,
    });
    await expect(
      buildApplyMembers(builder, { state, payer: await payerOf(ownerAddress) }),
    ).rejects.toMatchObject({ code: "TOO_EARLY_TO_APPLY" });

    // 3. Its apply, once the delay has passed.
    await waitUntil(provider, proposed.applyAfter);
    const applied = await buildApplyMembers(builder, {
      state: await readState(),
      payer: await payerOf(ownerAddress),
    });
    await submit("applyMembers", applied, [owner], [
      instance.settings.address,
      ownerAddress,
    ]);
    state = await readState();
    expect(state.members).toEqual([instance.params.owner, puller]);
    expect(state.pendingMembers).toBeNull();
    expect(state.permissions[0]!.pullerIsMember).toBe(true);
  }, 300_000);

  /** Budgets of a charge that went through, to state on one that must not. */
  let budgets: { wallet: Budget; pullPermissions: Budget };

  it("lets B charge period 0, and the owner signs nothing", async () => {
    // Before period 0 the builder refuses, and says when to come back.
    let state = await readState();
    if (state.now < planStart) {
      await expect(
        buildPull(builder, { state, payer: await payerOf(merchantAddress), expected: sold() }),
      ).rejects.toMatchObject({
        code: "PERMISSION_NOT_STARTED",
        details: { nextPeriod: 0, chargeableFrom: planStart },
      });
    }
    await waitUntil(provider, planStart);

    state = await readState();
    const merchantBefore = await tusdmAt(merchantAddress);
    const pull = await buildPull(builder, {
      state,
      payer: await payerOf(merchantAddress),
      expected: sold(),
    });
    expect(pull.period).toBe(0);
    expect(pull.requiredSigners).toEqual([paymentKeyHash(merchantAddress)]);
    expect(pull.validFrom).toBeGreaterThanOrEqual(planStart);
    expect(pull.validUntil).toBeLessThanOrEqual(planStart + PERIOD_MS);
    await submit("pull (period 0)", pull, [merchant], [
      instance.wallet.address,
      merchantAddress,
    ]);

    const redeemer = (tag: string) => {
      const found = pull.built.redeemers.find((r) => r.tag === tag);
      if (found === undefined) throw new Error(`no ${tag} redeemer`);
      return {
        mem: Number(found.exUnits.mem) * 2,
        steps: Number(found.exUnits.steps) * 2,
      };
    };
    budgets = { wallet: redeemer("SPEND"), pullPermissions: redeemer("REWARD") };

    const after = await readState();
    expect(after.permissions[0]!.lastPeriod).toBe(0);
    expect(tusdmOf(after)).toBe(80n * ONE_TUSDM);
    // The wallet's ADA did not move: the merchant paid the fee.
    expect(after.lovelace).toBe(state.lovelace);
    expect((await tusdmAt(merchantAddress)) - merchantBefore).toBe(PLAN_AMOUNT);
  }, 300_000);

  it("rejects a second charge in the same period", async () => {
    const state = await readState();
    const periodOneStarts = periodStart(state.permissions[0]!, 1);
    // Period 0 is 20 seconds long and its charge took a few: there is time
    // left in it for a second attempt.
    expect(state.now + 2_000).toBeLessThan(periodOneStarts);

    // The builder says so before it builds anything.
    await expect(
      buildPull(builder, { state, payer: await payerOf(merchantAddress), expected: sold() }),
    ).rejects.toMatchObject({
      code: "PERIOD_ALREADY_CHARGED",
      details: { nextPeriod: 1, chargeableFrom: periodOneStarts },
    });

    // The same charge of period 0, with a range that is still inside it.
    await expectChargeRejected(state, {
      index: 0,
      period: 0,
      validFrom: state.now,
      validUntil: periodOneStarts,
    });

    const after = await readState();
    expect(tusdmOf(after)).toBe(80n * ONE_TUSDM);
    expect(after.permissions[0]!.lastPeriod).toBe(0);
  }, 300_000);

  it("lets B charge period 1 once it begins", async () => {
    let state = await readState();
    await waitUntil(provider, periodStart(state.permissions[0]!, 1));

    state = await readState();
    const pull = await buildPull(builder, {
      state,
      payer: await payerOf(merchantAddress),
      expected: sold(),
    });
    expect(pull.period).toBe(1);
    await submit("pull (period 1)", pull, [merchant], [
      instance.wallet.address,
      merchantAddress,
    ]);

    const after = await readState();
    expect(after.permissions[0]!.lastPeriod).toBe(1);
    expect(tusdmOf(after)).toBe(60n * ONE_TUSDM);
    expect(after.lovelace).toBe(state.lovelace);
  }, 300_000);

  it("revokes B at once, and B's charge of the next period fails", async () => {
    const puller = paymentKeyHash(merchantAddress);
    const before = await readState();
    const revoke = await buildRevoke(builder, {
      state: before,
      payer: await payerOf(ownerAddress),
      puller,
    });
    await submit("revoke", revoke, [owner], [instance.wallet.address, ownerAddress]);

    let state = await readState();
    expect(state.permissions).toEqual([]);
    expect(tusdmOf(state)).toBe(60n * ONE_TUSDM);

    // Revoking ends with the proposal that takes B out of `members`. B is
    // still a member until it is applied, and that gives it nothing.
    const proposed = await buildProposeMembers(builder, {
      state,
      payer: await payerOf(ownerAddress),
      members: membersWithout(state, puller),
      ttlMs: PROPOSE_TTL_MS,
    });
    expect(proposed.members).toEqual([instance.params.owner]);
    await submit("proposeMembers (removal)", proposed, [owner], [
      instance.settings.address,
      ownerAddress,
    ]);

    // The period after the last one B charged.
    await waitUntil(provider, periodStart(before.permissions[0]!, 2));
    state = await readState();
    expect(state.members).toContain(puller);
    await expect(
      buildPull(builder, { state, payer: await payerOf(merchantAddress), expected: sold() }),
    ).rejects.toMatchObject({ code: "NO_PERMISSION" });

    // B insists, as if it still had the permission it used to have: it
    // spends the wallet UTxO as it is now and writes its old permission back,
    // charged for period 2.
    const stale: AccountState = {
      ...state,
      permissions: before.permissions,
      permissionsJson: before.permissionsJson,
    };
    await expectChargeRejected(stale, {
      index: 0,
      period: 2,
      validFrom: state.now,
      validUntil: state.now + 10_000,
    });

    expect(tusdmOf(await readState())).toBe(60n * ONE_TUSDM);
  }, 300_000);

  it("lets the owner pay a third party from the wallet", async () => {
    const state = await readState();
    const pay = await buildOwnerPay(builder, {
      state,
      payer: await payerOf(ownerAddress),
      recipient: thirdPartyAddress,
      amount: { [token.unit]: 10n * ONE_TUSDM },
    });
    await submit("ownerPay", pay, [owner], [instance.wallet.address, thirdPartyAddress]);

    const after = await readState();
    expect(tusdmOf(after)).toBe(50n * ONE_TUSDM);
    expect(after.lovelace).toBe(state.lovelace);
    expect(await tusdmAt(thirdPartyAddress)).toBe(10n * ONE_TUSDM);
  }, 240_000);

  it("reports what each transaction cost", () => {
    console.table(
      measures.map((m) => ({
        tx: m.tx,
        bytes: m.bytes,
        "fee (lovelace)": Number(m.fee),
        mem: Number(m.mem),
        steps: Number(m.steps),
      })),
    );
    expect(measures.every((m) => m.bytes <= 16_384)).toBe(true);
  });
});
