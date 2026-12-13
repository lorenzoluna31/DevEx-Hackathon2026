import {
  type AccountParams,
  DEFAULT_MAX_PERMISSIONS,
  instantiateSettings,
  type OutRef,
} from "@off-chain/account.js";
import { type AssetId, type Permission, unitOf } from "@off-chain/codec.js";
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
import { buildFaucetMint } from "@off-chain/tx/faucet.js";
import { buildPull, type PullTerms, termsMismatch } from "@off-chain/tx/pull.js";
import type { Value } from "@off-chain/value.js";

import { NETWORK_ID, TUSDM } from "@/config/network";
import type { AccountRecord, PendingAccount } from "@/types";

import { planStart, type RevokeStage, revokeStage, type SubscribeStage, subscribeStage } from "./flows";
import { instanceOf, toAccountView } from "./onesign";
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

/**
 * The test dollars a transaction moves when the caller names none: those of
 * the account's own record (a devnet test names its own token), or tUSDM.
 */
const defaultAsset = (record: AccountRecord): AssetId => record.tusdm ?? TUSDM;

const assetOf = (record: AccountRecord, unit: string | undefined): AssetId =>
  unit === undefined
    ? defaultAsset(record)
    : { policyId: unit.slice(0, 56), assetName: unit.slice(56) };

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
    /** What the merchant sold: a permission with other terms is refused first (OS-02). */
    expected?: PullTerms;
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
    const mismatch = options.expected === undefined ? null : termsMismatch(permission, options.expected);
    if (mismatch !== null) {
      throw new OneSignError("TERMS_MISMATCH", `The permission's ${mismatch.field} is not the one sold`, {
        ...mismatch,
        puller: permission.puller,
      });
    }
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
 * The merchant names what it sold (`expected`): a permission whose payee,
 * token, amount or period differ is refused before anything is signed
 * (TERMS_MISMATCH, OS-02).
 *
 * @param now The present as the screen shows it, POSIX ms.
 * @param puller The key of the permission to charge, when the wallet holds more than one.
 */
export async function charge(
  tx: TxSession,
  record: AccountRecord,
  now: () => number,
  expected: PullTerms,
  puller?: string,
): Promise<ChargeResult> {
  const { state, permission } = await inPresentPeriod(tx, record, now, { expected, puller });
  const built = await buildPull(tx.chain.builder, {
    state,
    expected,
    payer: await tx.payer(),
    puller: permission.puller,
    minWindowMs: minPullWindowMs(permission.periodMs),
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
  amounts: { tusdm: bigint; lovelace: bigint | null; unit?: string },
): Promise<string> {
  tx.progress({ phase: "preparing", txHash: null });
  const state = await tx.state(record);
  const tokens: Value =
    amounts.tusdm > 0n ? { [unitOf(assetOf(record, amounts.unit))]: amounts.tusdm } : {};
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

/**
 * The owner pays `amount` (test dollars and/or ADA) from the account to
 * `recipient`. `unit` names the test dollars; tUSDM when it is left out.
 */
export async function pay(
  tx: TxSession,
  record: AccountRecord,
  recipient: string,
  amount: bigint | { tusdm: bigint; lovelace?: bigint; unit?: string },
): Promise<string> {
  tx.progress({ phase: "preparing", txHash: null });
  const state = await tx.state(record);
  const tusdmQty = typeof amount === "bigint" ? amount : amount.tusdm;
  const lovelaceQty = typeof amount === "bigint" ? 0n : (amount.lovelace ?? 0n);
  if (tusdmQty <= 0n && lovelaceQty <= 0n) {
    throw new OneSignError("INVALID_ARGUMENT", "There is nothing to pay");
  }
  const value: Value = {
    ...(tusdmQty > 0n
      ? { [unitOf(assetOf(record, typeof amount === "bigint" ? undefined : amount.unit))]: tusdmQty }
      : {}),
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
 * with no pending member change. A close that stopped between its two
 * transactions (the wallet gone, its Settings not) is finished.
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
  /** The test dollars it charges in; tUSDM when it is left out. */
  asset?: AssetId;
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
            asset: plan.asset ?? defaultAsset(record),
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

// ------------------------------------------------------------------ faucet

/**
 * Mint test dollars (tTEST) to the connected wallet: a policy with no
 * condition, offered on preprod only (`FAUCET_ENABLED`).
 *
 * @returns The transaction's hash and how much it minted, in base units.
 */
export async function faucet(tx: TxSession): Promise<{ txHash: string; quantity: bigint }> {
  tx.progress({ phase: "preparing", txHash: null });
  const built = await buildFaucetMint(tx.chain.builder, { payer: await tx.payer() });
  const txHash = await tx.send(built, { seenAt: [tx.address] });
  return { txHash, quantity: built.quantity };
}
