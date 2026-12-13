import {
  output,
  type PartEntry,
  pubKeyAddress,
  serializeAddressObj,
  toMeshUtxo,
  TxBuildError,
  type TxBuilder,
  type UTxO,
} from "@meshsdk/core";
import { launchParts, walletConfigToData, walletMintParts } from "@contracts-library/meshjs";
import { beforeAll, describe, expect, it } from "vitest";

import { instantiate, instantiateSettings, WALLET_TOKEN_NAME } from "@off-chain/account.js";
import { hasBundledBlueprint } from "@off-chain/blueprint.js";
import { isOneSignError } from "@off-chain/errors.js";
import { type AccountState, decodeAccountState } from "@off-chain/state.js";
import { type Actor, newActor, offlineBuilder, payerOf, settle, T0 } from "@off-chain/testing/offline.js";
import { buildUnsigned, paymentKeyHash, type UnsignedTx } from "@off-chain/tx/common.js";
import { permissionOf } from "@off-chain/tx/owner.js";
import { buildMintTusdm, ONE_TUSDM, type Tusdm, tusdm } from "@off-chain/tx/tusdm.js";

import type { AccountRecord } from "@/types";

import {
  applyPending,
  charge,
  closeAccount,
  createAccount,
  deposit,
  pay,
  type PlanTerms,
  revoke,
  subscribe,
} from "./actions";
import { type Chain, instanceOf } from "./onesign";
import type { TxSession } from "./tx";

// Security audit, area C (frontend). The operations of the browser on the
// off-chain library's chain in memory, as `actions.test.ts` runs them: the
// builder evaluates the compiled scripts on every transaction, and each actor
// signs with its own key. These are the refusals a view relies on when its
// own gate (a disabled button) is not there: each passes while they hold.

const MINUTE = 60_000;
const BLOCK_MS = 20_000;
const PLAN_AMOUNT = 20n * ONE_TUSDM;

describe.runIf(hasBundledBlueprint())("audit: what the operations refuse by themselves", () => {
  let builder: TxBuilder;
  let chain: Chain;
  let owner: Actor;
  let merchant: Actor;
  let stranger: Actor;
  let team: Actor;
  let token: Tusdm;
  let record: AccountRecord;
  let plan: PlanTerms;

  let walletUtxo: UTxO | undefined;
  let settingsUtxo: UTxO | undefined;
  let now = T0;
  const confirmed: UnsignedTx[] = [];

  const state = (): AccountState => {
    if (walletUtxo === undefined || settingsUtxo === undefined) throw new Error("No account yet");
    return decodeAccountState(instanceOf(record.params), { walletUtxo, settingsUtxo, now }, builder);
  };
  const held = (): bigint => state().tokens[token.unit] ?? 0n;
  const holding = (actor: Actor, unit: string): bigint =>
    actor.utxos.reduce((sum, utxo) => sum + (utxo.value[unit] ?? 0n), 0n);

  function land(tx: UnsignedTx): void {
    settle(tx, owner, merchant, stranger, team);
    const spent = new Set(tx.built.inputs.map((i) => `${i.txHash}#${i.outputIndex}`));
    if (walletUtxo && spent.has(`${walletUtxo.input.txHash}#${walletUtxo.input.outputIndex}`)) {
      walletUtxo = undefined;
    }
    if (settingsUtxo && spent.has(`${settingsUtxo.input.txHash}#${settingsUtxo.input.outputIndex}`)) {
      settingsUtxo = undefined;
    }
    for (const made of tx.built.outputs) {
      if (made.label === "wallet") walletUtxo = toMeshUtxo(made);
      if (made.label === "settings") settingsUtxo = toMeshUtxo(made);
    }
    confirmed.push(tx);
    now += BLOCK_MS;
  }

  /** A session for `actor`, counting what it hands to the node. */
  function sessionOf(actor: Actor, options: { stopAtWait?: boolean } = {}) {
    const sent = { signed: 0, submitted: 0 };
    const keyHash = paymentKeyHash(actor.address);
    const session: TxSession = {
      chain,
      keyHash,
      keyHashes: [keyHash],
      address: actor.address,
      signal: new AbortController().signal,
      progress: () => {},
      payer: async () => payerOf(actor),
      state: async (_record, chargeOptions) => {
        if (walletUtxo === undefined || settingsUtxo === undefined) throw new Error("No account yet");
        return decodeAccountState(
          instanceOf(record.params),
          { walletUtxo, settingsUtxo, now },
          builder,
          chargeOptions,
        );
      },
      untilChain: async (time) => {
        if (options.stopAtWait) throw new Error("stopped at the wait");
        now = Math.max(now, time);
      },
      sign: async (tx) => {
        await tx.built.sign({ signers: actor.wallet, partial: false });
        sent.signed += 1;
      },
      submit: async () => {
        sent.submitted += 1;
      },
      confirm: async (tx) => land(tx),
      send: async (tx) => {
        await session.sign(tx);
        await session.submit(tx);
        await session.confirm(tx);
        return tx.txHash;
      },
    };
    return { session, sent };
  }

  beforeAll(async () => {
    builder = offlineBuilder();
    chain = { builder, reader: {} as Chain["reader"] };
    [owner, merchant, stranger, team] = await Promise.all([
      newActor(),
      newActor(),
      newActor(),
      newActor(),
    ]);
    token = tusdm(paymentKeyHash(team.address));
    plan = {
      puller: paymentKeyHash(merchant.address),
      payee: merchant.address,
      amount: PLAN_AMOUNT,
      periodMs: MINUTE,
    };
    const params = await createAccount(sessionOf(owner).session, null);
    record = { address: instanceOf(params).wallet.address, params, tusdm: token };
    const minted = await buildMintTusdm(builder, {
      payer: payerOf(team),
      recipients: [{ address: owner.address, quantity: 500n * ONE_TUSDM }],
    });
    settle(minted, owner, team);
    await deposit(sessionOf(owner).session, record, { tusdm: 100n * ONE_TUSDM, lovelace: null });
  });

  it("the account is made for the key that signed its creation, and for nobody else", () => {
    expect(record.params.owner).toBe(paymentKeyHash(owner.address));
    expect(state().members).toEqual([record.params.owner]);
    expect(state().threshold).toBe(1);
    expect(state().permissions).toEqual([]);
  });

  it("a payment out of the account by someone else is never submitted", async () => {
    const before = held();
    const landed = confirmed.length;
    const { session, sent } = sessionOf(stranger);
    await expect(pay(session, record, stranger.address, 10n * ONE_TUSDM)).rejects.toMatchObject({
      code: "MISSING_SIGNATURES",
    });
    expect(sent.submitted).toBe(0);
    expect(confirmed).toHaveLength(landed);
    expect(held()).toBe(before);
  });

  it("a permission added by someone else is never submitted", async () => {
    const landed = confirmed.length;
    const self: PlanTerms = {
      puller: paymentKeyHash(stranger.address),
      payee: stranger.address,
      amount: 100n * ONE_TUSDM,
      periodMs: MINUTE,
    };
    const { session, sent } = sessionOf(stranger);
    await expect(subscribe(session, record, self, () => now)).rejects.toMatchObject({
      code: "MISSING_SIGNATURES",
    });
    expect(sent.submitted).toBe(0);
    expect(confirmed).toHaveLength(landed);
    expect(state().permissions).toEqual([]);
  });

  it("writes the plan's own terms, and no others, when the owner subscribes", async () => {
    await subscribe(sessionOf(owner).session, record, plan, () => now);
    const permission = permissionOf(state(), plan.puller);
    expect(permission).toMatchObject({
      puller: plan.puller,
      payee: plan.payee,
      asset: { policyId: token.policyId, assetName: token.assetName },
      amount: plan.amount,
      periodMs: plan.periodMs,
      end: null,
      lastPeriod: -1,
      pullerIsMember: true,
    });
    expect(state().permissions).toHaveLength(1);
    // The members are the owner and that merchant, and the threshold is still one.
    expect(state().members).toEqual([record.params.owner, plan.puller]);
    expect(state().threshold).toBe(1);
    expect(state().pendingMembers).toBeNull();
  });

  it("a charge moves what it reports: the amount, to the payee, and nothing else of the account", async () => {
    const permission = permissionOf(state(), plan.puller);
    now = Math.max(now, permission.start + 5_000);
    const before = state();
    const paidBefore = holding(merchant, token.unit);
    const result = await charge(sessionOf(merchant).session, record, () => now, {
      payee: plan.payee,
      asset: token,
      amount: plan.amount,
      periodMs: plan.periodMs,
    });
    const after = state();

    expect(result.amount).toBe(plan.amount);
    expect((before.tokens[token.unit] ?? 0n) - (after.tokens[token.unit] ?? 0n)).toBe(result.amount);
    expect(holding(merchant, token.unit) - paidBefore).toBe(result.amount);
    // The account's ADA is not what pays for a charge.
    expect(after.lovelace).toBe(before.lovelace);
    expect(permissionOf(after, plan.puller).lastPeriod).toBe(result.period);
  });

  it("a charge by a wallet that is not the puller stops before anything is built", async () => {
    const landed = confirmed.length;
    const { session, sent } = sessionOf(stranger);
    await expect(
      charge(session, record, () => now, {
        payee: plan.payee,
        asset: token,
        amount: plan.amount,
        periodMs: plan.periodMs,
      }),
    ).rejects.toMatchObject({ code: "NO_PERMISSION" });
    expect(sent.signed).toBe(0);
    expect(confirmed).toHaveLength(landed);
  });

  it("a revocation by someone else is never submitted, the merchant's own included", async () => {
    for (const actor of [stranger, merchant]) {
      const landed = confirmed.length;
      const { session, sent } = sessionOf(actor);
      await expect(revoke(session, record, plan.puller)).rejects.toMatchObject({
        code: "MISSING_SIGNATURES",
      });
      expect(sent.submitted).toBe(0);
      expect(confirmed).toHaveLength(landed);
    }
    expect(state().permissions).toHaveLength(1);
  });

  it("paying the account's own Smart Wallet address is refused before the wallet is asked to sign", async () => {
    // Such an output would hold no NFT and could never be spent again. Since
    // OS-01 it is refused before anything is built: the address is a script's.
    const before = held();
    const { session, sent } = sessionOf(owner);
    await expect(pay(session, record, record.address, 10n * ONE_TUSDM)).rejects.toSatisfy(
      (error) => isOneSignError(error) && error.code === "RECIPIENT_IS_SCRIPT",
    );
    expect(sent.signed).toBe(0);
    expect(held()).toBe(before);
  });

  it("a pending change of members is not applied by someone else", async () => {
    // The owner revokes and proposes the list without the merchant, and stops at the wait.
    await expect(
      revoke(sessionOf(owner, { stopAtWait: true }).session, record, plan.puller),
    ).rejects.toThrow("stopped at the wait");
    const pending = state().pendingMembers;
    expect(pending?.members).toEqual([record.params.owner]);
    now = (pending?.applyAfter ?? now) + BLOCK_MS;

    for (const actor of [stranger, merchant]) {
      const landed = confirmed.length;
      const { session, sent } = sessionOf(actor);
      await expect(applyPending(session, record)).rejects.toMatchObject({
        code: "MISSING_SIGNATURES",
      });
      expect(sent.submitted).toBe(0);
      expect(confirmed).toHaveLength(landed);
    }
    expect(state().pendingMembers).not.toBeNull();
    await applyPending(sessionOf(owner).session, record);
    expect(state().members).toEqual([record.params.owner]);
  });

  it("supports paying ADA and closing the account via closeAccount (OS-07)", async () => {
    const { session } = sessionOf(owner);
    const paidBefore = holding(stranger, "lovelace");
    await pay(session, record, stranger.address, { tusdm: 0n, lovelace: 2_000_000n });
    expect(holding(stranger, "lovelace") - paidBefore).toBe(2_000_000n);

    if (state().pendingMembers !== null) {
      now = state().pendingMembers!.applyAfter + BLOCK_MS;
      await applyPending(session, record);
    }
    expect(state().members).toEqual([record.params.owner]);
    await closeAccount(session, record);
    expect(walletUtxo).toBeUndefined();
    expect(settingsUtxo).toBeUndefined();
  });
});

describe("audit: the builder of the app is a builder for preprod", () => {
  it("refuses a payer whose addresses are on mainnet", async () => {
    const actor = await newActor();
    const onMainnet = serializeAddressObj(pubKeyAddress(paymentKeyHash(actor.address)), 1);
    expect(onMainnet.startsWith("addr1")).toBe(true);
    const payer = {
      changeAddress: onMainnet,
      utxos: actor.utxos.map((utxo) => ({ ...utxo, address: onMainnet })),
    };
    await expect(
      buildUnsigned(offlineBuilder(), [output({ address: actor.address, value: { lovelace: 2_000_000n } })], payer),
    ).rejects.toSatisfy((error) => TxBuildError.is(error, "NETWORK_MISMATCH"));
  });

  it("refuses an output to a mainnet address", async () => {
    const actor = await newActor();
    const onMainnet = serializeAddressObj(pubKeyAddress(paymentKeyHash(actor.address)), 1);
    await expect(
      buildUnsigned(
        offlineBuilder(),
        [output({ address: onMainnet, value: { lovelace: 2_000_000n } })],
        payerOf(actor),
      ),
    ).rejects.toSatisfy((error) => TxBuildError.is(error, "NETWORK_MISMATCH"));
  });
});

describe.runIf(hasBundledBlueprint())("audit: an account for a key that does not sign", () => {
  // Why the owner of a pasted account can be relied on: nobody but the holder
  // of a key can put on chain an account whose owner is that key. The scripts
  // here are ContractsLibrary's Settings and Smart Wallet, as the app uses them.

  /** The script the builder's evaluator blames for refusing `parts`, or "accepted". */
  async function refusedBy(builder: TxBuilder, parts: readonly PartEntry[], payer: Actor): Promise<string> {
    try {
      await buildUnsigned(builder, parts, payerOf(payer));
    } catch (error) {
      if (!TxBuildError.is(error, "EVALUATION_FAILED")) throw error;
      return /script: ([0-9a-f]{56})/.exec(error.message)?.[1] ?? "?";
    }
    return "accepted";
  }

  it("cannot be launched or minted by someone else: both scripts want the owner's signature", async () => {
    const [attacker, victim] = await Promise.all([newActor(), newActor()]);
    const builder = offlineBuilder();
    const victimKey = paymentKeyHash(victim.address);
    const attackerKey = paymentKeyHash(attacker.address);
    const [settingsSeed, walletSeed] = attacker.utxos;
    if (settingsSeed === undefined || walletSeed === undefined) throw new Error("Two UTxOs are needed");
    const refOf = (utxo: { txHash: string; outputIndex: number }) => ({
      txHash: utxo.txHash,
      outputIndex: utxo.outputIndex,
    });

    // The Settings: the attacker pays and provides the seed; the owner is the victim.
    const settings = instantiateSettings(victimKey, refOf(settingsSeed), 60_000, 0);
    const launch = launchParts({
      script: settings.script,
      seedUtxo: toMeshUtxo(settingsSeed),
      datum: {
        current: walletConfigToData({ members: [victimKey, attackerKey], threshold: 1 }),
        next: null,
        nextApply: null,
      },
      applyAuth: { kind: "key", hash: victimKey },
      networkId: 0,
      minUtxoLovelace: 3_000_000n,
    });
    // Named as a signer, the victim is what the transaction waits for...
    const named = await buildUnsigned(builder, launch, payerOf(attacker));
    expect(named.requiredSigners).toContain(victimKey);
    await expect(
      named.built.sign({ signers: attacker.wallet, partial: false }),
    ).rejects.toMatchObject({ code: "MISSING_SIGNATURES" });
    // ...and left out (the first part is the authorization), the Settings refuses its own mint.
    expect(await refusedBy(builder, launch.slice(1), attacker)).toBe(settings.policyId);

    // The Smart Wallet, the same way.
    const instance = instantiate(
      {
        owner: victimKey,
        settingsSeed: refOf(settingsSeed),
        applyDelayMs: 60_000,
        walletSeed: refOf(walletSeed),
        minPeriodMs: 60_000,
        maxPermissions: 3,
      },
      0,
    );
    const mint = walletMintParts({
      script: instance.wallet.script,
      walletTokenName: WALLET_TOKEN_NAME,
      seedUtxo: toMeshUtxo(walletSeed),
      datum: {
        spenders: [{ scriptHash: instance.pullPermissions.scriptHash, data: [] }],
        depositors: [{ scriptHash: instance.ownerDeposit.scriptHash, data: 0 }],
      },
      admin: { kind: "key", hash: victimKey },
      registerScripts: [instance.pullPermissions.script, instance.ownerDeposit.script],
      networkId: 0,
    });
    const namedMint = await buildUnsigned(builder, mint, payerOf(attacker));
    expect(namedMint.requiredSigners).toContain(victimKey);
    await expect(
      namedMint.built.sign({ signers: attacker.wallet, partial: false }),
    ).rejects.toMatchObject({ code: "MISSING_SIGNATURES" });
    expect(await refusedBy(builder, mint.slice(1), attacker)).toBe(instance.wallet.scriptHash);
  });
});
