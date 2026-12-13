import {
  type Budget,
  type BuiltOutput,
  type Data,
  guard,
  type MeshWallet,
  minCoin,
  output,
  outputOf,
  type PartEntry,
  type PlutusScript,
  referenceInput,
  spend,
  TxBuilder,
  type TxPart,
  validity,
  withdrawal,
} from "@meshsdk/core";
import {
  deregisterWithdrawalScript,
  walletDepositParts,
  walletSpendParts as libraryWalletSpendParts,
  walletSpendRedeemer,
  walletUpdatePermissionsParts,
} from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import {
  type AccountInstance,
  type AccountState,
  addPermissionRedeemer,
  assetsOf,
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
  chainTime,
  fetchAccountState,
  lovelaceToDeposit,
  NEVER_CHARGED,
  type NewPermission,
  ONE_TUSDM,
  outputReferenceToData,
  type Payer,
  paymentKeyHash,
  periodAt,
  periodEnd,
  periodStart,
  type Permission,
  permissionOf,
  type PermissionState,
  permissionToData,
  plutusJsonToData,
  pullParts,
  type PullTerms,
  pullRedeemer,
  type PullWindow,
  pullWindow,
  revokeRedeemer,
  signAndSubmit,
  slotStart,
  subtractValue,
  toCbor,
  type Tusdm,
  tusdm,
  unitOf,
  type UnsignedTx,
  type Value,
  walletDatumOf,
  walletOutput,
  walletSpendParts,
  withLastPeriod,
} from "./index.js";
import { waitForTx, waitUntil } from "./node.js";
import {
  canRunOnDevnet,
  devnetBuilder,
  devnetProvider,
  freshWallets,
} from "./testing/devnet.js";

// The battery of attacks, on a real local devnet (Yaci DevKit), against the
// compiled Smart Wallet and Settings of ContractsLibrary and our two
// validators. `docs/security.md` lists the cases with the rule behind each.
//
// Every attack is a whole transaction, signed and SUBMITTED: it is built
// without evaluating its scripts (a `TxBuilder` with `evaluator: null`, and
// execution units stated by hand), so that the builder cannot refuse it and
// the node has to. For each one the test checks:
//
//   (a) that the node refuses it;
//   (b) what refused it, in the node's own words. A transaction whose scripts
//       fail is refused with `ValidationTagMismatch`, and the node names the
//       hash of EVERY script that failed: `pull_permissions` or
//       `owner_deposit` (ours), the Smart Wallet (the library's), or several.
//       A transaction refused before any script runs carries a rule of the
//       ledger instead, such as `OutsideValidityIntervalUTxO`;
//   (c) that the wallet UTxO is still the same one, with the same value and
//       the same datum.
//
// The same transaction is also built with the builder's own evaluator, which
// names the first script that fails, or builds it when only the ledger objects.
//
// Wherever it can, an attack differs from a transaction that is accepted in
// ONE detail, so that the refusal says which rule caught it: the scripts are
// compiled without traces and do not say which check failed. The transaction
// it departs from is run through the scripts on the same state, and the
// accepted ones are in the battery too: the charges of B and C, and the batch
// of two wallets with one tagged payment each.
//
// One scenario serves the whole battery, to keep it short:
//
//   • user A: a wallet with 100 tUSDM, subscribed to merchant B (20 tUSDM per
//     period, paid to B's treasury address) and to merchant C (10 tUSDM per
//     period, with an `end`);
//   • user A2: another wallet, subscribed to B with the same plan;
//   • D: a stranger, with keys and ADA and nothing else;
//   • periods of 20 seconds and at most 3 permissions per wallet.
//
// It runs only when a devnet is up and the blueprint is bundled, and skips
// otherwise (see ./testing/devnet.ts).

const PERIOD_MS = 20_000;
const APPLY_DELAY_MS = 0;
const MAX_PERMISSIONS = 3;
/** How long a proposal stays valid: the apply has to wait for this window. */
const PROPOSE_TTL_MS = 8_000;
/** About how long a transaction takes to land and be seen by the indexer. */
const LAND_MS = 4_000;
const B_AMOUNT = 20n * ONE_TUSDM;
const C_AMOUNT = 10n * ONE_TUSDM;
/** C's plan ends when this many periods have passed. */
const C_PERIODS = 4;
/**
 * ADA each wallet holds beyond what its largest datum needs, so that a
 * continuation that loses a little lovelace is still above the minimum: the
 * ledger then has no objection of its own to attack 5.
 */
const SPARE_LOVELACE = 3_000_000n;
/**
 * Execution units stated for every script of a transaction built without an
 * evaluator: several times what a charge uses (about 0.6 M memory and 0.2 G
 * steps per script), so that no script fails for lack of them.
 */
const ROOMY: Budget = { mem: 3_000_000, steps: 1_500_000_000 };

type Actor = { wallet: MeshWallet; address: string; key: string };

/** What turned a transaction down, as the node says it. */
type Refusal =
  /** Its scripts ran and these failed (phase 2), by the names of `scriptNames`. */
  | { by: "scripts"; scripts: string[] }
  /** A rule of the ledger, before any script ran (phase 1). */
  | { by: "ledger"; rule: string };

/** One line of the report. */
type Row = {
  id: string;
  attack: string;
  expected: "refused" | "accepted";
  got: "refused" | "accepted";
  /** Who refused it, according to the node. */
  node: string;
  /** The verdict of the builder's own evaluator on the same transaction. */
  offChain: string;
  /** tUSDM in the wallet before and after. */
  wallet: string;
};

/** The parts of a list, flat, without the entries a build skips. */
function flatten(parts: PartEntry): TxPart[] {
  if (parts === false || parts === null || parts === undefined) return [];
  if (Array.isArray(parts)) return (parts as readonly PartEntry[]).flatMap(flatten);
  return [parts as TxPart];
}

/**
 * The same parts, with `budget` stated on every redeemer that states none.
 * A builder without an evaluator takes the units as stated, so any parts, the
 * library's own included, can be built without running their scripts.
 */
function withBudgets(parts: PartEntry, budget: Budget = ROOMY): TxPart[] {
  const exUnits = { mem: String(budget.mem), steps: String(budget.steps) };
  return flatten(parts).map((part): TxPart => {
    if (!("witness" in part) || part.witness.type !== "plutus") return part;
    if (part.witness.redeemer.exUnits !== undefined) return part;
    return {
      ...part,
      witness: { ...part.witness, redeemer: { ...part.witness.redeemer, exUnits } },
    } as TxPart;
  });
}

/** Everything an error says, its cause included. */
function errorText(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) {
    const cause = (error as { cause?: unknown }).cause;
    return `${error.message} ${cause === undefined ? "" : errorText(cause)}`;
  }
  return JSON.stringify(error ?? "");
}

/**
 * A charge, spelled out further than `pullParts` does: every piece a
 * dishonest merchant might change.
 */
type Charge = {
  state: AccountState;
  /** The permission charged, by its position in the list. */
  index: number;
  validFrom: number;
  validUntil: number;
  /** The key that signs. */
  signer: string;
  /** What the wallet's continuation holds. */
  remaining: Value;
  /** The permission list its datum holds. */
  permissions: Data[];
  /** The output that pays the charge. */
  payment: { address: string; value: Value; datum?: Data };
};

/** The charge `pullParts` assembles: the one the scripts accept. */
function honestCharge(
  state: AccountState,
  permission: PermissionState,
  window: Pick<PullWindow, "period" | "validFrom" | "validUntil">,
): Charge {
  const unit = unitOf(permission.asset);
  return {
    state,
    index: permission.index,
    validFrom: window.validFrom,
    validUntil: window.validUntil,
    signer: permission.puller,
    remaining: subtractValue(state.value, { [unit]: permission.amount }),
    permissions: state.permissionsJson.map((entry, i) =>
      plutusJsonToData(i === permission.index ? withLastPeriod(entry, window.period) : entry),
    ),
    payment: {
      address: permission.payee,
      value: { [unit]: permission.amount },
      datum: outputReferenceToData(state.walletUtxo.input),
    },
  };
}

/** The parts of a charge, whatever it says. */
function chargeParts(charge: Charge): PartEntry[] {
  const { state, payment } = charge;
  return [
    walletSpendParts(state, {
      redeemer: pullRedeemer(charge.index),
      signer: charge.signer,
      continuation: walletOutput(
        state,
        charge.remaining,
        walletDatumOf(state, charge.permissions),
      ),
      validFrom: charge.validFrom,
      validUntil: charge.validUntil,
    }),
    output({
      label: "payment",
      address: payment.address,
      value: payment.value,
      ...(payment.datum === undefined
        ? {}
        : { datum: { type: "inline" as const, data: payment.datum } }),
    }),
  ];
}

(canRunOnDevnet ? describe : describe.skip)("attacks on a Yaci devnet", () => {
  const provider = devnetProvider();
  const rows: Row[] = [];

  let builder: TxBuilder;
  /** Builds without running the scripts: the node accepts or refuses what it makes. */
  let blind: TxBuilder;

  let ownerA: Actor;
  let ownerA2: Actor;
  let merchantB: Actor;
  let merchantC: Actor;
  let strangerD: Actor;
  let team: Actor;
  /** Where B's plan pays: another address than the one B signs with. */
  let treasuryB: string;
  /** Where the attacker keeps the reference scripts of attack 8. */
  let holder: string;
  let token: Tusdm;

  let A: AccountInstance;
  let A2: AccountInstance;
  /** The start of period 0 of every plan. */
  let planStart: number;
  /** The scripts of both accounts, by hash, as the report names them. */
  const scriptNames = new Map<string, string>();
  /** The same scripts as reference scripts on chain, by hash (attack 8). */
  const references = new Map<string, BuiltOutput>();

  const payerOf = (address: string): Promise<Payer> => builder.readPayer(address);
  /** What each merchant sold: the plans of the subscriptions below. */
  const sold = {
    B: (): PullTerms => ({
      payee: treasuryB,
      asset: token,
      amount: B_AMOUNT,
      periodMs: PERIOD_MS,
    }),
    C: (): PullTerms => ({
      payee: merchantC.address,
      asset: token,
      amount: C_AMOUNT,
      periodMs: PERIOD_MS,
    }),
    D: (): PullTerms => ({
      payee: strangerD.address,
      asset: token,
      amount: 5n * ONE_TUSDM,
      periodMs: PERIOD_MS,
    }),
  };
  const read = (instance: AccountInstance): Promise<AccountState> =>
    fetchAccountState(provider, instance, builder);
  const tusdmOf = (state: AccountState): bigint => state.tokens[token.unit] ?? 0n;
  const inTusdm = (quantity: bigint): string => String(quantity / ONE_TUSDM);

  async function tusdmAt(address: string): Promise<bigint> {
    const utxos = await provider.fetchAddressUTxOs(address);
    return utxos
      .flatMap((utxo) => utxo.output.amount)
      .filter((asset) => asset.unit === token.unit)
      .reduce((sum, asset) => sum + BigInt(asset.quantity), 0n);
  }

  /** Sign, submit, and wait until every address in `seenAt` lists the outputs. */
  async function land(tx: UnsignedTx, signers: MeshWallet[], seenAt: string[]): Promise<void> {
    const txHash = await signAndSubmit(tx, signers);
    await waitForTx(provider, txHash, undefined, 120_000);
    for (const address of seenAt) await waitForTx(provider, txHash, address, 120_000);
  }

  /** What the node said when it refused a transaction. */
  function refusalOf(error: unknown): Refusal {
    const text = errorText(error);
    if (text.includes("ValidationTagMismatch")) {
      const hashes = [...text.matchAll(/The script hash is:ScriptHash \\*"([0-9a-f]{56})/g)].map(
        (match) => match[1]!,
      );
      const scripts = [...new Set(hashes)].map((hash) => scriptNames.get(hash) ?? hash);
      return { by: "scripts", scripts: scripts.sort() };
    }
    // `ConwayUtxowFailure (UtxoFailure (OutsideValidityIntervalUTxO (…`: the
    // rule is the first name that is not a wrapper of another failure.
    const rule = /"error\\*":\[\\*"(?:\w+Failure \()*(\w+)/.exec(text)?.[1];
    return { by: "ledger", rule: rule ?? text.slice(0, 200) };
  }

  const said = (refusal: Refusal): string =>
    refusal.by === "scripts" ? refusal.scripts.join(" + ") : `ledger: ${refusal.rule}`;

  /**
   * An attack: `parts`, paid and signed by `by`, which the node must refuse
   * for the reason given, leaving every wallet of `against` as it was.
   */
  async function refused(attempt: {
    id: string;
    attack: string;
    parts: PartEntry;
    by: Actor;
    /** The accounts it goes for, as read before it. */
    against: AccountState[];
    expected: Refusal;
  }): Promise<void> {
    const { expected } = attempt;
    const payer = await payerOf(attempt.by.address);

    // The builder's own evaluator, as a dApp would meet the refusal: it names
    // the first script that fails. Only the node can apply the ledger's rules.
    const evaluated = await buildUnsigned(builder, flatten(attempt.parts), payer).then(
      () => "accepts",
      (error: { code?: string; message?: string }) => {
        if (error.code !== "EVALUATION_FAILED") throw error;
        const hash = /script: ([0-9a-f]{56})/.exec(error.message ?? "")?.[1] ?? "";
        return scriptNames.get(hash) ?? hash;
      },
    );

    // The node, whatever that evaluator made of it. The transaction claims
    // that its scripts pass.
    const forced = await buildUnsigned(blind, withBudgets(attempt.parts), payer);
    const outcome = await signAndSubmit(forced, [attempt.by.wallet]).then(
      (txHash) => ({ accepted: txHash }),
      (error: unknown) => ({ error }),
    );
    if ("accepted" in outcome) {
      rows.push({
        id: attempt.id,
        attack: attempt.attack,
        expected: "refused",
        got: "accepted",
        node: `ACCEPTED ${outcome.accepted}`,
        offChain: evaluated,
        wallet: "?",
      });
      throw new Error(`attack ${attempt.id} was ACCEPTED by the node: ${outcome.accepted}`);
    }
    expect(outcome.error).toMatchObject({ code: "REJECTED" });
    const refusal = refusalOf(outcome.error);
    expect(refusal).toEqual(expected);
    // The evaluator agrees: it blames one of the scripts the node names, or
    // has nothing against a transaction that only the ledger refuses.
    if (expected.by === "scripts") expect(expected.scripts).toContain(evaluated);
    else expect(evaluated).toBe("accepts");

    // Nothing moved: each wallet UTxO is the one it was, value and datum.
    const balances: string[] = [];
    for (const before of attempt.against) {
      const after = await read(before.instance);
      expect(after.walletUtxo).toEqual(before.walletUtxo);
      balances.push(`${inTusdm(tusdmOf(before))} → ${inTusdm(tusdmOf(after))}`);
    }
    rows.push({
      id: attempt.id,
      attack: attempt.attack,
      expected: "refused",
      got: "refused",
      node: said(refusal),
      offChain: evaluated,
      wallet: balances.join(", "),
    });
  }

  /** A transaction of the battery that must go through. */
  async function accepted(
    id: string,
    attack: string,
    tx: UnsignedTx,
    by: Actor,
    before: AccountState,
    seenAt: string[],
  ): Promise<AccountState> {
    await land(tx, [by.wallet], [before.instance.wallet.address, ...seenAt]);
    const after = await read(before.instance);
    rows.push({
      id,
      attack,
      expected: "accepted",
      got: "accepted",
      node: "accepted",
      offChain: "accepts",
      wallet: `${inTusdm(tusdmOf(before))} → ${inTusdm(tusdmOf(after))}`,
    });
    return after;
  }

  /**
   * The range an honest charge of `permission` carries, once it can be
   * charged with at least `minLeftMs` of the period left: waits for the next
   * period when the current one was charged or is about to end.
   */
  async function openWindow(permission: Permission, minLeftMs = 6_000): Promise<PullWindow> {
    for (;;) {
      const window = pullWindow(permission, await chainTime(provider), builder, {
        ttlMs: PERIOD_MS,
        minWindowMs: minLeftMs,
      });
      if (window.chargeable) return window;
      if (window.chargeableFrom === null) {
        throw new Error(`the permission cannot be charged again: ${window.reason}`);
      }
      await waitUntil(provider, window.chargeableFrom);
    }
  }

  /**
   * The account at a time when the permission of `puller` can be charged,
   * with the range an honest charge would carry (see `openWindow`).
   */
  async function chargeable(
    instance: AccountInstance,
    puller: string,
    minLeftMs = 6_000,
  ): Promise<{ state: AccountState; permission: PermissionState; window: PullWindow }> {
    const window = await openWindow(permissionOf(await read(instance), puller), minLeftMs);
    const state = await read(instance);
    return { state, permission: permissionOf(state, puller), window };
  }

  /**
   * The transaction an attack departs from, built with the scripts run: it
   * must pass them, at the same time and on the same state as the attack.
   */
  async function passes(parts: PartEntry, by: Actor): Promise<UnsignedTx> {
    return buildUnsigned(builder, flatten(parts), await payerOf(by.address));
  }

  /**
   * B's honest charge of A's wallet, at a time when it can be made, with the
   * scripts run on it: every attack made from it starts from a charge they
   * accept on that very state.
   */
  async function honestChargeByB(minLeftMs?: number): Promise<{
    state: AccountState;
    permission: PermissionState;
    window: PullWindow;
    honest: Charge;
  }> {
    const { state, permission, window } = await chargeable(A, merchantB.key, minLeftMs);
    const honest = honestCharge(state, permission, window);
    await passes(chargeParts(honest), merchantB);
    return { state, permission, window, honest };
  }

  /**
   * B charges several wallets in one transaction. The four scripts of two
   * accounts do not fit in a transaction, so they are read from the reference
   * outputs B published. `payments` says which wallets get an output to the
   * payee tagged with their own UTxO.
   */
  function batchParts(
    charges: { state: AccountState; permission: PermissionState }[],
    window: PullWindow,
    payments: number[],
  ): PartEntry[] {
    const reference = (hash: string) => ({ reference: references.get(hash)! });
    return [
      guard.pubKey({ keyHash: merchantB.key }),
      validity({ from: window.validFrom, until: window.validUntil }),
      charges.map(({ state, permission }) => {
        const charge = honestCharge(state, permission, window);
        return [
          spend.plutus({
            utxo: state.walletUtxo,
            script: reference(state.instance.wallet.scriptHash),
            redeemer: { data: walletSpendRedeemer() },
          }),
          withdrawal.plutus({
            script: reference(state.instance.pullPermissions.scriptHash),
            redeemer: { data: pullRedeemer(permission.index) },
            amount: 0n,
          }),
          referenceInput({ utxo: state.settingsUtxo }),
          walletOutput(state, charge.remaining, walletDatumOf(state, charge.permissions)),
        ];
      }),
      payments.map((i) => {
        const { state, permission } = charges[i]!;
        const { payment } = honestCharge(state, permission, window);
        return output({
          address: payment.address,
          value: payment.value,
          datum: { type: "inline", data: payment.datum! },
        });
      }),
    ];
  }

  // ------------------------------------------------------------- the scene

  it("sets the scene: two funded accounts, and the attacker's reference scripts", async () => {
    builder = await devnetBuilder(provider);
    blind = new TxBuilder({ network: builder.network, provider, evaluator: null });

    // Throwaway actors, funded by one top-up of the devnet's faucet.
    const wallets = await freshWallets(provider, builder, [
      [500, 500], // user A
      [500, 500], // user A2
      [500, 500], // merchant B
      [500, 500], // merchant C
      [500, 500], // stranger D
      [500], // the team: the tUSDM policy
      [], // B's treasury
      [], // the holder of the reference scripts
    ]);
    const actors = await Promise.all(
      wallets.map(async (wallet): Promise<Actor> => {
        const address = await wallet.getChangeAddress();
        return { wallet, address, key: paymentKeyHash(address) };
      }),
    );
    [ownerA, ownerA2, merchantB, merchantC, strangerD, team] = actors as [
      Actor,
      Actor,
      Actor,
      Actor,
      Actor,
      Actor,
    ];
    treasuryB = actors[6]!.address;
    holder = actors[7]!.address;
    token = tusdm(team.key);

    // Both accounts and the tokens of both users, side by side.
    const create = async (owner: Actor): Promise<AccountInstance> => {
      const created = await buildCreateAccount(builder, {
        payer: await payerOf(owner.address),
        applyDelayMs: APPLY_DELAY_MS,
        minPeriodMs: PERIOD_MS,
        maxPermissions: MAX_PERMISSIONS,
      });
      await signAndSubmit(created.launch, [owner.wallet]);
      await land(created.mint, [owner.wallet], [created.instance.wallet.address, owner.address]);
      await waitForTx(provider, created.launch.txHash, created.instance.settings.address, 120_000);
      return created.instance;
    };
    const mintTokens = async (): Promise<void> => {
      const minted = await buildMintTusdm(builder, {
        payer: await payerOf(team.address),
        recipients: [ownerA, ownerA2].map((owner) => ({
          address: owner.address,
          quantity: 200n * ONE_TUSDM,
        })),
      });
      await land(minted, [team.wallet], [ownerA.address, ownerA2.address]);
    };
    [A, A2] = await Promise.all([create(ownerA), create(ownerA2), mintTokens()]);
    for (const [instance, suffix] of [
      [A, ""],
      [A2, " (A2)"],
    ] as const) {
      scriptNames.set(instance.wallet.scriptHash, `smart wallet${suffix}`);
      scriptNames.set(instance.pullPermissions.scriptHash, `pull_permissions${suffix}`);
      scriptNames.set(instance.ownerDeposit.scriptHash, `owner_deposit${suffix}`);
    }

    // 100 tUSDM in each wallet, with the ADA a full list of permissions needs.
    const deposit = async (owner: Actor, instance: AccountInstance): Promise<void> => {
      const state = await read(instance);
      const tokens = { [token.unit]: 100n * ONE_TUSDM };
      const ada = await lovelaceToDeposit(builder, state, tokens);
      const tx = await buildDeposit(builder, {
        state,
        payer: await payerOf(owner.address),
        deposit: { lovelace: ada + SPARE_LOVELACE, ...tokens },
      });
      await land(tx, [owner.wallet], [instance.wallet.address, owner.address]);
    };
    // Meanwhile B, who will try to charge both wallets in one transaction,
    // publishes their scripts as reference scripts: two transactions, the
    // second built on top of the first.
    const publish = async (): Promise<void> => {
      const held = (script: PlutusScript, label: string) =>
        output({ label, address: holder, value: {}, scriptRef: script });
      const payer = await payerOf(merchantB.address);
      const first = await buildUnsigned(
        builder,
        [held(A.wallet.script, "wallet"), held(A.pullPermissions.script, "pull_permissions")],
        payer,
      );
      const second = await buildUnsigned(
        builder,
        [held(A2.wallet.script, "wallet"), held(A2.pullPermissions.script, "pull_permissions")],
        payer,
        { after: first.built },
      );
      await signAndSubmit(first, [merchantB.wallet]);
      await land(second, [merchantB.wallet], [holder, merchantB.address]);
      await waitForTx(provider, first.txHash, holder, 120_000);
      for (const [instance, tx] of [
        [A, first],
        [A2, second],
      ] as const) {
        references.set(instance.wallet.scriptHash, outputOf(tx.built, "wallet"));
        references.set(
          instance.pullPermissions.scriptHash,
          outputOf(tx.built, "pull_permissions"),
        );
      }
    };
    await Promise.all([deposit(ownerA, A), deposit(ownerA2, A2), publish()]);

    const state = await read(A);
    expect(tusdmOf(state)).toBe(100n * ONE_TUSDM);
    expect(state.members).toEqual([ownerA.key]);
    expect(tusdmOf(await read(A2))).toBe(100n * ONE_TUSDM);
  }, 300_000);

  // ------------------------------------- before anyone is subscribed: 12, 13

  it("12 · refuses a deposit that the owner did not sign", async () => {
    const state = await read(A);
    // The library's own deposit parts, which invoke `owner_deposit`, paid and
    // signed by a stranger.
    const depositOf = (lovelace: bigint): PartEntry[] =>
      walletDepositParts({
        script: A.wallet.script,
        walletUtxo: state.walletUtxo,
        datum: walletDatumOf(state, state.permissionsJson.map(plutusJsonToData)),
        deposit: lovelace === 0n ? [] : [{ unit: "lovelace", quantity: String(lovelace) }],
        depositorScripts: [A.ownerDeposit.script],
      });
    const expected: Refusal = { by: "scripts", scripts: ["owner_deposit"] };
    // With the owner as a required signer, the scripts accept the same parts.
    const signed = await passes(
      [guard.pubKey({ keyHash: ownerA.key }), depositOf(2_000_000n)],
      strangerD,
    );
    expect(signed.requiredSigners).toContain(ownerA.key);
    await refused({
      id: "12a",
      attack: "D, a stranger, deposits 2 ADA into A's wallet",
      parts: depositOf(2_000_000n),
      by: strangerD,
      against: [state],
      expected,
    });
    // The deposit that adds nothing and only replaces the wallet UTxO: the
    // one a stranger could repeat to get in the way of everybody else.
    await refused({
      id: "12b",
      attack: "D makes an empty deposit, only to replace the wallet UTxO",
      parts: depositOf(0n),
      by: strangerD,
      against: [state],
      expected,
    });
  }, 120_000);

  it("13 · refuses a deregistration of pull_permissions outside the wallet (D4)", async () => {
    const state = await read(A);
    // The owner is the only member and nothing is pending: the state in which
    // the rule on `members` alone would let anyone deregister the script.
    expect(state.members).toEqual([ownerA.key]);
    expect(state.pendingMembers).toBeNull();

    const settings = referenceInput({ utxo: state.settingsUtxo });
    await refused({
      id: "13",
      attack: "D deregisters pull_permissions in a transaction that leaves the wallet alone",
      parts: [deregisterWithdrawalScript(A.pullPermissions.script), settings],
      by: strangerD,
      against: [state],
      expected: { by: "scripts", scripts: ["pull_permissions"] },
    });

    // The same certificate passes the scripts when the owner takes the script
    // out of the wallet in that transaction. Evaluated here, and not
    // submitted: the scenario needs the script where it is.
    const removal = await buildUnsigned(
      builder,
      [
        walletUpdatePermissionsParts({
          script: A.wallet.script,
          walletUtxo: state.walletUtxo,
          newDatum: {
            spenders: [],
            depositors: [{ scriptHash: state.depositor.scriptHash, data: state.depositor.data }],
          },
          admin: { kind: "key", hash: ownerA.key },
          deregisterScripts: [A.pullPermissions.script],
        }),
        settings,
      ],
      await payerOf(ownerA.address),
    );
    expect(removal.requiredSigners).toEqual([ownerA.key]);
  }, 120_000);

  // ---------------------------------------------------------- subscriptions

  it("subscribes A to merchants B and C, and A2 to B", async () => {
    // Period 0 of every plan starts when the merchants have become members:
    // after A's two permissions have landed, one after the other, and the
    // proposal's window has run out.
    const { now } = await read(A);
    planStart = slotStart(builder, now + 2 * LAND_MS + PROPOSE_TTL_MS + 8_000);
    const planB: NewPermission = {
      puller: merchantB.key,
      payee: treasuryB,
      asset: token,
      amount: B_AMOUNT,
      periodMs: PERIOD_MS,
      start: planStart,
    };
    const planC: NewPermission = {
      puller: merchantC.key,
      payee: merchantC.address,
      asset: token,
      amount: C_AMOUNT,
      periodMs: PERIOD_MS,
      start: planStart,
      end: planStart + C_PERIODS * PERIOD_MS,
    };

    // The permissions go first, then the proposal (`docs/design.md`, section
    // 4): `buildProposeMembers` names no one but the owner, a member, or the
    // puller of a permission the wallet holds.
    const subscribe = async (
      owner: Actor,
      instance: AccountInstance,
      plans: NewPermission[],
    ): Promise<void> => {
      for (const permission of plans) {
        const added = await buildAddPermission(builder, {
          state: await read(instance),
          payer: await payerOf(owner.address),
          permission,
        });
        await land(added, [owner.wallet], [instance.wallet.address, owner.address]);
      }
      const state = await read(instance);
      const proposed = await buildProposeMembers(builder, {
        state,
        payer: await payerOf(owner.address),
        members: [...state.members, ...plans.map((plan) => plan.puller)],
        ttlMs: PROPOSE_TTL_MS,
      });
      await land(proposed, [owner.wallet], [instance.settings.address, owner.address]);
      await waitUntil(provider, proposed.applyAfter);
      const applied = await buildApplyMembers(builder, {
        state: await read(instance),
        payer: await payerOf(owner.address),
      });
      await land(applied, [owner.wallet], [instance.settings.address, owner.address]);
    };
    await Promise.all([subscribe(ownerA, A, [planB, planC]), subscribe(ownerA2, A2, [planB])]);

    const state = await read(A);
    expect(state.members).toEqual([ownerA.key, merchantB.key, merchantC.key]);
    expect(state.permissions.map((p) => [p.puller, p.pullerIsMember, p.lastPeriod])).toEqual([
      [merchantB.key, true, NEVER_CHARGED],
      [merchantC.key, true, NEVER_CHARGED],
    ]);
    expect(tusdmOf(state)).toBe(100n * ONE_TUSDM);
    const other = await read(A2);
    expect(other.members).toEqual([ownerA2.key, merchantB.key]);
    expect(other.permissions.map((p) => p.puller)).toEqual([merchantB.key]);
  }, 300_000);

  // ------------------- periods 0 and 1: B could charge, and tries to cheat

  it("forges a charge that, left untouched, is the library's own", async () => {
    const { state, permission, window, honest } = await honestChargeByB();
    expect(flatten(chargeParts(honest))).toEqual(
      flatten(pullParts(state, { index: permission.index, ...window })),
    );
    // A permission written from its fields is the data the wallet holds, so
    // attack 7 changes one field and nothing else.
    expect(toCbor(permissionToData(permission))).toBe(
      toCbor(plutusJsonToData(state.permissionsJson[permission.index]!)),
    );
  }, 120_000);

  it("2 · refuses a charge of more than the amount", async () => {
    const { state, honest } = await honestChargeByB();
    const more = { [token.unit]: 25n * ONE_TUSDM };
    await refused({
      id: "2",
      attack: "B charges 25 tUSDM with a permission of 20",
      parts: chargeParts({
        ...honest,
        remaining: subtractValue(state.value, more),
        payment: { ...honest.payment, value: more },
      }),
      by: merchantB,
      against: [state],
      expected: { by: "scripts", scripts: ["pull_permissions"] },
    });
  }, 120_000);

  it("3 · refuses a charge paid to another address", async () => {
    const { state, permission, honest } = await honestChargeByB();
    expect(merchantB.address).not.toBe(permission.payee);
    await refused({
      id: "3",
      attack: "B sends the charge to its own address instead of the payee",
      parts: chargeParts({
        ...honest,
        payment: { ...honest.payment, address: merchantB.address },
      }),
      by: merchantB,
      against: [state],
      expected: { by: "scripts", scripts: ["pull_permissions"] },
    });
  }, 120_000);

  it("4 · refuses a payment without the wallet's tag, or with another wallet's", async () => {
    const { state, honest } = await honestChargeByB();
    const { address, value } = honest.payment;
    await refused({
      id: "4a",
      attack: "B pays the payee in an output without the tag datum",
      parts: chargeParts({ ...honest, payment: { address, value } }),
      by: merchantB,
      against: [state],
      expected: { by: "scripts", scripts: ["pull_permissions"] },
    });
    const other = await read(A2);
    await refused({
      id: "4b",
      attack: "B tags the payment with the UTxO of another wallet (A2's)",
      parts: chargeParts({
        ...honest,
        payment: { address, value, datum: outputReferenceToData(other.walletUtxo.input) },
      }),
      by: merchantB,
      against: [state],
      expected: { by: "scripts", scripts: ["pull_permissions"] },
    });
  }, 120_000);

  it("5 · refuses a charge whose fee comes out of the wallet's ADA", async () => {
    const { state, honest } = await honestChargeByB();
    // The continuation loses 1 ADA, more than the fee: it ends up in B's change.
    const remaining = subtractValue(honest.remaining, { lovelace: 1_000_000n });
    // The wallet stays above its minimum, so only a script can object.
    const { params } = await builder.chain();
    const continuation = walletOutput(state, remaining, walletDatumOf(state, honest.permissions));
    expect(remaining.lovelace).toBeGreaterThanOrEqual(minCoin(continuation, params));
    await refused({
      id: "5",
      attack: "B takes 1 ADA from the wallet to pay the fee",
      parts: chargeParts({ ...honest, remaining }),
      by: merchantB,
      against: [state],
      expected: { by: "scripts", scripts: ["pull_permissions"] },
    });
  }, 120_000);

  it("7 · refuses a charge that rewrites the permission", async () => {
    const { state, permission, window, honest } = await honestChargeByB();
    const rewritten = (change: Partial<Permission>): Data[] =>
      honest.permissions.map((entry, i) =>
        i === permission.index
          ? permissionToData({ ...permission, lastPeriod: window.period, ...change })
          : entry,
      );
    // Unchanged, it is the honest list.
    expect(rewritten({}).map(toCbor)).toEqual(honest.permissions.map(toCbor));
    await refused({
      id: "7a",
      attack: "B raises its own amount to 500 tUSDM while charging 20",
      parts: chargeParts({ ...honest, permissions: rewritten({ amount: 500n * ONE_TUSDM }) }),
      by: merchantB,
      against: [state],
      expected: { by: "scripts", scripts: ["pull_permissions"] },
    });
    await refused({
      id: "7b",
      attack: "B changes its payee to its own address while charging",
      parts: chargeParts({ ...honest, permissions: rewritten({ payee: merchantB.address }) }),
      by: merchantB,
      against: [state],
      expected: { by: "scripts", scripts: ["pull_permissions"] },
    });
  }, 120_000);

  it("9 · refuses a member charging the permission of another", async () => {
    const { state, honest } = await honestChargeByB();
    expect(state.members).toContain(merchantC.key);
    await refused({
      id: "9",
      attack: "C, a member, charges B's permission with its own signature",
      parts: chargeParts({ ...honest, signer: merchantC.key }),
      by: merchantC,
      against: [state],
      expected: { by: "scripts", scripts: ["pull_permissions"] },
    });
  }, 120_000);

  it("10 · refuses the owner's redeemers without the owner's signature", async () => {
    const state = await read(A);
    const current = state.permissionsJson.map(plutusJsonToData);
    const expected: Refusal = { by: "scripts", scripts: ["pull_permissions"] };
    const ownerPayer = await payerOf(ownerA.address);

    // AddPermission: a new permission for an accomplice's key, paid to B.
    const now = slotStart(builder, state.now);
    const extra = permissionToData({
      puller: strangerD.key,
      payee: merchantB.address,
      asset: token,
      amount: 50n * ONE_TUSDM,
      periodMs: PERIOD_MS,
      start: now,
      end: null,
      lastPeriod: NEVER_CHARGED,
    });
    const add = (signer: string): PartEntry[] =>
      walletSpendParts(state, {
        redeemer: addPermissionRedeemer(),
        signer,
        continuation: walletOutput(state, state.value, walletDatumOf(state, [...current, extra])),
        validUntil: now + 60_000,
      });
    // Signed by the owner, the scripts accept it: the signature is all it lacks.
    await buildUnsigned(builder, add(ownerA.key), ownerPayer);
    await refused({
      id: "10a",
      attack: "B, a member, adds a permission (AddPermission) without A's signature",
      parts: add(merchantB.key),
      by: merchantB,
      against: [state],
      expected,
    });

    // Revoke: B removes the permission of the other merchant.
    const rival = permissionOf(state, merchantC.key);
    const revoke = (signer: string): PartEntry[] =>
      walletSpendParts(state, {
        redeemer: revokeRedeemer(rival.index),
        signer,
        continuation: walletOutput(
          state,
          state.value,
          walletDatumOf(
            state,
            current.filter((_, i) => i !== rival.index),
          ),
        ),
      });
    await buildUnsigned(builder, revoke(ownerA.key), ownerPayer);
    await refused({
      id: "10b",
      attack: "B removes C's permission (Revoke) without A's signature",
      parts: revoke(merchantB.key),
      by: merchantB,
      against: [state],
      expected,
    });

    // OwnerSpend: B pays itself everything the wallet holds, with the parts
    // the library builds for the owner's own payments.
    const all = { [token.unit]: tusdmOf(state) };
    await buildOwnerPay(builder, {
      state,
      payer: ownerPayer,
      recipient: merchantB.address,
      amount: all,
    });
    await refused({
      id: "10c",
      attack: "B pays itself all the tUSDM (OwnerSpend) without A's signature",
      parts: libraryWalletSpendParts({
        script: A.wallet.script,
        walletUtxo: state.walletUtxo,
        settingsUtxo: state.settingsUtxo,
        datum: walletDatumOf(state, current),
        payoutAddress: merchantB.address,
        payoutAmount: assetsOf(all),
        changeAmount: assetsOf(subtractValue(state.value, all)),
        signers: [merchantB.key],
        spenderScripts: [A.pullPermissions.script],
      }),
      by: merchantB,
      against: [state],
      expected,
    });
  }, 120_000);

  it("11 · refuses a charge by someone who is not a member", async () => {
    const { state, honest } = await honestChargeByB();
    expect(state.members).not.toContain(strangerD.key);
    expect(state.permissions.some((p) => p.puller === strangerD.key)).toBe(false);
    // D has no permission of its own to charge, so it charges B's. The
    // wallet's M-of-N floor does not know D's key, and `pull_permissions`
    // does not take it for the puller: both scripts refuse.
    await refused({
      id: "11a",
      attack: "D, not a member and without a permission, charges B's permission",
      parts: chargeParts({ ...honest, signer: strangerD.key }),
      by: strangerD,
      against: [state],
      expected: { by: "scripts", scripts: ["pull_permissions", "smart wallet"] },
    });
  }, 120_000);

  // ------------------------- period 2 or later: B missed two whole periods

  /** The charge that goes through after the attempts of attack 6. */
  let firstCharge: { period: number };

  it("6 · refuses the charge of a period that has passed", async () => {
    // B has charged nothing while periods 0 and 1 went by: it could have.
    const plan = permissionOf(await read(A), merchantB.key);
    await waitUntil(provider, periodStart(plan, 2));
    // Enough of the period is left for B and C to charge in it afterwards.
    const { state, permission, window } = await honestChargeByB(14_000);
    const current = window.period;
    const missed = current - 1;
    expect(permission.lastPeriod).toBe(NEVER_CHARGED);
    expect(current).toBeGreaterThanOrEqual(2);

    // (a) The charge of the missed period, as it would have been in its time.
    //     The scripts have nothing against it; the ledger does: the range does
    //     not hold the current slot.
    await refused({
      id: "6a",
      attack: "B charges a missed period with a range that lies all in the past",
      parts: pullParts(state, {
        index: permission.index,
        period: missed,
        validFrom: periodStart(permission, missed),
        validUntil: periodStart(permission, missed) + 10_000,
      }),
      by: merchantB,
      against: [state],
      expected: { by: "ledger", rule: "OutsideValidityIntervalUTxO" },
    });

    // (b) The same charge, with its range stretched up to now so that the
    //     ledger takes it: it no longer lies in one period.
    await refused({
      id: "6b",
      attack: "B charges a missed period with a range from that period up to now",
      parts: pullParts(state, {
        index: permission.index,
        period: missed,
        validFrom: periodStart(permission, missed),
        validUntil: window.validUntil,
      }),
      by: merchantB,
      against: [state],
      expected: { by: "scripts", scripts: ["pull_permissions"] },
    });

    // (c) An honest range, and the missed period written to the datum, which
    //     would leave the current period to be charged again.
    await refused({
      id: "6c",
      attack: "B charges now and records the missed period instead of this one",
      parts: pullParts(state, { index: permission.index, ...window, period: missed }),
      by: merchantB,
      against: [state],
      expected: { by: "scripts", scripts: ["pull_permissions"] },
    });
    firstCharge = { period: current };
  }, 300_000);

  it("16 · lets B and C charge in the same period, one after the other", async () => {
    // B first. It missed two periods and gets one amount, for this one.
    let state = await read(A);
    const pullB = await buildPull(builder, {
      state,
      payer: await payerOf(merchantB.address),
      expected: sold.B(),
    });
    expect(pullB.period).toBe(firstCharge.period);
    expect(pullB.requiredSigners).toEqual([merchantB.key]);
    const afterB = await accepted(
      "16a",
      "B charges the current period (the first charge it makes)",
      pullB,
      merchantB,
      state,
      [treasuryB],
    );
    expect(tusdmOf(afterB)).toBe(80n * ONE_TUSDM);
    expect(permissionOf(afterB, merchantB.key).lastPeriod).toBe(pullB.period);
    expect(afterB.lovelace).toBe(state.lovelace);
    expect(await tusdmAt(treasuryB)).toBe(B_AMOUNT);

    // Then C, whose plan has an `end` that is still ahead (attack 15).
    state = afterB;
    const planC = permissionOf(state, merchantC.key);
    expect(state.now).toBeLessThan(planC.end!);
    const pullC = await buildPull(builder, {
      state,
      payer: await payerOf(merchantC.address),
      expected: sold.C(),
    });
    expect(pullC.period).toBe(pullB.period);
    const afterC = await accepted(
      "16b",
      "C charges the same period, right after B",
      pullC,
      merchantC,
      state,
      [merchantC.address],
    );
    rows.push({
      ...rows.at(-1)!,
      id: "15a",
      attack: "C charges before the `end` of its plan (the transaction of 16b)",
    });
    // Exactly the two amounts, and not a lovelace of the wallet's ADA.
    expect(tusdmOf(afterC)).toBe(100n * ONE_TUSDM - B_AMOUNT - C_AMOUNT);
    expect(afterC.lovelace).toBe(state.lovelace);
    expect(await tusdmAt(merchantC.address)).toBe(C_AMOUNT);
    expect(afterC.permissions.map((p) => p.lastPeriod)).toEqual([pullB.period, pullB.period]);
  }, 300_000);

  it("1 · refuses a second charge in the same period", async () => {
    const state = await read(A);
    const permission = permissionOf(state, merchantB.key);
    const period = permission.lastPeriod;
    // The period B charged is still running.
    expect(periodAt(permission, state.now)).toBe(period);
    expect(state.now + 3_000).toBeLessThan(periodEnd(permission, period));
    await expect(
      buildPull(builder, { state, payer: await payerOf(merchantB.address), expected: sold.B() }),
    ).rejects.toMatchObject({ code: "PERIOD_ALREADY_CHARGED" });

    await refused({
      id: "1",
      attack: "B charges twice in the same period",
      parts: pullParts(state, {
        index: permission.index,
        period,
        validFrom: slotStart(builder, state.now),
        validUntil: periodEnd(permission, period),
      }),
      by: merchantB,
      against: [state],
      expected: { by: "scripts", scripts: ["pull_permissions"] },
    });
  }, 120_000);

  // ----------------------------------- the next period: two wallets at once

  it("8 · refuses two wallets charged against a single payment", async () => {
    const a = await chargeable(A, merchantB.key, 10_000);
    const stateA2 = await read(A2);
    const a2 = { state: stateA2, permission: permissionOf(stateA2, merchantB.key) };
    // The same plan in both wallets, chargeable for the same period.
    expect(pullWindow(a2.permission, stateA2.now, builder)).toMatchObject({
      chargeable: true,
      period: a.window.period,
    });
    expect([a2.permission.payee, a2.permission.amount]).toEqual([
      a.permission.payee,
      a.permission.amount,
    ]);
    const charges = [a, a2];
    const treasuryBefore = await tusdmAt(treasuryB);

    // Both wallets lose 20 tUSDM and the payee gets 20, tagged with A's UTxO.
    // The other 20 would go to B's change. A's script finds its payment; A2's
    // finds none tagged with its own UTxO.
    await refused({
      id: "8",
      attack: "B charges A and A2 in one transaction with one output to the payee",
      parts: batchParts(charges, a.window, [0]),
      by: merchantB,
      against: [a.state, a2.state],
      expected: { by: "scripts", scripts: ["pull_permissions (A2)"] },
    });

    // With one tagged payment for each wallet, the same batch goes through:
    // what was missing above is the second payment, and nothing else.
    const batch = await buildUnsigned(
      builder,
      batchParts(charges, a.window, [0, 1]),
      await payerOf(merchantB.address),
    );
    const after = await accepted(
      "8+",
      "the same batch, with a tagged payment for each wallet",
      batch,
      merchantB,
      a.state,
      [A2.wallet.address, treasuryB],
    );
    expect(tusdmOf(after)).toBe(tusdmOf(a.state) - B_AMOUNT);
    expect(tusdmOf(await read(A2))).toBe(tusdmOf(a2.state) - B_AMOUNT);
    expect((await tusdmAt(treasuryB)) - treasuryBefore).toBe(2n * B_AMOUNT);
  }, 300_000);

  it("13b · refuses removing pull_permissions while a merchant is still a member (L1)", async () => {
    const state = await read(A);
    expect(state.members).toContain(merchantB.key);
    await refused({
      id: "13b",
      attack: "A removes pull_permissions (with deregistration) while B is still a member",
      parts: [
        walletUpdatePermissionsParts({
          script: A.wallet.script,
          walletUtxo: state.walletUtxo,
          newDatum: {
            spenders: [],
            depositors: [{ scriptHash: state.depositor.scriptHash, data: state.depositor.data }],
          },
          admin: { kind: "key", hash: ownerA.key },
          deregisterScripts: [A.pullPermissions.script],
        }),
        referenceInput({ utxo: state.settingsUtxo }),
      ],
      by: ownerA,
      against: [state],
      expected: { by: "scripts", scripts: ["pull_permissions"] },
    });
  }, 120_000);

  it("13c · refuses removing pull_permissions without its deregistration certificate (L1)", async () => {
    const state = await read(A);
    await refused({
      id: "13c",
      attack: "A removes pull_permissions without deregistering it",
      parts: [
        walletUpdatePermissionsParts({
          script: A.wallet.script,
          walletUtxo: state.walletUtxo,
          newDatum: {
            spenders: [],
            depositors: [{ scriptHash: state.depositor.scriptHash, data: state.depositor.data }],
          },
          admin: { kind: "key", hash: ownerA.key },
        }),
        referenceInput({ utxo: state.settingsUtxo }),
      ],
      by: ownerA,
      against: [state],
      // The Smart Wallet, by the name the scene gives its hash: without the
      // certificate `pull_permissions` does not run at all.
      expected: { by: "scripts", scripts: ["smart wallet"] },
    });
  }, 120_000);

  // --------------------------------------------- revocation, and the `end`

  /** The account as it was when B still had its permission. */
  let beforeRevoke: AccountState;

  it("14 · refuses B's charge once A has revoked it", async () => {
    beforeRevoke = await read(A);
    const revoke = await buildRevoke(builder, {
      state: beforeRevoke,
      payer: await payerOf(ownerA.address),
      puller: merchantB.key,
    });
    await land(revoke, [ownerA.wallet], [A.wallet.address, ownerA.address]);
    let state = await read(A);
    expect(state.permissions.map((p) => p.puller)).toEqual([merchantC.key]);
    expect(tusdmOf(state)).toBe(tusdmOf(beforeRevoke));
    // B is still a member: nobody proposed to take it out.
    expect(state.members).toContain(merchantB.key);

    // The next period B could have charged, had it kept its permission.
    const revoked = permissionOf(beforeRevoke, merchantB.key);
    const window = await openWindow(revoked);
    expect(window.period).toBeGreaterThan(revoked.lastPeriod);
    state = await read(A);
    await expect(
      buildPull(builder, { state, payer: await payerOf(merchantB.address), expected: sold.B() }),
    ).rejects.toMatchObject({ code: "NO_PERMISSION" });
    const charge = { index: revoked.index, ...window };

    // (a) B insists, as if it still had the permission: it spends the wallet
    //     UTxO as it is now and writes its old permission back, charged.
    const stale: AccountState = {
      ...state,
      permissions: beforeRevoke.permissions,
      permissionsJson: beforeRevoke.permissionsJson,
    };
    await refused({
      id: "14a",
      attack: "B charges the next period after A revoked its permission",
      parts: pullParts(stale, charge),
      by: merchantB,
      against: [state],
      expected: { by: "scripts", scripts: ["pull_permissions"] },
    });

    // (b) The charge B could have prepared before the revocation, on the
    //     wallet UTxO of that time. The revocation spent that UTxO.
    await refused({
      id: "14b",
      attack: "B submits the charge it built on the wallet UTxO from before the revocation",
      parts: pullParts(beforeRevoke, charge),
      by: merchantB,
      against: [state],
      expected: { by: "ledger", rule: "BadInputsUTxO" },
    });
  }, 300_000);

  it("11 · refuses a charge by a puller with a permission who is not a member", async () => {
    // A adds a permission for D and does not propose D as a member.
    let state = await read(A);
    const added = await buildAddPermission(builder, {
      state,
      payer: await payerOf(ownerA.address),
      permission: {
        puller: strangerD.key,
        payee: strangerD.address,
        asset: token,
        amount: 5n * ONE_TUSDM,
        periodMs: PERIOD_MS,
        start: planStart,
      },
    });
    await land(added, [ownerA.wallet], [A.wallet.address, ownerA.address]);

    const { state: s, permission, window } = await chargeable(A, strangerD.key);
    state = s;
    expect(permission.pullerIsMember).toBe(false);
    await expect(
      buildPull(builder, { state, payer: await payerOf(strangerD.address), expected: sold.D() }),
    ).rejects.toMatchObject({ code: "NOT_A_MEMBER" });
    // The charge is the honest one, and `pull_permissions` accepts it. The
    // wallet's floor alone refuses the signature.
    await refused({
      id: "11b",
      attack: "D, with a permission and not yet a member, charges it",
      parts: pullParts(state, { index: permission.index, ...window }),
      by: strangerD,
      against: [state],
      expected: { by: "scripts", scripts: ["smart wallet"] },
    });
  }, 300_000);

  it("15 · refuses C's charge after the end of its plan", async () => {
    const plan = permissionOf(await read(A), merchantC.key);
    expect(plan.end).toBe(planStart + C_PERIODS * PERIOD_MS);
    await waitUntil(provider, plan.end!);
    // But for the `end`, the current period could be charged: it comes after
    // the last one C charged, and this is the range its charge would carry.
    const window = await openWindow({ ...plan, end: null });
    expect(window.period).toBeGreaterThan(plan.lastPeriod);
    expect(window.validFrom).toBeGreaterThanOrEqual(plan.end!);

    const state = await read(A);
    const permission = permissionOf(state, merchantC.key);
    await expect(
      buildPull(builder, { state, payer: await payerOf(merchantC.address), expected: sold.C() }),
    ).rejects.toMatchObject({ code: "PERMISSION_ENDED" });
    await refused({
      id: "15b",
      attack: "C charges after the `end` of its plan",
      parts: pullParts(state, { index: permission.index, ...window }),
      by: merchantC,
      against: [state],
      expected: { by: "scripts", scripts: ["pull_permissions"] },
    });
  }, 300_000);

  // ---------------------------------------------------------------- report

  it("reports the battery", async () => {
    const order = (id: string): number => Number.parseInt(id, 10);
    console.table(
      [...rows]
        .sort((a, b) => order(a.id) - order(b.id) || a.id.localeCompare(b.id))
        .map((row) => ({
          "#": row.id,
          attack: row.attack,
          expected: row.expected,
          got: row.got,
          "refused by (node)": row.node,
          "off-chain evaluator": row.offChain,
          "wallet tUSDM": row.wallet,
        })),
    );
    expect(rows.every((row) => row.got === row.expected)).toBe(true);
    // What is left where: A paid B twice and C once, A2 paid B once.
    expect(tusdmOf(await read(A))).toBe(100n * ONE_TUSDM - 2n * B_AMOUNT - C_AMOUNT);
    expect(tusdmOf(await read(A2))).toBe(100n * ONE_TUSDM - B_AMOUNT);
    expect(await tusdmAt(treasuryB)).toBe(3n * B_AMOUNT);
    expect(await tusdmAt(merchantC.address)).toBe(C_AMOUNT);
    expect(await tusdmAt(merchantB.address)).toBe(0n);
    expect(await tusdmAt(strangerD.address)).toBe(0n);
  }, 120_000);
});
