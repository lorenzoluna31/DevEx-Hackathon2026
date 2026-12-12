import type { TxBuilder, UTxO } from "@meshsdk/core";
import { walletDepositParts } from "@contracts-library/meshjs";
import { beforeAll, describe, expect, it } from "vitest";

/** The Smart Wallet of the demo account on preprod: a script address. */
const OTHER_SMART_WALLET = "addr_test1wrk9tdq5zv2ykfyhpdekmfv8z5h2szug8crmmhxke8xyr0sprkl55";

import {
  type AccountInstance,
  type AccountState,
  buildAddPermission,
  buildApplyMembers,
  buildCreateAccount,
  buildDeposit,
  buildMintTusdm,
  buildMintWallet,
  buildOwnerPay,
  buildProposeMembers,
  buildPull,
  buildRevoke,
  buildUnsigned,
  decodeAccountState,
  hasBundledBlueprint,
  lovelaceToDeposit,
  membersWith,
  membersWithout,
  mintRefusedAsRegistered,
  missingSigners,
  type NewPermission,
  ONE_TUSDM,
  type OutRef,
  paymentKeyHash,
  periodStart,
  plutusJsonToData,
  pullParts,
  restoreTx,
  signTx,
  type Tusdm,
  tusdm,
  walletDatumOf,
} from "./index.js";
import {
  type Actor,
  holding,
  madeUtxo,
  newActor,
  offlineBuilder,
  payerOf,
  settle,
  T0,
} from "./testing/offline.js";

// The whole flow of an account, built without a network: every transaction is
// built from data alone (an address, UTxOs, the state), and the builder runs
// its scripts — ContractsLibrary's compiled Smart Wallet and Settings, and our
// two validators — with its local evaluator. What a script rejects fails to
// build here as it fails at a node.
//
// The same flow runs against a real devnet in happy-path.integration.test.ts,
// where the ledger's own rules (signatures, validity intervals) apply too.
//
// The blueprint is bundled before tests run (the npm "pretest" hook), so these
// run only once the on-chain component has been built.

const PERIOD_MS = 60_000;
const PLAN_AMOUNT = 20n * ONE_TUSDM;

describe.runIf(hasBundledBlueprint())("an account, from creation to revocation", () => {
  let builder: TxBuilder;
  let owner: Actor;
  let merchant: Actor;
  let otherMerchant: Actor;
  let team: Actor;
  let thirdParty: Actor;
  let token: Tusdm;
  let instance: AccountInstance;

  // The chain, as far as the account goes: its two UTxOs and the time.
  let walletUtxo: UTxO;
  let settingsUtxo: UTxO;
  let now = T0;

  const state = (): AccountState =>
    decodeAccountState(instance, { walletUtxo, settingsUtxo, now }, builder);
  const tusdmIn = (s: AccountState): bigint => s.tokens[token.unit] ?? 0n;

  /** Merchant B's plan: 20 tUSDM a minute, starting now. */
  const planOf = (puller: Actor): NewPermission => ({
    puller: paymentKeyHash(puller.address),
    payee: puller.address,
    asset: token,
    amount: PLAN_AMOUNT,
    periodMs: PERIOD_MS,
  });

  beforeAll(async () => {
    builder = offlineBuilder();
    [owner, merchant, otherMerchant, team, thirdParty] = await Promise.all([
      newActor(),
      newActor(),
      newActor(),
      newActor(),
      newActor([]),
    ]);
    token = tusdm(paymentKeyHash(team.address));
  });

  it("is created by two transactions built from an address and its UTxOs", async () => {
    const created = await buildCreateAccount(builder, {
      payer: payerOf(owner),
      applyDelayMs: 60_000,
      minPeriodMs: PERIOD_MS,
      maxPermissions: 3,
    });
    instance = created.instance;
    const ownerKey = paymentKeyHash(owner.address);
    expect(created.account.owner).toBe(ownerKey);
    expect(created.launch.requiredSigners).toEqual([ownerKey]);
    expect(created.mint.requiredSigners).toEqual([ownerKey]);
    // The mint spends another UTxO than the launch: each is a one-shot seed.
    expect(created.account.walletSeed).not.toEqual(created.account.settingsSeed);

    settle(created.launch, owner);
    settle(created.mint, owner);
    settingsUtxo = madeUtxo(created.launch, "settings");
    walletUtxo = madeUtxo(created.mint, "wallet");
    expect(walletUtxo.output.address).toBe(instance.wallet.address);
    expect(settingsUtxo.output.address).toBe(instance.settings.address);

    const s = state();
    expect(s.permissions).toEqual([]);
    expect(s.members).toEqual([ownerKey]);
    expect(s.threshold).toBe(1);
    expect(s.pendingMembers).toBeNull();
    expect(s.tokens).toEqual({});
  });

  it("is signed by a separate step: the builders never see a key", async () => {
    const created = await buildCreateAccount(builder, {
      payer: payerOf(await newActor()),
      applyDelayMs: 0,
      minPeriodMs: PERIOD_MS,
      maxPermissions: 3,
    });
    // Unsigned: plain CBOR, and the list of who has to sign it.
    expect(created.launch.cbor).toMatch(/^[0-9a-f]+$/);
    expect(missingSigners(created.launch)).toEqual(created.launch.requiredSigners);
    expect(created.launch.built.signedTx).toBeUndefined();

    // A wallet that does not hold the key adds nothing.
    expect(await signTx(created.launch, owner.wallet)).toBeUndefined();
    expect(missingSigners(created.launch)).toHaveLength(1);
  });

  it("can be handed over as CBOR and signed elsewhere", async () => {
    const payer = await newActor();
    const { launch } = await buildCreateAccount(builder, {
      payer: payerOf(payer),
      applyDelayMs: 0,
      minPeriodMs: PERIOD_MS,
      maxPermissions: 3,
    });
    const restored = await restoreTx(builder, launch.cbor, payer.utxos);
    expect(restored.txHash).toBe(launch.txHash);
    expect(restored.requiredSigners).toEqual(launch.requiredSigners);

    const signed = await signTx(restored, payer.wallet);
    expect(signed).toBeDefined();
    expect(missingSigners(restored)).toEqual([]);
    // The body that was signed is the body that was built.
    expect(signed).toContain(launch.cbor.slice(6, 200));
  });

  it("refuses to mint a wallet whose delegate is already registered (L2)", async () => {
    const payer = await newActor();
    const input = {
      payer: payerOf(payer),
      owner: paymentKeyHash(payer.address),
      settingsSeed: { txHash: "ab".repeat(32), outputIndex: 0 },
      applyDelayMs: 0,
      minPeriodMs: PERIOD_MS,
      maxPermissions: 3,
    };
    await expect(
      buildMintWallet(builder, {
        ...input,
        registration: { pullPermissions: false, ownerDeposit: true },
      }),
    ).rejects.toMatchObject({
      code: "CREDENTIAL_ALREADY_REGISTERED",
      message: expect.stringMatching(/owner_deposit.*another seed UTxO/s),
    });
    const refusal = await buildMintWallet(builder, {
      ...input,
      random: () => 0,
      registration: { pullPermissions: true, ownerDeposit: undefined },
    }).then(
      () => null,
      (error: { code: string; details: { walletSeed: OutRef } }) => error,
    );
    expect(refusal).toMatchObject({ code: "CREDENTIAL_ALREADY_REGISTERED" });

    // Not registered, or unknown to the provider: the mint is built.
    const mint = await buildMintWallet(builder, {
      ...input,
      random: () => 0,
      registration: { pullPermissions: false, ownerDeposit: undefined },
    });
    // The refusal names the seed it tried, which is the one a mint spends
    // by default...
    expect(refusal!.details.walletSeed).toEqual(mint.account.walletSeed);

    // ...and avoiding it gives the wallet and both delegates other hashes.
    const again = await buildMintWallet(builder, {
      ...input,
      registration: { pullPermissions: false, ownerDeposit: false },
      avoidSeeds: [refusal!.details.walletSeed],
    });
    expect(again.account.walletSeed).not.toEqual(mint.account.walletSeed);
    expect(again.instance.wallet.scriptHash).not.toBe(mint.instance.wallet.scriptHash);
    expect(again.instance.pullPermissions.scriptHash).not.toBe(
      mint.instance.pullPermissions.scriptHash,
    );
    expect(again.instance.ownerDeposit.scriptHash).not.toBe(
      mint.instance.ownerDeposit.scriptHash,
    );
  });

  it("recognises the ledger's refusal of a credential registered first (L2)", async () => {
    const payer = await newActor();
    const mint = await buildMintWallet(builder, {
      payer: payerOf(payer),
      owner: paymentKeyHash(payer.address),
      settingsSeed: { txHash: "ab".repeat(32), outputIndex: 0 },
      applyDelayMs: 0,
      minPeriodMs: PERIOD_MS,
      maxPermissions: 3,
    });
    // What a node answers, as a provider hands it on.
    const ledgerSays = (hash: string) =>
      new Error("the ledger refused the transaction", {
        cause:
          '{"data":{"message":"ConwayCertsFailure (CertFailure (DelegFailure ' +
          `(StakeKeyRegisteredDELEG (ScriptHashObj (ScriptHash \\"${hash}\\")))))"}}`,
      });

    expect(
      mintRefusedAsRegistered(ledgerSays(mint.instance.ownerDeposit.scriptHash), mint),
    ).toMatchObject({
      code: "CREDENTIAL_ALREADY_REGISTERED",
      details: { scripts: ["owner_deposit"], walletSeed: mint.account.walletSeed },
    });
    expect(
      mintRefusedAsRegistered(ledgerSays(mint.instance.pullPermissions.scriptHash), mint),
    ).toMatchObject({ details: { scripts: ["pull_permissions"] } });
    // Any other refusal is not this one.
    expect(
      mintRefusedAsRegistered(new Error("refused", { cause: "ValueNotConservedUTxO" }), mint),
    ).toBeNull();
  });

  it("cannot take a permission before it holds the ADA for a larger datum", async () => {
    const minted = await buildMintTusdm(builder, {
      payer: payerOf(team),
      recipients: [{ address: owner.address, quantity: 500n * ONE_TUSDM }],
    });
    expect(minted.requiredSigners).toEqual([paymentKeyHash(team.address)]);
    settle(minted, team, owner);
    expect(holding(owner, token.unit)).toBe(500n * ONE_TUSDM);

    await expect(
      buildAddPermission(builder, {
        state: state(),
        payer: payerOf(owner),
        permission: planOf(merchant),
      }),
    ).rejects.toMatchObject({
      code: "INSUFFICIENT_WALLET_ADA",
      details: { held: 1_500_000n },
    });
  });

  it("takes a deposit from its owner: tUSDM, and ADA for a full list", async () => {
    const before = state();
    const tokens = { [token.unit]: 100n * ONE_TUSDM };
    const ada = await lovelaceToDeposit(builder, before, tokens);
    expect(ada).toBeGreaterThan(0n);
    const deposit = await buildDeposit(builder, {
      state: before,
      payer: payerOf(owner),
      deposit: { lovelace: ada, ...tokens },
    });
    expect(deposit.requiredSigners).toEqual([instance.params.owner]);
    settle(deposit, owner);
    walletUtxo = madeUtxo(deposit, "wallet");

    const after = state();
    expect(tusdmIn(after)).toBe(100n * ONE_TUSDM);
    expect(after.lovelace).toBe(before.lovelace + ada);
    expect(holding(owner, token.unit)).toBe(400n * ONE_TUSDM);
  });

  it("takes no deposit that its owner does not sign", async () => {
    const stranger = await newActor();
    const s = state();
    // Whoever pays, the builder asks for the owner's signature.
    const deposit = await buildDeposit(builder, {
      state: s,
      payer: payerOf(stranger),
      deposit: { lovelace: 2_000_000n },
    });
    expect(deposit.requiredSigners).toContain(instance.params.owner);

    // The library's deposit parts alone, with no signature of the owner:
    // `owner_deposit` rejects them.
    const unsignedByOwner = walletDepositParts({
      script: instance.wallet.script,
      walletUtxo: s.walletUtxo,
      datum: walletDatumOf(s, s.permissionsJson.map(plutusJsonToData)),
      deposit: [{ unit: "lovelace", quantity: "2000000" }],
      depositorScripts: [instance.ownerDeposit.script],
    });
    await expect(
      buildUnsigned(builder, unsignedByOwner, payerOf(stranger)),
    ).rejects.toMatchObject({
      code: "EVALUATION_FAILED",
      message: expect.stringContaining(instance.ownerDeposit.scriptHash),
    });
  });

  it("refuses, with a reason, a permission the script would reject", async () => {
    const s = state();
    const add = (permission: Partial<NewPermission>, ttlMs?: number) =>
      buildAddPermission(builder, {
        state: s,
        payer: payerOf(owner),
        permission: { ...planOf(merchant), ...permission },
        ttlMs,
      });
    const invalid = (message: RegExp) => ({ code: "INVALID_PERMISSION", message });

    await expect(add({ amount: 0n })).rejects.toMatchObject(invalid(/amount/));
    await expect(add({ periodMs: PERIOD_MS - 1 })).rejects.toMatchObject(invalid(/period/));
    await expect(add({ end: now })).rejects.toMatchObject(invalid(/end after/));
    await expect(
      add({ asset: { policyId: "", assetName: "" } }),
    ).rejects.toMatchObject(invalid(/ADA/));
    await expect(
      add({ asset: { policyId: instance.wallet.scriptHash, assetName: instance.wallet.tokenName } }),
    ).rejects.toMatchObject(invalid(/NFT/));
    await expect(add({ payee: instance.wallet.address })).rejects.toMatchObject(
      invalid(/payee/),
    );
    // Another account's Smart Wallet: a script, where the charges would be lost (audit OS-01).
    await expect(add({ payee: OTHER_SMART_WALLET })).rejects.toMatchObject(invalid(/script/));
    // More than 10 minutes before the transaction stops being valid.
    await expect(add({ start: now - 500_000 }, 180_000)).rejects.toMatchObject(
      invalid(/10 minutes/),
    );
  });

  it("takes a permission, which moves nothing", async () => {
    const before = state();
    const added = await buildAddPermission(builder, {
      state: before,
      payer: payerOf(owner),
      permission: planOf(merchant),
    });
    expect(added.requiredSigners).toEqual([instance.params.owner]);
    expect(added.index).toBe(0);
    expect(added.permission).toMatchObject({ start: now, end: null, lastPeriod: -1 });
    // The script needs a finite upper bound, at most 10 minutes after `start`.
    expect(added.built.validity?.until).toBe(added.validUntil);
    expect(added.validUntil - added.permission.start).toBeLessThanOrEqual(600_000);
    settle(added, owner);
    walletUtxo = madeUtxo(added, "wallet");

    const after = state();
    expect(after.permissions).toHaveLength(1);
    expect(after.permissions[0]).toMatchObject({
      index: 0,
      puller: paymentKeyHash(merchant.address),
      payee: merchant.address,
      amount: PLAN_AMOUNT,
      pullerIsMember: false,
    });
    expect(after.value).toEqual(before.value);

    await expect(
      buildAddPermission(builder, {
        state: after,
        payer: payerOf(owner),
        permission: planOf(merchant),
      }),
    ).rejects.toMatchObject({ code: "INVALID_PERMISSION", message: /already has/ });
  });

  it("is not charged by a merchant that is not a member yet", async () => {
    const s = state();
    await expect(
      buildPull(builder, { state: s, payer: payerOf(merchant) }),
    ).rejects.toMatchObject({ code: "NOT_A_MEMBER" });

    // Built anyway, it is the wallet itself that refuses: its M-of-N floor
    // does not know the merchant's key.
    const charge = { index: 0, period: 0, validFrom: now, validUntil: now + 30_000 };
    await expect(
      buildUnsigned(builder, pullParts(s, charge), payerOf(merchant)),
    ).rejects.toMatchObject({
      code: "EVALUATION_FAILED",
      message: expect.stringContaining(instance.wallet.scriptHash),
    });
  });

  it("makes the merchant a member: a proposal, then its apply after the delay", async () => {
    let s = state();
    const puller = paymentKeyHash(merchant.address);

    await expect(
      buildProposeMembers(builder, {
        state: s,
        payer: payerOf(owner),
        members: [instance.params.owner],
      }),
    ).rejects.toMatchObject({ code: "MEMBERS_UNCHANGED" });
    await expect(
      buildProposeMembers(builder, { state: s, payer: payerOf(owner), members: [puller] }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    await expect(
      buildApplyMembers(builder, { state: s, payer: payerOf(owner) }),
    ).rejects.toMatchObject({ code: "NO_PENDING_CHANGE" });

    const proposed = await buildProposeMembers(builder, {
      state: s,
      payer: payerOf(owner),
      members: membersWith(s, puller),
      ttlMs: 30_000,
    });
    // The delay counts from the end of the proposal's validity.
    expect(proposed.applyAfter).toBe(now + 30_000 + instance.params.applyDelayMs);
    settle(proposed, owner);
    settingsUtxo = madeUtxo(proposed, "settings");

    s = state();
    expect(s.members).toEqual([instance.params.owner]);
    expect(s.pendingMembers).toEqual({
      members: [instance.params.owner, puller],
      threshold: 1,
      applyAfter: proposed.applyAfter,
    });
    // While a change is pending, the next list is built on top of it.
    const third = paymentKeyHash(otherMerchant.address);
    expect(membersWith(s, third)).toEqual([instance.params.owner, puller, third]);
    await expect(
      buildApplyMembers(builder, { state: s, payer: payerOf(owner) }),
    ).rejects.toMatchObject({
      code: "TOO_EARLY_TO_APPLY",
      details: { applyAfter: proposed.applyAfter },
    });

    now = proposed.applyAfter;
    const applied = await buildApplyMembers(builder, {
      state: state(),
      payer: payerOf(owner),
    });
    settle(applied, owner);
    settingsUtxo = madeUtxo(applied, "settings");

    s = state();
    expect(s.members).toEqual([instance.params.owner, puller]);
    expect(s.pendingMembers).toBeNull();
    expect(s.permissions[0]!.pullerIsMember).toBe(true);
  });

  it("is charged by the merchant alone, once per period", async () => {
    const before = state();
    const period = before.permissions[0]!.charge;
    expect(period).toMatchObject({ chargeable: true });

    // A permission that is not what the merchant sold is refused before it is built (audit OS-02).
    for (const expected of [
      { payee: thirdParty.address },
      { amount: PLAN_AMOUNT + 1n },
      { periodMs: PERIOD_MS * 2 },
      { asset: { policyId: token.policyId, assetName: "00" } },
    ]) {
      await expect(
        buildPull(builder, { state: before, payer: payerOf(merchant), expected }),
      ).rejects.toMatchObject({ code: "TERMS_MISMATCH" });
    }

    const pull = await buildPull(builder, {
      state: before,
      payer: payerOf(merchant),
      expected: { ...planOf(merchant), asset: token },
    });
    // Only the merchant signs: the user is not asked for anything.
    expect(pull.requiredSigners).toEqual([paymentKeyHash(merchant.address)]);
    expect(pull.period).toBe(Math.floor((now - before.permissions[0]!.start) / PERIOD_MS));
    expect(pull.built.validity).toMatchObject({
      from: pull.validFrom,
      until: pull.validUntil,
    });
    const merchantBefore = holding(merchant, token.unit);
    settle(pull, merchant);
    walletUtxo = madeUtxo(pull, "wallet");

    const after = state();
    expect(after.permissions[0]!.lastPeriod).toBe(pull.period);
    expect(tusdmIn(after)).toBe(80n * ONE_TUSDM);
    // Lovelace and everything else stay: the merchant paid the fee.
    expect(after.lovelace).toBe(before.lovelace);
    expect(holding(merchant, token.unit) - merchantBefore).toBe(PLAN_AMOUNT);

    // The payment carries the reference of the wallet UTxO it was taken from.
    const payment = madeUtxo(pull, "payment");
    expect(payment.output.address).toBe(merchant.address);
    expect(payment.output.plutusData).toContain(before.walletUtxo.input.txHash);
  });

  it("is not charged twice in one period", async () => {
    const s = state();
    const { lastPeriod } = s.permissions[0]!;
    await expect(
      buildPull(builder, { state: s, payer: payerOf(merchant) }),
    ).rejects.toMatchObject({
      code: "PERIOD_ALREADY_CHARGED",
      details: {
        nextPeriod: lastPeriod + 1,
        chargeableFrom: periodStart(s.permissions[0]!, lastPeriod + 1),
      },
    });

    // The same charge again, assembled without asking: `pull_permissions`
    // rejects it.
    const again = {
      index: 0,
      period: lastPeriod,
      validFrom: now,
      validUntil: now + 10_000,
    };
    await expect(
      buildUnsigned(builder, pullParts(s, again), payerOf(merchant)),
    ).rejects.toMatchObject({
      code: "EVALUATION_FAILED",
      message: expect.stringContaining(instance.pullPermissions.scriptHash),
    });
  });

  it("is charged again in the next period, for one amount", async () => {
    const before = state();
    now = periodStart(before.permissions[0]!, before.permissions[0]!.lastPeriod + 1);
    const pull = await buildPull(builder, { state: state(), payer: payerOf(merchant) });
    expect(pull.period).toBe(before.permissions[0]!.lastPeriod + 1);
    settle(pull, merchant);
    walletUtxo = madeUtxo(pull, "wallet");
    expect(tusdmIn(state())).toBe(60n * ONE_TUSDM);
  });

  it("cannot be charged for more than it holds", async () => {
    // What the wallet would look like with a second plan, for more tUSDM
    // than it has, whose merchant is a member already. That transaction is
    // built and then left aside: the account goes on without it.
    const added = await buildAddPermission(builder, {
      state: state(),
      payer: payerOf(owner),
      permission: { ...planOf(otherMerchant), amount: 1_000n * ONE_TUSDM },
    });
    const s = decodeAccountState(
      instance,
      { walletUtxo: madeUtxo(added, "wallet"), settingsUtxo, now },
      builder,
    );
    s.permissions[1]!.pullerIsMember = true;
    expect(s.permissions[1]!.puller).toBe(paymentKeyHash(otherMerchant.address));
    await expect(
      buildPull(builder, { state: s, payer: payerOf(otherMerchant) }),
    ).rejects.toMatchObject({
      code: "INSUFFICIENT_WALLET_FUNDS",
      details: { held: 60n * ONE_TUSDM, needed: 1_000n * ONE_TUSDM },
    });
  });

  it("stops being charged the moment its owner revokes", async () => {
    const before = state();
    const puller = paymentKeyHash(merchant.address);
    await expect(
      buildRevoke(builder, {
        state: before,
        payer: payerOf(owner),
        puller: paymentKeyHash(thirdParty.address),
      }),
    ).rejects.toMatchObject({ code: "NO_PERMISSION" });

    const revoke = await buildRevoke(builder, {
      state: before,
      payer: payerOf(owner),
      puller,
    });
    expect(revoke.requiredSigners).toEqual([instance.params.owner]);
    expect(revoke.permission?.puller).toBe(puller);
    settle(revoke, owner);
    walletUtxo = madeUtxo(revoke, "wallet");

    const after = state();
    expect(after.permissions).toEqual([]);
    expect(after.value).toEqual(before.value);
    // The merchant is still a member; the proposal that removes it follows.
    expect(membersWithout(after, puller)).toEqual([instance.params.owner]);

    now = periodStart(before.permissions[0]!, before.permissions[0]!.lastPeriod + 1);
    const later = state();
    await expect(
      buildPull(builder, { state: later, payer: payerOf(merchant) }),
    ).rejects.toMatchObject({ code: "NO_PERMISSION" });

    // The merchant insists, writing back the permission it used to have.
    const stale: AccountState = {
      ...later,
      permissions: before.permissions,
      permissionsJson: before.permissionsJson,
    };
    const charge = {
      index: 0,
      period: before.permissions[0]!.lastPeriod + 1,
      validFrom: now,
      validUntil: now + 10_000,
    };
    await expect(
      buildUnsigned(builder, pullParts(stale, charge), payerOf(merchant)),
    ).rejects.toMatchObject({
      code: "EVALUATION_FAILED",
      message: expect.stringContaining(instance.pullPermissions.scriptHash),
    });
  });

  it("pays a third party when its owner says so", async () => {
    const before = state();
    await expect(
      buildOwnerPay(builder, {
        state: before,
        payer: payerOf(owner),
        recipient: thirdParty.address,
        amount: { [token.unit]: 61n * ONE_TUSDM },
      }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_WALLET_FUNDS" });
    // A plain transfer to a Smart Wallet address could never be spent (audit OS-01).
    await expect(
      buildOwnerPay(builder, {
        state: before,
        payer: payerOf(owner),
        recipient: OTHER_SMART_WALLET,
        amount: { [token.unit]: 10n * ONE_TUSDM },
      }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT", message: expect.stringMatching(/script/) });

    const pay = await buildOwnerPay(builder, {
      state: before,
      payer: payerOf(owner),
      recipient: thirdParty.address,
      amount: { [token.unit]: 10n * ONE_TUSDM },
    });
    expect(pay.requiredSigners).toEqual([instance.params.owner]);
    settle(pay, owner, thirdParty);
    walletUtxo = madeUtxo(pay, "wallet");

    const after = state();
    expect(tusdmIn(after)).toBe(50n * ONE_TUSDM);
    expect(after.lovelace).toBe(before.lovelace);
    expect(holding(thirdParty, token.unit)).toBe(10n * ONE_TUSDM);
  });
});
