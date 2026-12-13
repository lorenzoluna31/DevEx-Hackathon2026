import {
  DEFAULT_PROTOCOL_PARAMETERS,
  DEFAULT_V1_COST_MODEL_LIST,
  DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,
  deserializeAddress,
  minCoin,
  pubKeyAddress,
  scriptAddress,
  serializeAddressObj,
  TxBuilder,
  type Utxo,
  type UTxO,
} from "@meshsdk/core";
import { settingsDatumToData, walletConfigToData } from "@contracts-library/meshjs";
import { beforeAll, describe, expect, it } from "vitest";

import {
  type AccountInstance,
  type AccountState,
  type AddPermissionTx,
  addPermissionRedeemer,
  buildAddPermission,
  buildApplyMembers,
  buildCreateAccount,
  buildDeposit,
  buildLaunchSettings,
  buildMintTusdm,
  buildOwnerPay,
  buildProposeMembers,
  buildPull,
  buildRevoke,
  decodeAccountState,
  hasBundledBlueprint,
  lovelaceToDeposit,
  MAX_APPLY_DELAY_MS,
  membersWith,
  pickSeed,
  membersWithout,
  type NewPermission,
  ONE_TUSDM,
  outputReferenceToData,
  paymentKeyHash,
  periodEnd,
  periodStart,
  permissionOf,
  plutusJsonToData,
  pullRedeemer,
  type PullTerms,
  pullTermsOf,
  revokeRedeemer,
  slotStart,
  toCbor,
  type Tusdm,
  tusdm,
  type UnsignedTx,
  walletDatumOf,
  walletOutput,
} from "./index.js";
import {
  type Actor,
  madeUtxo,
  newActor,
  offlineBuilder,
  payerOf,
  settle,
  T0,
} from "./testing/offline.js";

// Audit, area B (off-chain), the builders. Regression tests: each one passes
// while the protection it names holds.
//
// Every transaction is built on the in-memory chain of ./testing/offline.ts,
// where the builder runs the compiled Smart Wallet, Settings,
// `pull_permissions` and `owner_deposit`. What is checked here is what the
// builders put in a transaction, part by part: inputs, outputs, change,
// collateral, required signers, validity, redeemers, certificates,
// withdrawals and the minted value.

const PERIOD_MS = 60_000;
const PLAN_AMOUNT = 20n * ONE_TUSDM;

/** The wallet's `Spend` redeemer, `Constr 0 []`, as the transaction carries it. */
const WALLET_SPEND = "d87980";

/** An account on the in-memory chain, and the people around it. */
type Scene = {
  builder: TxBuilder;
  owner: Actor;
  merchant: Actor;
  team: Actor;
  /** Somebody who holds nothing: a payee, or a recipient. */
  third: Actor;
  token: Tusdm;
  instance: AccountInstance;
  chain: { walletUtxo: UTxO; settingsUtxo: UTxO; now: number };
  state(): AccountState;
  /** Take a transaction as landed: the wallet is the one it made. */
  landWallet(tx: UnsignedTx, ...actors: Actor[]): void;
  landSettings(tx: UnsignedTx, ...actors: Actor[]): void;
  /** Add a permission for `merchant` and make it a member. */
  subscribe(merchant: Actor, plan?: Partial<NewPermission>): Promise<AddPermissionTx>;
};

async function newScene(
  options: { maxPermissions?: number; applyDelayMs?: number } = {},
): Promise<Scene> {
  const builder = offlineBuilder();
  const [owner, merchant, team, third] = await Promise.all([
    newActor(),
    newActor(),
    newActor(),
    newActor([]),
  ]);
  const token = tusdm(paymentKeyHash(team.address));
  const created = await buildCreateAccount(builder, {
    payer: payerOf(owner),
    applyDelayMs: options.applyDelayMs ?? 60_000,
    minPeriodMs: PERIOD_MS,
    maxPermissions: options.maxPermissions ?? 3,
  });
  settle(created.launch, owner);
  settle(created.mint, owner);
  const { instance } = created;
  const chain = {
    settingsUtxo: madeUtxo(created.launch, "settings"),
    walletUtxo: madeUtxo(created.mint, "wallet"),
    now: T0,
  };
  const state = (): AccountState => decodeAccountState(instance, chain, builder);
  const landWallet = (tx: UnsignedTx, ...actors: Actor[]): void => {
    settle(tx, ...actors);
    chain.walletUtxo = madeUtxo(tx, "wallet");
  };
  const landSettings = (tx: UnsignedTx, ...actors: Actor[]): void => {
    settle(tx, ...actors);
    chain.settingsUtxo = madeUtxo(tx, "settings");
  };

  const minted = await buildMintTusdm(builder, {
    payer: payerOf(team),
    recipients: [{ address: owner.address, quantity: 500n * ONE_TUSDM }],
  });
  settle(minted, team, owner);
  const tokens = { [token.unit]: 100n * ONE_TUSDM };
  const deposit = await buildDeposit(builder, {
    state: state(),
    payer: payerOf(owner),
    deposit: { lovelace: await lovelaceToDeposit(builder, state(), tokens), ...tokens },
  });
  landWallet(deposit, owner);

  const subscribe = async (
    to: Actor,
    plan: Partial<NewPermission> = {},
  ): Promise<AddPermissionTx> => {
    const puller = paymentKeyHash(to.address);
    const added = await buildAddPermission(builder, {
      state: state(),
      payer: payerOf(owner),
      permission: {
        puller,
        payee: to.address,
        asset: token,
        amount: PLAN_AMOUNT,
        periodMs: PERIOD_MS,
        ...plan,
      },
    });
    landWallet(added, owner);
    const proposed = await buildProposeMembers(builder, {
      state: state(),
      payer: payerOf(owner),
      members: membersWith(state(), puller),
      ttlMs: 30_000,
    });
    landSettings(proposed, owner);
    chain.now = Math.max(chain.now, proposed.applyAfter);
    const applied = await buildApplyMembers(builder, { state: state(), payer: payerOf(owner) });
    landSettings(applied, owner);
    return added;
  };
  return {
    builder,
    owner,
    merchant,
    team,
    third,
    token,
    instance,
    chain,
    state,
    landWallet,
    landSettings,
    subscribe,
  };
}

/** The terms `merchant` sold: those of the permission that names its key. */
const soldIn = (s: AccountState, merchant: Actor): PullTerms =>
  pullTermsOf(permissionOf(s, paymentKeyHash(merchant.address)));

const outRef = (utxo: Utxo): string => `${utxo.txHash}#${utxo.outputIndex}`;
const refOf = (utxo: UTxO): string => `${utxo.input.txHash}#${utxo.input.outputIndex}`;
/** The data of the redeemer with `tag`, in CBOR hex. */
const redeemerOf = (tx: UnsignedTx, tag: string): string | undefined =>
  tx.built.redeemers.find((redeemer) => redeemer.tag === tag)?.data;
/** The inline datum of an output of `tx`, in CBOR hex. */
const datumOf = (tx: UnsignedTx, label: string): string | undefined =>
  madeUtxo(tx, label).output.plutusData;
/** What every key-locked input of `tx` but the wallet's holds of `unit`, in all. */
const spentBy = (tx: UnsignedTx, address: string, unit: string): bigint =>
  tx.built.inputs
    .filter((input) => input.address === address)
    .reduce((sum, input) => sum + (input.value[unit] ?? 0n), 0n);

describe.runIf(hasBundledBlueprint())("audit · a charge, as it is built", () => {
  let scene: Scene;

  beforeAll(async () => {
    scene = await newScene();
    // The plan pays a third party's address, so that the payment and the
    // merchant's change cannot be taken for one another.
    await scene.subscribe(scene.merchant, { payee: scene.third.address });
  });

  it("holds what rules 1 to 8 ask for, and nothing the merchant did not put in", async () => {
    const { builder, owner, merchant, third, token, instance, state } = scene;
    const before = state();
    const permission = before.permissions[0]!;
    const puller = paymentKeyHash(merchant.address);
    const pull = await buildPull(builder, {
      state: before,
      payer: payerOf(merchant),
      expected: soldIn(before, merchant),
    });
    const { body } = pull.built.prototype;

    // Inputs: the wallet UTxO, and UTxOs of the merchant.
    const wallet = pull.built.inputs.filter((input) => input.address === instance.wallet.address);
    expect(wallet.map(outRef)).toEqual([refOf(before.walletUtxo)]);
    for (const input of pull.built.inputs) {
      expect([instance.wallet.address, merchant.address]).toContain(input.address);
    }
    // The Settings is read, never spent.
    expect(pull.built.referenceInputs.map(outRef)).toEqual([refOf(before.settingsUtxo)]);
    expect(pull.built.inputs.map(outRef)).not.toContain(refOf(before.settingsUtxo));

    // The collateral is the merchant's, and what is left of it comes back.
    expect(pull.built.collateral).toBeDefined();
    for (const input of pull.built.collateral!.inputs) expect(input.address).toBe(merchant.address);
    expect(pull.built.collateral!.return?.address).toBe(merchant.address);
    expect(pull.built.collateral!.total).toBeLessThan(2n * pull.fee);

    // Rules 1 and 2: the puller is the one required signer, the owner is not asked.
    expect(pull.requiredSigners).toEqual([puller]);
    expect(body.required_signers).toEqual([puller]);
    expect(pull.requiredSigners).not.toContain(instance.params.owner);
    expect(owner.address).not.toBe(merchant.address);

    // Nothing is minted, no certificate, one withdrawal of nothing.
    expect(body.mint ?? null).toBeNull();
    expect(body.certs ?? null).toBeNull();
    expect(body.withdrawals).toEqual({ [instance.pullPermissions.rewardAddress]: "0" });

    // The redeemers: the wallet's `Spend`, and `Pull` with this permission's place.
    expect(redeemerOf(pull, "SPEND")).toBe(WALLET_SPEND);
    expect(redeemerOf(pull, "REWARD")).toBe(toCbor(pullRedeemer(permission.index)));
    expect(pull.built.redeemers).toHaveLength(2);

    // Rule 4: both bounds, on slot starts, inside the period.
    const { validity } = pull.built;
    expect(validity?.from).toBe(slotStart(builder, before.now));
    expect(validity?.until).toBe(pull.validUntil);
    expect(validity!.from!).toBeGreaterThanOrEqual(periodStart(permission, pull.period));
    expect(validity!.until!).toBeLessThanOrEqual(periodEnd(permission, pull.period));
    expect(slotStart(builder, validity!.until!)).toBe(validity!.until);

    // Outputs: the wallet, the payment, and change to the merchant.
    const labels = pull.built.outputs.map((output) => output.label ?? "change");
    expect(labels.slice(0, 2)).toEqual(["wallet", "payment"]);
    for (const output of pull.built.outputs.slice(2)) {
      expect(output).toMatchObject({ change: true, address: merchant.address });
    }

    // Rule 7: exactly `amount` of the asset less, and everything else as it was.
    const continuation = pull.built.outputs[0]!;
    expect(continuation.address).toBe(instance.wallet.address);
    expect(continuation.value).toEqual({
      ...before.value,
      [token.unit]: before.value[token.unit]! - permission.amount,
    });
    expect(continuation.value.lovelace).toBe(before.lovelace);

    // Rule 8: the payee, the amount and no other token, tagged with the wallet UTxO.
    const payment = pull.built.outputs[1]!;
    expect(payment.address).toBe(third.address);
    expect(Object.keys(payment.value).sort()).toEqual(["lovelace", token.unit].sort());
    expect(payment.value[token.unit]).toBe(permission.amount);
    expect(datumOf(pull, "payment")).toBe(toCbor(outputReferenceToData(before.walletUtxo.input)));

    // The merchant pays the fee and the ADA of the payment, and nothing else.
    const merchantIn = spentBy(pull, merchant.address, "lovelace");
    const merchantOut = pull.built.change.reduce((sum, output) => sum + output.value.lovelace, 0n);
    expect(merchantIn - merchantOut).toBe(pull.fee + payment.value.lovelace);
    // No token of the wallet ends up in the merchant's change.
    for (const output of pull.built.change) expect(Object.keys(output.value)).toEqual(["lovelace"]);
  });

  it("leaves a token the permission does not name where it is", async () => {
    const { builder, owner, merchant, token, state } = scene;
    // A second token, minted by the owner's own key and deposited.
    const other = tusdm(paymentKeyHash(owner.address));
    const minted = await buildMintTusdm(builder, {
      payer: payerOf(owner),
      recipients: [{ address: owner.address, quantity: 777n }],
    });
    settle(minted, owner);
    const deposit = await buildDeposit(builder, {
      state: state(),
      payer: payerOf(owner),
      deposit: { [other.unit]: 777n, lovelace: 1_000_000n },
    });
    scene.landWallet(deposit, owner);
    const before = state();
    expect(before.tokens[other.unit]).toBe(777n);

    const pull = await buildPull(builder, {
      state: before,
      payer: payerOf(merchant),
      expected: soldIn(before, merchant),
    });
    const [continuation, payment] = pull.built.outputs;
    expect(continuation!.value[other.unit]).toBe(777n);
    expect(continuation!.value[token.unit]).toBe(before.value[token.unit]! - PLAN_AMOUNT);
    expect(payment!.value[other.unit]).toBeUndefined();
    for (const output of pull.built.change) expect(output.value[other.unit]).toBeUndefined();
  });

  it("is refused before it is built when the wallet lacks the ADA of its next datum", async () => {
    // Recording period 24 takes a byte more than recording period 0, and a
    // charge cannot add ADA to the wallet: the builder says so, instead of
    // building a transaction with an output below its minimum.
    const { builder, merchant, third, state, chain } = scene;
    const first = await buildPull(builder, {
      state: state(),
      payer: payerOf(merchant),
      expected: soldIn(state(), merchant),
    });
    scene.landWallet(first, merchant, third);
    expect(first.period).toBeLessThan(24);

    // The same wallet UTxO, holding no more ADA than its datum needs today.
    const held = state();
    const { params } = await builder.chain();
    const least = minCoin(
      walletOutput(held, held.value, walletDatumOf(held, held.permissionsJson.map(plutusJsonToData))),
      params,
    );
    expect(least).toBeLessThan(held.lovelace);
    const { walletUtxo } = chain;
    chain.walletUtxo = {
      ...walletUtxo,
      output: {
        ...walletUtxo.output,
        amount: walletUtxo.output.amount.map((asset) =>
          asset.unit === "lovelace" ? { ...asset, quantity: least.toString() } : asset,
        ),
      },
    };
    expect(state().lovelace).toBe(least);

    // Any period up to 23 is recorded in the byte the datum already has.
    chain.now = periodStart(held.permissions[0]!, 23);
    const within = await buildPull(builder, {
      state: state(),
      payer: payerOf(merchant),
      expected: soldIn(state(), merchant),
    });
    expect(within.period).toBe(23);
    expect(within.built.outputs[0]!.value.lovelace).toBe(least);

    chain.now = periodStart(held.permissions[0]!, 24);
    await expect(
      buildPull(builder, {
        state: state(),
        payer: payerOf(merchant),
        expected: soldIn(state(), merchant),
      }),
    ).rejects.toMatchObject({
      code: "INSUFFICIENT_WALLET_ADA",
      details: { held: least, missing: BigInt(params.coinsPerUtxoSize) },
    });
  });
});

describe.runIf(hasBundledBlueprint())("audit · a charge finds its permission by position", () => {
  it("at its place after a revocation moved it, and on the old UTxO otherwise", async () => {
    const scene = await newScene();
    const { builder, owner, merchant, state } = scene;
    const [second, third] = await Promise.all([newActor(), newActor()]);
    await scene.subscribe(merchant, { amount: 10n });
    await scene.subscribe(second);
    await scene.subscribe(third);
    const before = state();
    expect(before.permissions.map((p) => p.puller)).toEqual(
      [merchant, second, third].map((actor) => paymentKeyHash(actor.address)),
    );

    // The owner revokes the one in the middle.
    const revoke = await buildRevoke(builder, {
      state: before,
      payer: payerOf(owner),
      puller: paymentKeyHash(second.address),
    });
    expect(revoke.requiredSigners).toEqual([scene.instance.params.owner]);
    expect(redeemerOf(revoke, "REWARD")).toBe(toCbor(revokeRedeemer(1)));
    expect(redeemerOf(revoke, "SPEND")).toBe(WALLET_SPEND);
    // No value moves.
    expect(revoke.built.outputs[0]!.value).toEqual({ ...before.value });
    scene.landWallet(revoke, owner);
    const after = state();
    expect(after.permissions.map((p) => [p.index, p.puller])).toEqual([
      [0, paymentKeyHash(merchant.address)],
      [1, paymentKeyHash(third.address)],
    ]);
    expect(after.permissionsJson).toEqual([before.permissionsJson[0], before.permissionsJson[2]]);

    // The third merchant's charge, from the state as it is now: place 1.
    const fresh = await buildPull(builder, {
      state: after,
      payer: payerOf(third),
      expected: soldIn(after, third),
    });
    expect(redeemerOf(fresh, "REWARD")).toBe(toCbor(pullRedeemer(1)));
    // From the state read before the revocation: place 2, on the wallet UTxO
    // of that time, which the revocation spent. No node takes it, so the
    // stale place can never fall on another merchant's permission.
    const stale = await buildPull(builder, {
      state: before,
      payer: payerOf(third),
      expected: soldIn(before, third),
    });
    expect(redeemerOf(stale, "REWARD")).toBe(toCbor(pullRedeemer(2)));
    expect(stale.built.inputs.map(outRef)).toContain(refOf(before.walletUtxo));
    expect(stale.built.inputs.map(outRef)).not.toContain(refOf(after.walletUtxo));
    expect(refOf(before.walletUtxo)).not.toBe(refOf(after.walletUtxo));
  });
});

describe.runIf(hasBundledBlueprint())("audit · what the owner signs", () => {
  let scene: Scene;

  beforeAll(async () => {
    scene = await newScene();
  });

  it("adds the permission that was asked for, field by field", async () => {
    const { builder, owner, merchant, token, instance, state, chain } = scene;
    const before = state();
    const plan: NewPermission = {
      puller: paymentKeyHash(merchant.address),
      // A base address: payment key and stake key.
      payee: merchant.address,
      asset: { policyId: token.policyId, assetName: token.assetName },
      amount: 12_345_678_901_234_567_890n,
      periodMs: 3_600_000,
      start: chain.now + 300_000,
      end: chain.now + 300_000 + 86_400_000,
    };
    const added = await buildAddPermission(builder, {
      state: before,
      payer: payerOf(owner),
      permission: plan,
    });
    const written = { ...plan, lastPeriod: -1 };
    expect(added.permission).toEqual(written);
    expect(added.index).toBe(0);

    // The owner signs, the wallet's value does not move, and the range has an
    // end and no start (the script reads the end alone).
    expect(added.requiredSigners).toEqual([instance.params.owner]);
    expect(redeemerOf(added, "REWARD")).toBe(toCbor(addPermissionRedeemer()));
    expect(redeemerOf(added, "SPEND")).toBe(WALLET_SPEND);
    expect(added.built.validity).toMatchObject({
      invalidHereafter: builder.slotAt(added.validUntil),
      until: added.validUntil,
    });
    // `start >= upper - 10 min`: the range ends within the script's allowance.
    expect(added.validUntil).toBeGreaterThan(slotStart(builder, chain.now));
    expect(added.validUntil - plan.start!).toBeLessThanOrEqual(600_000);
    expect(added.built.outputs[0]).toMatchObject({
      label: "wallet",
      address: instance.wallet.address,
      value: { ...before.value },
    });
    for (const input of added.built.inputs) {
      expect([instance.wallet.address, owner.address]).toContain(input.address);
    }
    for (const output of added.built.outputs.slice(1)) {
      expect(output).toMatchObject({ change: true, address: owner.address });
    }

    // Read back from the datum it wrote: the same eight fields.
    const read = decodeAccountState(
      instance,
      { ...chain, walletUtxo: madeUtxo(added, "wallet") },
      builder,
    ).permissions[0]!;
    expect({
      puller: read.puller,
      payee: read.payee,
      asset: read.asset,
      amount: read.amount,
      periodMs: read.periodMs,
      start: read.start,
      end: read.end,
      lastPeriod: read.lastPeriod,
    }).toEqual(written);
  });

  it("refuses a permission that is not well formed, before anything is built", async () => {
    const { builder, owner, merchant, token, instance, state } = scene;
    const add = (permission: Partial<NewPermission>) =>
      buildAddPermission(builder, {
        state: state(),
        payer: payerOf(owner),
        permission: {
          puller: paymentKeyHash(merchant.address),
          payee: merchant.address,
          asset: token,
          amount: PLAN_AMOUNT,
          periodMs: PERIOD_MS,
          ...permission,
        },
      });
    const invalid = (message: RegExp) => ({ code: "INVALID_PERMISSION", message });

    await expect(add({ puller: "ab".repeat(27) })).rejects.toMatchObject(invalid(/puller/));
    await expect(add({ puller: merchant.address })).rejects.toMatchObject(invalid(/puller/));
    await expect(
      add({ puller: paymentKeyHash(merchant.address).toUpperCase() }),
    ).rejects.toMatchObject(invalid(/puller/));
    await expect(add({ amount: -1n })).rejects.toMatchObject(invalid(/amount/));
    await expect(add({ periodMs: PERIOD_MS + 0.5 })).rejects.toMatchObject(invalid(/whole/));
    await expect(add({ periodMs: Number.NaN })).rejects.toMatchObject(invalid(/whole/));
    await expect(add({ start: T0 + 0.5 })).rejects.toMatchObject(invalid(/whole/));
    await expect(add({ start: 2 ** 60 })).rejects.toMatchObject(invalid(/whole/));
    await expect(add({ start: 0 })).rejects.toMatchObject(invalid(/10 minutes/));
    // The wallet's own script as the payee, with or without a stake part.
    const withStake = serializeAddressObj(
      scriptAddress(instance.wallet.scriptHash, paymentKeyHash(owner.address), false),
      0,
    );
    await expect(add({ payee: withStake })).rejects.toMatchObject(invalid(/payee/));
    // An end that is not a whole number never reaches a transaction.
    await expect(add({ end: T0 + 86_400_000.5 })).rejects.toThrow();
    // The wallet's own NFT, written in upper case: refused here, or by the
    // script when the builder runs it.
    await expect(
      add({
        asset: {
          policyId: instance.wallet.scriptHash.toUpperCase(),
          assetName: instance.wallet.tokenName,
        },
      }),
    ).rejects.toMatchObject({
      code: expect.stringMatching(/^(INVALID_PERMISSION|EVALUATION_FAILED)$/),
    });
  });

  it("holds the list to its cap, and each puller to one permission", async () => {
    const capped = await newScene({ maxPermissions: 1 });
    await capped.subscribe(capped.merchant);
    const again = (puller: string) =>
      buildAddPermission(capped.builder, {
        state: capped.state(),
        payer: payerOf(capped.owner),
        permission: {
          puller,
          payee: capped.merchant.address,
          asset: capped.token,
          amount: PLAN_AMOUNT,
          periodMs: PERIOD_MS,
        },
      });
    await expect(again(paymentKeyHash(capped.merchant.address))).rejects.toMatchObject({
      code: "INVALID_PERMISSION",
      message: /already has/,
    });
    await expect(again(paymentKeyHash(capped.third.address))).rejects.toMatchObject({
      code: "INVALID_PERMISSION",
      message: /already holds 1/,
    });
  });

  it("pays a third party what was asked, and keeps the rest in the wallet", async () => {
    const { builder, owner, third, token, instance, state } = scene;
    const before = state();
    const amount = { [token.unit]: 7n * ONE_TUSDM, lovelace: 1_500_000n };
    const pay = await buildOwnerPay(builder, {
      state: before,
      payer: payerOf(owner),
      recipient: third.address,
      amount,
    });
    expect(pay.requiredSigners).toEqual([instance.params.owner]);
    // `Constr 0 []` for both scripts: the wallet's `Spend`, and `OwnerSpend`.
    expect(pay.built.redeemers.map((redeemer) => redeemer.data)).toEqual([
      WALLET_SPEND,
      WALLET_SPEND,
    ]);

    const [payout, continuation, ...change] = pay.built.outputs;
    expect(payout).toMatchObject({ address: third.address, value: amount });
    expect(continuation).toMatchObject({ label: "wallet", address: instance.wallet.address });
    // Unit by unit, what the wallet held is what was paid plus what it keeps.
    for (const unit of Object.keys(before.value)) {
      expect((payout!.value[unit] ?? 0n) + (continuation!.value[unit] ?? 0n)).toBe(
        before.value[unit],
      );
    }
    expect(continuation!.value[instance.wallet.unit]).toBe(1n);
    // The permissions are written back as they were.
    expect(datumOf(pay, "wallet")).toBe(before.walletUtxo.output.plutusData);
    for (const output of change) expect(output).toMatchObject({ change: true, address: owner.address });

    const refuse = (recipient: string, value: Record<string, bigint>) =>
      buildOwnerPay(builder, { state: before, payer: payerOf(owner), recipient, amount: value });
    await expect(refuse(third.address, { [instance.wallet.unit]: 1n })).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
    });
    await expect(
      refuse(third.address, { [instance.wallet.unit.toUpperCase()]: 1n }),
    ).rejects.toMatchObject({
      code: expect.stringMatching(/^(INVALID_ARGUMENT|INSUFFICIENT_WALLET_FUNDS)$/),
    });
    await expect(
      refuse(third.address, { [token.unit]: before.value[token.unit]! + 1n }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_WALLET_FUNDS" });
    await expect(refuse(third.address, { [token.unit]: -1n })).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
    });
    // ADA the wallet needs for its own datum does not leave it.
    await expect(
      refuse(third.address, { lovelace: before.lovelace - 1_000_000n }),
    ).rejects.toMatchObject({
      code: "INSUFFICIENT_WALLET_ADA",
      details: { held: 1_000_000n },
    });
    // An output at the wallet's own script without its NFT would be lost: it
    // is refused before anything is built, as any script recipient is (OS-01).
    await expect(refuse(instance.wallet.address, { [token.unit]: 1n })).rejects.toMatchObject({
      code: "RECIPIENT_IS_SCRIPT",
    });
    // A stake address, and an address of mainnet, are no place to pay to.
    await expect(
      refuse(instance.pullPermissions.rewardAddress, { [token.unit]: 1n }),
    ).rejects.toMatchObject({
      code: expect.stringMatching(/^(INVALID_ARGUMENT|INVALID_ADDRESS)$/),
    });
    const onMainnet = serializeAddressObj(pubKeyAddress(paymentKeyHash(third.address)), 1);
    await expect(refuse(onMainnet, { [token.unit]: 1n })).rejects.toMatchObject({
      code: "NETWORK_MISMATCH",
    });
  });

  it("deposits what was asked on top of what the wallet holds", async () => {
    const { builder, owner, token, instance, state } = scene;
    const before = state();
    const deposit = await buildDeposit(builder, {
      state: before,
      payer: payerOf(owner),
      deposit: { lovelace: 2_000_000n, [token.unit]: 3n * ONE_TUSDM },
    });
    expect(deposit.requiredSigners).toEqual([instance.params.owner]);
    expect(deposit.built.prototype.body.withdrawals).toEqual({
      [instance.ownerDeposit.rewardAddress]: "0",
    });
    expect(deposit.built.outputs[0]).toMatchObject({
      label: "wallet",
      address: instance.wallet.address,
      value: {
        ...before.value,
        lovelace: before.lovelace + 2_000_000n,
        [token.unit]: before.value[token.unit]! + 3n * ONE_TUSDM,
      },
    });
    expect(datumOf(deposit, "wallet")).toBe(before.walletUtxo.output.plutusData);
    await expect(
      buildDeposit(builder, {
        state: before,
        payer: payerOf(owner),
        deposit: { lovelace: -1n },
      }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
  });

  it("does not build for another network than the account's", async () => {
    const { owner, token, instance, chain } = scene;
    const mainnet = new TxBuilder({
      network: "mainnet",
      params: DEFAULT_PROTOCOL_PARAMETERS,
      costModels: [
        DEFAULT_V1_COST_MODEL_LIST,
        DEFAULT_V2_COST_MODEL_LIST,
        DEFAULT_V3_COST_MODEL_LIST,
      ],
    });
    const state = decodeAccountState(instance, chain, mainnet);
    await expect(
      buildDeposit(mainnet, { state, payer: payerOf(owner), deposit: { lovelace: 2_000_000n } }),
    ).rejects.toMatchObject({ code: "NETWORK_MISMATCH" });
    await expect(
      buildOwnerPay(mainnet, {
        state,
        payer: payerOf(owner),
        recipient: owner.address,
        amount: { [token.unit]: 1n },
      }),
    ).rejects.toMatchObject({ code: "NETWORK_MISMATCH" });
    await expect(
      buildCreateAccount(mainnet, {
        payer: payerOf(owner),
        applyDelayMs: 0,
        minPeriodMs: PERIOD_MS,
        maxPermissions: 3,
      }),
    ).rejects.toMatchObject({ code: "NETWORK_MISMATCH" });
  });
});

describe.runIf(hasBundledBlueprint())("audit · the members the owner proposes", () => {
  it("keep the owner, the threshold and the list in force, and build on a pending change", async () => {
    const scene = await newScene();
    const { builder, owner, merchant, third, instance, state, chain, token } = scene;
    const ownerKey = instance.params.owner;
    const first = paymentKeyHash(merchant.address);
    const second = paymentKeyHash(third.address);
    const addPerm = async (puller: string, payee: string) => {
      const tx = await buildAddPermission(builder, {
        state: state(),
        payer: payerOf(owner),
        permission: { puller, payee, asset: token, amount: 10n, periodMs: PERIOD_MS },
      });
      scene.landWallet(tx, owner);
    };
    await addPerm(first, merchant.address);
    await addPerm(second, third.address);
    const propose = (members: string[], ttlMs = 30_000) =>
      buildProposeMembers(builder, { state: state(), payer: payerOf(owner), members, ttlMs });

    // The owner cannot be left out, or listed twice.
    await expect(propose([first])).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    await expect(propose([])).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    await expect(propose([ownerKey, first, first])).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
    });
    await expect(propose([ownerKey])).rejects.toMatchObject({ code: "MEMBERS_UNCHANGED" });

    const before = state();
    const proposed = await propose(membersWith(before, first));
    expect(proposed.requiredSigners).toEqual([ownerKey]);
    // The datum: the list in force untouched, the new one with threshold 1,
    // and the delay counted from the end of the transaction's validity.
    const until = proposed.built.validity!.until!;
    expect(proposed.built.validity).toMatchObject({ from: slotStart(builder, chain.now) });
    expect(until - proposed.built.validity!.from!).toBe(30_000);
    expect(proposed.applyAfter).toBe(until + instance.params.applyDelayMs);
    expect(datumOf(proposed, "settings")).toBe(
      toCbor(
        settingsDatumToData({
          current: before.settingsDatum.current,
          next: walletConfigToData({ members: [ownerKey, first], threshold: 1 }),
          nextApply: proposed.applyAfter,
        }),
      ),
    );
    // The Settings keeps its address and its value.
    expect(proposed.built.outputs[0]).toMatchObject({
      label: "settings",
      address: instance.settings.address,
      value: before.settingsUtxo.output.amount.reduce<Record<string, bigint>>(
        (value, asset) => ({ ...value, [asset.unit]: BigInt(asset.quantity) }),
        {},
      ),
    });
    scene.landSettings(proposed, owner);

    // While that change is pending, the next list starts from it: the first
    // merchant is not dropped by subscribing to a second one.
    const pending = state();
    expect(pending.members).toEqual([ownerKey]);
    expect(membersWith(pending, second)).toEqual([ownerKey, first, second]);
    expect(membersWith(pending, first)).toEqual([ownerKey, first]);
    expect(membersWithout(pending, first)).toEqual([ownerKey]);
    expect(membersWithout(pending, ownerKey)).not.toContain(ownerKey);
    await expect(propose(membersWithout(pending, ownerKey))).rejects.toMatchObject({
      code: "INVALID_ARGUMENT",
    });

    // Not before its time, and then exactly the list that was proposed.
    await expect(
      buildApplyMembers(builder, { state: pending, payer: payerOf(owner) }),
    ).rejects.toMatchObject({ code: "TOO_EARLY_TO_APPLY" });
    chain.now = proposed.applyAfter - 1;
    await expect(
      buildApplyMembers(builder, { state: state(), payer: payerOf(owner) }),
    ).rejects.toMatchObject({ code: "TOO_EARLY_TO_APPLY" });
    chain.now = proposed.applyAfter;
    const applied = await buildApplyMembers(builder, { state: state(), payer: payerOf(owner) });
    expect(applied.requiredSigners).toEqual([ownerKey]);
    expect(applied.built.validity).toMatchObject({
      invalidBefore: builder.slotAt(proposed.applyAfter),
      from: proposed.applyAfter,
    });
    expect(datumOf(applied, "settings")).toBe(
      toCbor(
        settingsDatumToData({
          current: walletConfigToData({ members: [ownerKey, first], threshold: 1 }),
          next: null,
          nextApply: null,
        }),
      ),
    );
  });
});

describe.runIf(hasBundledBlueprint())("audit · the two transactions that create an account", () => {
  it("spend two seeds, register both delegates, and start with nothing granted", async () => {
    const builder = offlineBuilder();
    const owner = await newActor();
    const ownerKey = paymentKeyHash(owner.address);
    const created = await buildCreateAccount(builder, {
      payer: payerOf(owner),
      applyDelayMs: 60_000,
      minPeriodMs: PERIOD_MS,
      maxPermissions: 3,
    });
    const { launch, mint, instance, account } = created;
    const { params } = await builder.chain();

    // Each one-shot policy has a seed of its own, among the inputs of its mint.
    expect(account.settingsSeed).not.toEqual(account.walletSeed);
    expect(launch.built.inputs.map(outRef)).toContain(
      `${account.settingsSeed.txHash}#${account.settingsSeed.outputIndex}`,
    );
    expect(mint.built.inputs.map(outRef)).toContain(
      `${account.walletSeed.txHash}#${account.walletSeed.outputIndex}`,
    );
    for (const tx of [launch, mint]) {
      expect(tx.requiredSigners).toEqual([ownerKey]);
      for (const input of tx.built.inputs) expect(input.address).toBe(owner.address);
      for (const output of tx.built.outputs.slice(1)) {
        expect(output).toMatchObject({ change: true, address: owner.address });
      }
    }

    // The Settings: the owner alone, threshold 1, nothing pending.
    expect(launch.built.prototype.body.mint).toEqual({
      [instance.settings.policyId]: { [instance.settings.tokenName]: "1" },
    });
    expect(launch.built.outputs[0]).toMatchObject({
      label: "settings",
      address: instance.settings.address,
    });
    expect(datumOf(launch, "settings")).toBe(
      toCbor(
        settingsDatumToData({
          current: walletConfigToData({ members: [ownerKey], threshold: 1 }),
          next: null,
          nextApply: null,
        }),
      ),
    );
    expect(launch.built.prototype.body.certs ?? null).toBeNull();

    // The wallet: one NFT, `pull_permissions` with no permission as its only
    // spender, `owner_deposit` as its only depositor, both registered here,
    // each with the deposit the protocol asks.
    expect(mint.built.prototype.body.mint).toEqual({
      [instance.wallet.scriptHash]: { [instance.wallet.tokenName]: "1" },
    });
    expect(mint.built.outputs[0]).toMatchObject({
      label: "wallet",
      address: instance.wallet.address,
      value: { [instance.wallet.unit]: 1n },
    });
    const minted = decodeAccountState(
      instance,
      { walletUtxo: madeUtxo(mint, "wallet"), settingsUtxo: madeUtxo(launch, "settings"), now: T0 },
      builder,
    );
    expect(minted.permissions).toEqual([]);
    expect(minted.members).toEqual([ownerKey]);
    expect(minted.threshold).toBe(1);
    expect(minted.pendingMembers).toBeNull();
    expect(minted.depositor.scriptHash).toBe(instance.ownerDeposit.scriptHash);
    expect(mint.built.prototype.body.certs).toEqual(
      [instance.pullPermissions.scriptHash, instance.ownerDeposit.scriptHash].map((hash) => ({
        type: "STAKE_REGISTRATION",
        value: {
          stake_credential: { type: "SCRIPT", value: hash },
          coin: String(params.keyDeposit),
        },
      })),
    );
    expect(mint.built.prototype.body.withdrawals ?? null).toBeNull();

    // Both scripts are pinned to this owner and this wallet.
    expect(deserializeAddress(instance.wallet.address).scriptHash).toBe(instance.wallet.scriptHash);
    expect(instance.params.owner).toBe(ownerKey);
  });

  it("are not built with parameters the validators cannot work with", async () => {
    const builder = offlineBuilder();
    const create = async (minPeriodMs: number, maxPermissions: number, applyDelayMs = 0) =>
      buildCreateAccount(builder, {
        payer: payerOf(await newActor()),
        applyDelayMs,
        minPeriodMs,
        maxPermissions,
      });
    const invalid = { code: "INVALID_ARGUMENT" };
    await expect(create(0, 3)).rejects.toMatchObject(invalid);
    await expect(create(-60_000, 3)).rejects.toMatchObject(invalid);
    await expect(create(60_000.5, 3)).rejects.toMatchObject(invalid);
    await expect(create(PERIOD_MS, 0)).rejects.toMatchObject(invalid);
    await expect(create(PERIOD_MS, 2.5)).rejects.toMatchObject(invalid);
    await expect(create(PERIOD_MS, 3, 0.5)).rejects.toMatchObject(invalid);
    // The owner's key is the key of the payer's address, or a key hash.
    await expect(
      buildLaunchSettings(builder, {
        payer: payerOf(await newActor()),
        owner: "not a key hash",
        applyDelayMs: 0,
        maxPermissions: 3,
      }),
    ).rejects.toMatchObject(invalid);
  });
});

describe.runIf(hasBundledBlueprint())("audit · Phase 2 builder hardening (OS-09..OS-16)", () => {
  it("refuses unsafe end, invalid asset/payee/member formats, and excessive applyDelayMs (OS-09, OS-10, OS-16)", async () => {
    const scene = await newScene();
    const { builder, owner, merchant, state } = scene;
    const token = tusdm(paymentKeyHash(owner.address));

    await expect(
      buildAddPermission(builder, {
        state: state(),
        payer: payerOf(owner),
        permission: {
          puller: paymentKeyHash(merchant.address),
          payee: merchant.address,
          asset: token,
          amount: 10n,
          periodMs: PERIOD_MS,
          end: 2 ** 60,
        },
      }),
    ).rejects.toMatchObject({ code: "INVALID_PERMISSION" });

    await expect(
      buildAddPermission(builder, {
        state: state(),
        payer: payerOf(owner),
        permission: {
          puller: paymentKeyHash(merchant.address),
          payee: merchant.address,
          asset: token,
          amount: 10n,
          periodMs: PERIOD_MS,
          end: T0 + 0.5,
        },
      }),
    ).rejects.toMatchObject({ code: "INVALID_PERMISSION" });

    await expect(
      buildAddPermission(builder, {
        state: state(),
        payer: payerOf(owner),
        permission: {
          puller: paymentKeyHash(merchant.address),
          payee: scene.instance.pullPermissions.rewardAddress,
          asset: token,
          amount: 10n,
          periodMs: PERIOD_MS,
        },
      }),
    ).rejects.toMatchObject({ code: "INVALID_PERMISSION" });

    await expect(
      buildAddPermission(builder, {
        state: state(),
        payer: payerOf(owner),
        permission: {
          puller: paymentKeyHash(merchant.address),
          payee: merchant.address,
          asset: { policyId: "not-a-policy", assetName: "" },
          amount: 10n,
          periodMs: PERIOD_MS,
        },
      }),
    ).rejects.toMatchObject({ code: "INVALID_PERMISSION" });

    await expect(
      buildCreateAccount(builder, {
        payer: payerOf(owner),
        applyDelayMs: -1,
        minPeriodMs: PERIOD_MS,
        maxPermissions: 3,
      }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });

    await expect(
      buildCreateAccount(builder, {
        payer: payerOf(owner),
        applyDelayMs: MAX_APPLY_DELAY_MS + 1,
        minPeriodMs: PERIOD_MS,
        maxPermissions: 3,
      }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
  });

  it("refuses injected unknown keys in buildProposeMembers (OS-11)", async () => {
    const scene = await newScene();
    const { builder, owner, merchant, state } = scene;
    const intruder = "ee".repeat(28);
    const poisoned: AccountState = {
      ...state(),
      pendingMembers: {
        members: [scene.instance.params.owner, intruder],
        threshold: 1,
        applyAfter: T0,
      },
    };
    await expect(
      buildProposeMembers(builder, {
        state: poisoned,
        payer: payerOf(owner),
        members: membersWith(poisoned, paymentKeyHash(merchant.address)),
      }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
  });

  it("refuses excessive fee or collateral from manipulated protocol parameters (OS-12)", async () => {
    const scene = await newScene();
    const { owner, merchant, state } = scene;
    await scene.subscribe(merchant, { amount: 10n });

    const highFeeBuilder = new TxBuilder({
      network: "preprod",
      params: { ...DEFAULT_PROTOCOL_PARAMETERS, minFeeB: DEFAULT_PROTOCOL_PARAMETERS.minFeeB * 1000 },
      costModels: [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
    });
    await expect(
      buildPull(highFeeBuilder, {
        state: state(),
        payer: payerOf(merchant),
        expected: soldIn(state(), merchant),
      }),
    ).rejects.toMatchObject({ code: "EXCESSIVE_FEE" });

    const highCollateralBuilder = new TxBuilder({
      network: "preprod",
      params: { ...DEFAULT_PROTOCOL_PARAMETERS, collateralPercent: 50_000 },
      costModels: [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
    });
    await expect(
      buildPull(highCollateralBuilder, {
        state: state(),
        payer: payerOf(merchant),
        expected: soldIn(state(), merchant),
      }),
    ).rejects.toMatchObject({ code: "EXCESSIVE_FEE" });

    // Owner still works in normal scene
    expect(owner.address).toContain("addr_test1");
  });

  it("covers period 24 and 256+ min-ADA when funded to buildAddPermission's missing amount (OS-13)", async () => {
    const scene = await newScene();
    const { builder, owner, merchant, team, third, state, chain, token } = scene;
    const minted = await buildMintTusdm(builder, {
      payer: payerOf(team),
      recipients: [{ address: owner.address, quantity: 1000n }],
    });
    settle(minted, team, owner);
    const dep = await buildDeposit(builder, {
      state: state(),
      payer: payerOf(owner),
      deposit: { [token.unit]: 1000n },
    });
    scene.landWallet(dep, owner);

    const drain = state().lovelace - 1_600_000n;
    if (drain > 0n) {
      const drained = await buildOwnerPay(builder, {
        state: state(),
        payer: payerOf(owner),
        recipient: third.address,
        amount: { lovelace: drain },
      });
      scene.landWallet(drained, owner, third);
    }

    let missing = 0n;
    try {
      await buildAddPermission(builder, {
        state: state(),
        payer: payerOf(owner),
        permission: {
          puller: paymentKeyHash(merchant.address),
          payee: merchant.address,
          asset: token,
          amount: 10n,
          periodMs: PERIOD_MS,
        },
      });
    } catch (err) {
      missing = (err as { details: { missing: bigint } }).details.missing;
    }
    expect(missing).toBeGreaterThan(0n);

    const topup = await buildDeposit(builder, {
      state: state(),
      payer: payerOf(owner),
      deposit: { lovelace: missing },
    });
    scene.landWallet(topup, owner);

    await scene.subscribe(merchant, { amount: 10n });
    for (const p of [1, 23, 24, 256]) {
      chain.now = periodStart(state().permissions[0]!, p);
      const pull = await buildPull(builder, {
        state: state(),
        payer: payerOf(merchant),
        expected: soldIn(state(), merchant),
      });
      scene.landWallet(pull, merchant, third);
      expect(pull.period).toBe(p);
    }
  });

  it("pickSeed selects randomly across eligible ADA-only UTxOs rather than deterministically picking the largest (OS-14)", () => {
    const utxos = [0, 1, 2, 3, 4].map((i) => ({
      txHash: `${i}0`.repeat(32),
      outputIndex: i,
      address: "addr_test1vz09v9y229326y0p3333333333333333333333333333333333333333333333333333333333333333333333333333s5k7k8",
      value: { lovelace: BigInt(10_000_000 + i * 1_000_000) },
    }));
    const picked = new Set<number>();
    for (let k = 0; k < 40; k++) {
      picked.add(pickSeed(utxos).outputIndex);
    }
    expect(picked.size).toBeGreaterThan(1);
  });
});
