import {
  type Budget,
  type PartEntry,
  pubKeyAddress,
  serializeAddressObj,
  TxError,
} from "@meshsdk/core";

import {
  type AccountParams,
  DEFAULT_MAX_PERMISSIONS,
  instantiateSettings,
  type OutRef,
} from "@off-chain/account.js";
import { type AssetId, NEVER_CHARGED, type Permission, unitOf } from "@off-chain/codec.js";
import { isOneSignError, OneSignError } from "@off-chain/errors.js";
import {
  type AccountState,
  findSettingsUtxo,
  findWalletUtxo,
  type PermissionState,
} from "@off-chain/state.js";
import { periodStart, type PullWindow, requirePullWindow } from "@off-chain/time.js";
import {
  buildLaunchSettings,
  buildMintWallet,
  mintRefusedAsRegistered,
} from "@off-chain/tx/account.js";
import { buildUnsigned } from "@off-chain/tx/common.js";
import { buildCloseSettings, buildCloseWallet } from "@off-chain/tx/exit.js";
import {
  buildApplyMembers,
  buildProposeMembers,
  membersWith,
  membersWithout,
} from "@off-chain/tx/members.js";
import {
  buildAddPermission,
  buildDeposit,
  buildOwnerPay,
  buildRevoke,
  lovelaceToDeposit,
  permissionOf,
} from "@off-chain/tx/owner.js";
import { buildPull, pullParts } from "@off-chain/tx/pull.js";
import type { Value } from "@off-chain/value.js";

import type { CheatId } from "@/config/attacks";
import { NETWORK_ID, TUSDM } from "@/config/network";
import { expectedTermsOf } from "@/config/plans";
import type { AccountRecord, PendingAccount } from "@/types";

import { planStart, type RevokeStage, revokeStage, type SubscribeStage, subscribeStage } from "./flows";
import { blindBuilder, instanceOf, toAccountView } from "./onesign";
import { clip, errorText, type NodeRefusal, nodeRefusal, scriptsOf } from "./refusal";
import { confirmTx, type TxSession } from "./tx";

// Every transaction the app sends, each as a function over a session
// (`lib/tx.ts`): it reads the state, calls a builder of the off-chain library,
// and sends what the builder returns. No rule of the protocol is written here:
// what cannot be done, a builder refuses with a `OneSignError`.

/**
 * How long a proposal of members stays valid, in ms: the two minutes the
 * development CLI gives it on a public network. Its apply has to wait for
 * this window to close, so it is kept as short as a signature allows.
 */
export const PROPOSE_TTL_MS = 120_000;

/**
 * The least of a period that must be left for a charge to be sent, in ms: the
 * time it needs to be signed and reach a block. A minute, as the CLI asks on a
 * public network, and a quarter of the period when that is shorter.
 */
export function minPullWindowMs(periodMs: number): number {
  return Math.min(60_000, Math.floor(periodMs / 4));
}

/** What a new account is created with: the parameters of the demo's. */
export const NEW_ACCOUNT = {
  applyDelayMs: 60_000,
  minPeriodMs: 60_000,
  maxPermissions: DEFAULT_MAX_PERMISSIONS,
} as const;

const tokenOf = (record: AccountRecord): AssetId => record.tusdm ?? TUSDM;

// ------------------------------------------------------------------ charge

export type ChargeResult = { txHash: string; period: number; amount: bigint };

/** How often the chain is waited for to enter the period the screen shows. */
const PERIOD_ROUNDS = 3;

/**
 * The account at a moment when the chain itself is in the period the present
 * falls in, with the merchant's permission and the range a charge of that
 * period carries.
 *
 * Two clocks are at play. A builder counts from the time of the chain's
 * latest block, since a node takes a transaction whose range starts at the
 * slot after its tip at the latest. But that block can be a minute old, and
 * the period it falls in over: no block to come will be in it, so a charge
 * built for it is refused, or expires. The later of the two clocks says which
 * period this is; when the chain is not in it yet, its first block is waited
 * for, and the account read again.
 *
 * @param now The present as the screen shows it, POSIX ms.
 * @param asIf How the permission is looked at: as it is, for a charge, or as
 *   if it had never been charged, for an attack on a period that was.
 * @throws OneSignError when no charge of the present period can be made:
 *   already charged, not started, ended, or too little of it left
 */
async function inPresentPeriod(
  tx: TxSession,
  record: AccountRecord,
  now: () => number,
  options: {
    ttlMs?: number;
    minWindowMs?: number;
    asIf?(permission: PermissionState): Permission;
    /** Whose permission: the one the person chose. Default: the first of the wallet's keys. */
    puller?: string;
  } = {},
): Promise<{ state: AccountState; permission: PermissionState; window: PullWindow }> {
  const asIf = options.asIf ?? ((permission) => permission);
  for (let round = 1; ; round++) {
    tx.progress({ phase: "preparing", txHash: null });
    const state = await tx.state(record);
    const permission =
      options.puller !== undefined
        ? permissionOf(state, options.puller)
        : (state.permissions.find((p) => tx.keyHashes.includes(p.puller)) ??
          permissionOf(state, tx.keyHash));
    const range = {
      ttlMs: options.ttlMs,
      minWindowMs: options.minWindowMs ?? minPullWindowMs(permission.periodMs),
    };
    // Is there a charge to make at all, by the later clock?
    const present = requirePullWindow(
      asIf(permission),
      Math.max(state.now, now()),
      tx.chain.builder,
      range,
    );
    const opens = periodStart(permission, present.period);
    if (state.now >= opens) {
      // The chain is in that period: the range starts at its latest block.
      const window = requirePullWindow(asIf(permission), state.now, tx.chain.builder, range);
      return { state, permission, window };
    }
    if (round >= PERIOD_ROUNDS) {
      // Each wait ended in a later period: the periods are shorter than blocks.
      const next = present.period + 1;
      throw new OneSignError(
        "PERIOD_ENDING",
        "The chain did not reach the current period while it lasted",
        { nextPeriod: next, chargeableFrom: periodStart(permission, next) },
      );
    }
    await tx.untilChain(opens);
  }
}

/**
 * The merchant charges the current period of its permission (`buildPull`).
 *
 * Whether it can is decided first, by `pullWindow`, on the later of the two
 * clocks (`inPresentPeriod`): a period that has just opened on screen opens on
 * chain with its first block, which is waited for.
 *
 * @param now The present as the screen shows it, POSIX ms.
 * @param puller The key of the permission to charge, when the wallet holds more than one.
 */
export async function charge(
  tx: TxSession,
  record: AccountRecord,
  now: () => number,
  puller?: string,
): Promise<ChargeResult> {
  const { state, permission } = await inPresentPeriod(tx, record, now, { puller });
  const built = await buildPull(tx.chain.builder, {
    state,
    payer: await tx.payer(),
    puller: permission.puller,
    minWindowMs: minPullWindowMs(permission.periodMs),
    expected: expectedTermsOf(permission.puller),
  });
  const txHash = await tx.send(built, {
    seenAt: [
      { address: state.instance.wallet.address, asset: state.instance.wallet.unit },
      tx.address,
    ],
  });
  return { txHash, period: built.period, amount: built.permission.amount };
}

// ---------------------------------------------------------- deposit and pay

/**
 * The owner deposits into the account. Without `lovelace`, the deposit also
 * brings the ADA a full list of permissions needs once it is in, as the CLI's
 * `deposit` does: a spend cannot add ADA to the wallet later.
 */
export async function deposit(
  tx: TxSession,
  record: AccountRecord,
  amounts: { tusdm: bigint; lovelace: bigint | null },
): Promise<string> {
  tx.progress({ phase: "preparing", txHash: null });
  const state = await tx.state(record);
  const tokens: Value = amounts.tusdm > 0n ? { [unitOf(tokenOf(record))]: amounts.tusdm } : {};
  const lovelace =
    amounts.lovelace ?? (await lovelaceToDeposit(tx.chain.builder, state, tokens));
  if (lovelace === 0n && amounts.tusdm === 0n) {
    throw new OneSignError("INVALID_ARGUMENT", "There is nothing to deposit");
  }
  const built = await buildDeposit(tx.chain.builder, {
    state,
    payer: await tx.payer(),
    deposit: { ...(lovelace > 0n ? { lovelace } : {}), ...tokens },
  });
  return tx.send(built, {
    seenAt: [
      { address: state.instance.wallet.address, asset: state.instance.wallet.unit },
      tx.address,
    ],
  });
}

/** The owner pays `amount` (tUSDM and/or ADA) from the account to `recipient`. */
export async function pay(
  tx: TxSession,
  record: AccountRecord,
  recipient: string,
  amount: bigint | { tusdm: bigint; lovelace?: bigint },
): Promise<string> {
  tx.progress({ phase: "preparing", txHash: null });
  const state = await tx.state(record);
  const tusdmQty = typeof amount === "bigint" ? amount : amount.tusdm;
  const lovelaceQty = typeof amount === "bigint" ? 0n : (amount.lovelace ?? 0n);
  if (tusdmQty <= 0n && lovelaceQty <= 0n) {
    throw new OneSignError("INVALID_ARGUMENT", "There is nothing to pay");
  }
  const value: Value = {
    ...(tusdmQty > 0n ? { [unitOf(tokenOf(record))]: tusdmQty } : {}),
    ...(lovelaceQty > 0n ? { lovelace: lovelaceQty } : {}),
  };
  const built = await buildOwnerPay(tx.chain.builder, {
    state,
    payer: await tx.payer(),
    recipient,
    amount: value,
  });
  return tx.send(built, {
    seenAt: [
      { address: state.instance.wallet.address, asset: state.instance.wallet.unit },
      recipient,
      tx.address,
    ],
  });
}

/**
 * Close the account: close the Smart Wallet (recovering funds and stake
 * deposits), then close Settings. Requires the owner to be the sole member
 * with no pending member change.
 */
export async function closeAccount(
  tx: TxSession,
  record: AccountRecord,
): Promise<string> {
  tx.progress({ phase: "preparing", txHash: null });
  let state: AccountState;
  try {
    state = await tx.state(record);
  } catch (error) {
    // A close that stopped between its two transactions: finish it.
    if (isOneSignError(error, "ACCOUNT_NOT_FOUND")) return closeLeftoverSettings(tx, record);
    throw error;
  }
  const closeWalletTx = await buildCloseWallet(tx.chain.builder, {
    state,
    payer: await tx.payer(),
  });
  await tx.send(closeWalletTx, { seenAt: [tx.address] });

  tx.progress({ phase: "preparing", txHash: null });
  const closeSettingsTx = await buildCloseSettings(tx.chain.builder, {
    instance: state.instance,
    settingsUtxo: state.settingsUtxo,
    payer: await tx.payer(),
    walletStillExists: false,
  });
  return tx.send(closeSettingsTx, { seenAt: [tx.address] });
}

/**
 * The second half of a close, alone: the Smart Wallet is gone and its Settings
 * is still on chain, holding its min-ADA. Refused while the wallet exists.
 *
 * @throws OneSignError ACCOUNT_NOT_FOUND when there is no Settings left either
 */
async function closeLeftoverSettings(tx: TxSession, record: AccountRecord): Promise<string> {
  const instance = instanceOf(record.params);
  const [walletUtxo, settingsUtxo] = await Promise.all([
    findWalletUtxo(tx.chain.reader, instance),
    findSettingsUtxo(tx.chain.reader, instance),
  ]);
  if (walletUtxo !== undefined || settingsUtxo === undefined) {
    throw new OneSignError("ACCOUNT_NOT_FOUND", "There is no half-closed account to finish");
  }
  const built = await buildCloseSettings(tx.chain.builder, {
    instance,
    settingsUtxo,
    payer: await tx.payer(),
    walletStillExists: false,
  });
  return tx.send(built, { seenAt: [tx.address] });
}

// ----------------------------------------------------------------- members

/** Apply the pending change of members, once the chain is past its delay. */
export async function applyPending(tx: TxSession, record: AccountRecord): Promise<string> {
  tx.progress({ phase: "preparing", txHash: null });
  let state = await tx.state(record);
  const pending = state.pendingMembers;
  if (pending !== null && state.now < pending.applyAfter) {
    await tx.untilChain(pending.applyAfter);
    tx.progress({ phase: "preparing", txHash: null });
    state = await tx.state(record);
  }
  const built = await buildApplyMembers(tx.chain.builder, { state, payer: await tx.payer() });
  return tx.send(built, {
    seenAt: [
      { address: state.instance.settings.address, asset: state.instance.settings.unit },
      tx.address,
    ],
  });
}

async function propose(tx: TxSession, state: AccountState, members: string[]): Promise<string> {
  const built = await buildProposeMembers(tx.chain.builder, {
    state,
    payer: await tx.payer(),
    members,
    ttlMs: PROPOSE_TTL_MS,
  });
  return tx.send(built, {
    seenAt: [
      { address: state.instance.settings.address, asset: state.instance.settings.unit },
      tx.address,
    ],
  });
}

// --------------------------------------------------------------- subscribe

/** The terms of a plan: what `AddPermission` writes, the start aside. */
export type PlanTerms = {
  puller: string;
  payee: string;
  amount: bigint;
  periodMs: number;
};

export type FlowEvents<Stage> = {
  /** The stage the flow found the account at, before each step. */
  onStage?(stage: Stage): void;
};

/**
 * Subscribe the account to a plan: every step that is left, in order, from
 * wherever the account stands (`subscribeStage`). It adds the permission,
 * proposes the merchant as a member, waits for the delay and applies it: three
 * signatures, or fewer when some of it was done before.
 *
 * @param now The present as the screen shows it, POSIX ms: period 0 of the
 *   plan starts at the first edge of a period after it, the delay and the
 *   time subscribing takes (`planStart`).
 */
export async function subscribe(
  tx: TxSession,
  record: AccountRecord,
  plan: PlanTerms,
  now: () => number,
  events: FlowEvents<SubscribeStage> = {},
): Promise<void> {
  for (;;) {
    tx.progress({ phase: "preparing", txHash: null });
    const state = await tx.state(record);
    const stage = subscribeStage(toAccountView(state, record.tusdm), plan.puller, state.now);
    events.onStage?.(stage);
    switch (stage) {
      case "done":
        return;
      case "addPermission": {
        const built = await buildAddPermission(tx.chain.builder, {
          state,
          payer: await tx.payer(),
          permission: {
            puller: plan.puller,
            payee: plan.payee,
            amount: plan.amount,
            periodMs: plan.periodMs,
            asset: tokenOf(record),
            start: planStart(
              Math.max(state.now, now()),
              state.instance.params.applyDelayMs,
              plan.periodMs,
            ),
          },
        });
        await tx.send(built, {
          seenAt: [
            { address: state.instance.wallet.address, asset: state.instance.wallet.unit },
            tx.address,
          ],
        });
        break;
      }
      case "propose":
        await propose(tx, state, membersWith(state, plan.puller));
        break;
      case "wait":
        // The apply is refused until the chain itself is past the delay.
        await tx.untilChain(state.pendingMembers?.applyAfter ?? state.now);
        break;
      case "apply":
        await applyPending(tx, record);
        break;
    }
  }
}

// ------------------------------------------------------------------ revoke

/**
 * Revoke a merchant: every step that is left, in order, from wherever the
 * account stands (`revokeStage`). The permission dies with the first one, and
 * `onRevoked` is told as soon as that transaction is on chain; the rest takes
 * the merchant out of the wallet's members.
 */
export async function revoke(
  tx: TxSession,
  record: AccountRecord,
  puller: string,
  events: FlowEvents<RevokeStage> & { onRevoked?(txHash: string): void } = {},
): Promise<void> {
  for (;;) {
    tx.progress({ phase: "preparing", txHash: null });
    const state = await tx.state(record);
    const stage = revokeStage(toAccountView(state, record.tusdm), puller, state.now);
    events.onStage?.(stage);
    switch (stage) {
      case "done":
        return;
      case "revoke": {
        const built = await buildRevoke(tx.chain.builder, {
          state,
          payer: await tx.payer(),
          puller,
        });
        const txHash = await tx.send(built, {
          seenAt: [
            { address: state.instance.wallet.address, asset: state.instance.wallet.unit },
            tx.address,
          ],
        });
        events.onRevoked?.(txHash);
        break;
      }
      case "propose":
        await propose(tx, state, membersWithout(state, puller));
        break;
      case "wait":
        await tx.untilChain(state.pendingMembers?.applyAfter ?? state.now);
        break;
      case "apply":
        await applyPending(tx, record);
        break;
    }
  }
}

// ---------------------------------------------------------- create account

export type CreateAccountEvents = {
  /**
   * The first transaction was signed and is about to be sent: what to keep in
   * case the page closes. Null when the node refused it: nothing to keep.
   */
  onLaunching?(pending: PendingAccount | null): void;
  /** The Settings is on chain; the wallet comes next. */
  onLaunched?(pending: PendingAccount): void;
  /** A delegate's credential was registered already (L2): another seed is tried. */
  onSeedRetry?(attempt: number): void;
};

/** How many seeds are tried for the wallet before giving up on limitation L2. */
const MINT_ATTEMPTS = 3;

/** Whether the Settings of a pending account is on chain. */
async function settingsLaunched(tx: TxSession, pending: PendingAccount): Promise<boolean> {
  const settings = instantiateSettings(
    pending.owner,
    pending.settingsSeed,
    pending.applyDelayMs,
    NETWORK_ID,
  );
  return (await findSettingsUtxo(tx.chain.reader, { settings })) !== undefined;
}

/**
 * Create an account: launch its Settings, wait until that is on chain, then
 * mint its Smart Wallet. Two transactions, the second built only once the
 * first is confirmed: some wallets do not sign a transaction that spends an
 * output they have not seen in a block.
 *
 * When a delegate's stake credential turns out to be registered already
 * (limitation L2 of docs/design.md), the Settings is kept and the wallet is
 * minted from another seed UTxO, which gives its scripts other hashes.
 *
 * @param resume An account left halfway: its Settings is not launched again.
 * @returns The parameters of the account: what defines it from here on.
 */
export async function createAccount(
  tx: TxSession,
  resume: PendingAccount | null,
  events: CreateAccountEvents = {},
): Promise<AccountParams> {
  tx.progress({ phase: "preparing", txHash: null });

  let pending = resume !== null && tx.keyHashes.includes(resume.owner) ? resume : null;
  if (pending !== null && !(await settingsLaunched(tx, pending))) {
    // The page closed before the launch was seen in a block: it may be on its
    // way still. Past a short wait it is taken as never sent.
    const landed = await confirmTx(tx.chain.reader, pending.launchTxHash, {
      timeoutMs: 60_000,
      signal: tx.signal,
    }).then(
      () => true,
      () => false,
    );
    if (!landed || !(await settingsLaunched(tx, pending))) pending = null;
  }

  if (pending === null) {
    const launch = await buildLaunchSettings(tx.chain.builder, {
      payer: await tx.payer(),
      applyDelayMs: NEW_ACCOUNT.applyDelayMs,
      maxPermissions: NEW_ACCOUNT.maxPermissions,
    });
    pending = {
      owner: launch.owner,
      settingsSeed: launch.settingsSeed,
      ...NEW_ACCOUNT,
      launchTxHash: launch.txHash,
    };
    await tx.sign(launch);
    // From here on the Settings may exist: what the wallet needs is kept.
    events.onLaunching?.(pending);
    try {
      await tx.submit(launch);
    } catch (error) {
      events.onLaunching?.(null);
      throw error;
    }
    await tx.confirm(launch, { seenAt: [launch.settings.address, tx.address] });
  }
  events.onLaunched?.(pending);

  const avoidSeeds: OutRef[] = [];
  for (let attempt = 1; ; attempt++) {
    tx.progress({ phase: "preparing", txHash: null });
    let mint: Awaited<ReturnType<typeof buildMintWallet>>;
    try {
      mint = await buildMintWallet(tx.chain.builder, {
        payer: await tx.payer(),
        owner: pending.owner,
        settingsSeed: pending.settingsSeed,
        applyDelayMs: pending.applyDelayMs,
        minPeriodMs: pending.minPeriodMs,
        maxPermissions: pending.maxPermissions,
        avoidSeeds,
      });
    } catch (error) {
      // Known before anything is signed: the provider lists the credential.
      const seed = isOneSignError(error, "CREDENTIAL_ALREADY_REGISTERED")
        ? (error.details.walletSeed as OutRef | undefined)
        : undefined;
      if (seed === undefined || attempt >= MINT_ATTEMPTS) throw error;
      avoidSeeds.push(seed);
      events.onSeedRetry?.(attempt + 1);
      continue;
    }
    try {
      await tx.send(mint, { seenAt: [mint.instance.wallet.address, tx.address] });
      return mint.account;
    } catch (error) {
      // Or only when the node refuses the registration.
      const refusal = mintRefusedAsRegistered(error, mint);
      if (refusal === null) throw error;
      if (attempt >= MINT_ATTEMPTS) throw refusal;
      avoidSeeds.push(mint.account.walletSeed);
      events.onSeedRetry?.(attempt + 1);
    }
  }
}

// ----------------------------------------------------------------- attacks

/**
 * Execution units stated for each script of an attack, which is built without
 * evaluating: several times what a charge uses, as the battery of attacks on
 * the devnet states them, so that no script fails for lack of them.
 */
const ROOMY: Budget = { mem: 3_000_000, steps: 1_500_000_000 };

/** How long an attack stays valid, in ms; never past the end of the period. */
const CHEAT_TTL_MS = 120_000;

/**
 * The least of a period that must be left to send an attack, in ms. An attack
 * is not meant to land: it only has to reach the node while the period lasts,
 * so it needs far less than a charge does. A second charge of a period can
 * then be tried in what is left of it after the first one landed.
 */
export const CHEAT_MIN_WINDOW_MS = 5_000;

/** Why an attack cannot be tried right now. */
export type CheatBlocker =
  /** "Charge twice" needs the current period to be charged already. */
  | "notChargedYet"
  /** The wallet holds no more than the permission's amount: nothing more to take. */
  | "nothingMoreToTake"
  /** No other address is at hand than the one the permission pays. */
  | "noOtherAddress";

export class CheatNotReadyError extends Error {
  readonly blocker: CheatBlocker;

  constructor(blocker: CheatBlocker) {
    super(`The attack cannot be tried now: ${blocker}`);
    this.name = "CheatNotReadyError";
    this.blocker = blocker;
  }
}

/** What "charge 25 with a permission of 20" takes: a quarter more than the amount. */
export function overchargeOf(amount: bigint): bigint {
  const extra = amount / 4n;
  return amount + (extra > 0n ? extra : 1n);
}

/** The address of a payment key alone, without a stake part. */
export function keyAddress(keyHash: string): string {
  return serializeAddressObj(pubKeyAddress(keyHash), NETWORK_ID);
}

/**
 * An address other than the one a permission pays, to redirect a charge to:
 * the first of `candidates` that is not the payee.
 */
export function otherAddressThan(payee: string, candidates: readonly string[]): string | null {
  return candidates.find((candidate) => candidate !== payee) ?? null;
}

/** What an attack tried: what to take and where to, against what is allowed. */
export type CheatAttempt = {
  amount: bigint;
  payee: string;
  period: number;
  /** The permission's own amount. */
  limit: bigint;
};

/**
 * The parts of one of the three attacks: `pullParts` of the off-chain
 * library, with one thing changed.
 *
 * - `chargeTwice`: a second charge of a period that was charged already;
 * - `charge25`: a charge of more than the permission's amount;
 * - `chargeElsewhere`: a charge paid to another address than the payee.
 *
 * The parts are assembled from the real state, with what the attack lies
 * about. The permission list written back is always the honest one
 * (`permissionsJson`), with the period recorded: only the payment, and what
 * leaves the wallet, are forged.
 *
 * @param window The range a charge of the current period would carry.
 * @param others Addresses the charge could be redirected to, in order.
 * @throws CheatNotReadyError when the attack has nothing to try yet
 */
export function cheatParts(
  state: AccountState,
  permission: PermissionState,
  window: Pick<PullWindow, "period" | "validFrom" | "validUntil">,
  id: CheatId,
  others: readonly string[],
): { parts: PartEntry[]; tried: CheatAttempt } {
  const held = state.tokens[unitOf(permission.asset)] ?? 0n;
  let amount = permission.amount;
  let payee = permission.payee;
  if (id === "chargeTwice") {
    if (permission.lastPeriod !== window.period) throw new CheatNotReadyError("notChargedYet");
  } else if (id === "charge25") {
    amount = overchargeOf(permission.amount);
    if (amount > held) amount = held;
    if (amount <= permission.amount) throw new CheatNotReadyError("nothingMoreToTake");
  } else {
    const other = otherAddressThan(permission.payee, others);
    if (other === null) throw new CheatNotReadyError("noOtherAddress");
    payee = other;
  }
  const forged: AccountState = {
    ...state,
    permissions: state.permissions.map((each) =>
      each.index === permission.index ? { ...each, amount, payee } : each,
    ),
  };
  const parts = pullParts(forged, {
    index: permission.index,
    period: window.period,
    validFrom: window.validFrom,
    validUntil: window.validUntil,
    budgets: { wallet: ROOMY, pullPermissions: ROOMY },
  });
  return { parts, tried: { amount, payee, period: window.period, limit: permission.amount } };
}

/** What an attack of the security view came to. */
export type CheatResult = {
  id: CheatId;
  /**
   * `refused`: the node turned the transaction down, and by what. `accepted`
   * must never happen: it would be a hole in the contract.
   */
  verdict: "refused" | "accepted";
  txHash: string;
  /** Who refused it, as far as the node's answer says. */
  refusal: NodeRefusal | null;
  /** The node's own words, shortened. */
  technical: string;
  /** What the wallet held of the permission's token before and after. */
  before: bigint;
  after: bigint;
  /** Whether the wallet UTxO is the very one it was. */
  untouched: boolean;
  /** The unit of the permission's token. */
  unit: string;
  tried: CheatAttempt;
};

/**
 * Send one of the three attacks of the security view (`cheatParts`), signed
 * by the merchant whose wallet is connected: a real transaction, built without
 * running its scripts so that the builder cannot refuse it and the node has
 * to.
 *
 * The node evaluates the scripts when it is handed the transaction and
 * refuses it there: nothing reaches a block, and no fee or collateral is
 * taken.
 *
 * It is sent at a moment when the chain is in the present period, with the
 * range a charge of that period would carry, whether or not the period was
 * charged already: what refuses it is then a script, not the clock.
 *
 * @param now The present as the screen shows it, POSIX ms.
 * @throws CheatNotReadyError when the attack has nothing to try yet;
 *   OneSignError when the permission has not started, has ended, or too
 *   little of the period is left
 */
export async function cheat(
  tx: TxSession,
  record: AccountRecord,
  id: CheatId,
  now: () => number,
): Promise<CheatResult> {
  const { state, permission, window } = await inPresentPeriod(tx, record, now, {
    ttlMs: CHEAT_TTL_MS,
    minWindowMs: CHEAT_MIN_WINDOW_MS,
    asIf: (each) => ({ ...each, lastPeriod: NEVER_CHARGED }),
  });
  const unit = unitOf(permission.asset);
  const { parts, tried } = cheatParts(state, permission, window, id, [
    tx.address,
    keyAddress(tx.keyHash),
    keyAddress(state.instance.params.owner),
  ]);

  const built = await buildUnsigned(blindBuilder(tx.chain), parts, await tx.payer());
  await tx.sign(built);

  const result = (
    rest: Pick<CheatResult, "verdict" | "refusal" | "technical">,
    after: AccountState,
  ): CheatResult => ({
    id,
    txHash: built.txHash,
    before: state.tokens[unit] ?? 0n,
    after: after.tokens[unit] ?? 0n,
    untouched:
      after.walletUtxo.input.txHash === state.walletUtxo.input.txHash &&
      after.walletUtxo.input.outputIndex === state.walletUtxo.input.outputIndex,
    unit,
    tried,
    ...rest,
  });

  try {
    await tx.submit(built);
  } catch (error) {
    if (!TxError.is(error, "REJECTED")) throw error;
    const text = errorText(error);
    tx.progress({ phase: "preparing", txHash: built.txHash });
    return result(
      {
        verdict: "refused",
        refusal: nodeRefusal(text, scriptsOf(state.instance)),
        technical: clip(text),
      },
      await tx.state(record),
    );
  }
  // The node took it. It is followed to the end, to say what it did.
  await tx.confirm(built, { seenAt: [state.instance.wallet.address] });
  return result({ verdict: "accepted", refusal: null, technical: "" }, await tx.state(record));
}
