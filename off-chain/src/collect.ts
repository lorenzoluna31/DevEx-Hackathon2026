import { type TxBuilder, TxError } from "@meshsdk/core";

import { unitOf } from "./codec.js";
import { isOneSignError } from "./errors.js";
import { clip, errorText, nodeRefusal } from "./refusal.js";
import type { AccountState, PermissionState } from "./state.js";
import { DEFAULT_PULL_TTL_MS, periodStart, pullWindow, type SlotClock } from "./time.js";
import type { Payer, UnsignedTx } from "./tx/common.js";
import { buildPull, type PullTerms, type PullTx, termsMismatch } from "./tx/pull.js";

// The collector: what charges a merchant's permission each period without
// anyone pressing a button. One run reads the account, decides, and either
// charges the current period or says when the next charge is due; a scheduler
// (cron, GitHub Actions) runs it again and again.
//
// A run never charges a period that is over, and never retries in a loop: a
// period that no run reaches in time is lost, which is what protects the user.
// What it does when two runs meet, or the network fails, is decided here.
//
// `chargePeriod` is the one way a charge is sent, for the development CLI's
// `pull` and for the collector alike: build it with `buildPull`, sign and
// submit it, wait for it to land.
//
// This module has no Node-only dependencies: whoever runs it hands over the
// reads, the signing and the waits.

/** How a charge is sent: the builder, what the merchant sold, and its key. */
export type Charger = {
  /** The network's slot clock, and the builder of the charge. */
  builder: TxBuilder;
  /** What the merchant sold: a permission with other terms is not charged. */
  terms: PullTerms;
  /** The least time, in ms, that must be left of a period to send a charge. */
  minWindowMs?: number;
  /** The merchant as the payer of the build, read past any cache. */
  payer(): Promise<Payer>;
  /** Sign with the merchant's key and submit. Resolves to the transaction hash. */
  submit(tx: UnsignedTx): Promise<string>;
  /** Resolves once the transaction is in a block, and the wallet shows it. */
  confirm(txHash: string): Promise<void>;
};

export type ChargeOptions = {
  /** Whose permission: a payment key hash. Default: the key of the payer. */
  puller?: string;
  /** How long the transaction stays valid, in ms (see `buildPull`). */
  ttlMs?: number;
  /** Called once the charge is built, before it is signed. */
  onBuilt?(tx: PullTx): void;
  /** Called once it is submitted, before it is waited for. */
  onSubmitted?(txHash: string, tx: PullTx): void;
};

/**
 * Charge the current period of the merchant's permission: build the charge
 * from `state`, sign and submit it, and wait until it is on chain.
 *
 * @throws OneSignError, before anything is signed, when no charge can be made
 *   (see `buildPull`); whatever `submit` and `confirm` throw
 */
export async function chargePeriod(
  charger: Charger,
  state: AccountState,
  options: ChargeOptions = {},
): Promise<{ tx: PullTx; txHash: string }> {
  const tx = await buildPull(charger.builder, {
    state,
    payer: await charger.payer(),
    expected: charger.terms,
    puller: options.puller,
    ttlMs: options.ttlMs,
    minWindowMs: charger.minWindowMs,
  });
  options.onBuilt?.(tx);
  const txHash = await charger.submit(tx);
  options.onSubmitted?.(txHash, tx);
  await charger.confirm(txHash);
  return { tx, txHash };
}

// ---------------------------------------------------------------- deciding

/** What the collector does about a permission at one moment. */
export type CollectDecision =
  /** A period is open, it was not charged, and the wallet holds its amount. */
  | {
      kind: "charge";
      permission: PermissionState;
      period: number;
      /** When the period opened, POSIX ms. */
      opensAt: number;
      /**
       * Whether the chain's latest block is still before the period: then no
       * charge of it can be built yet, and its first block is waited for.
       */
      chainBehind: boolean;
    }
  /** Nothing is due now. */
  | {
      kind: "wait";
      permission: PermissionState;
      reason: "alreadyCharged" | "notStarted" | "periodEnding";
      /** The next period that can be charged, and from when. */
      nextPeriod: number;
      chargeableFrom: number;
    }
  /** A period is open, and the wallet holds less than its amount. */
  | { kind: "lowBalance"; permission: PermissionState; period: number; balance: bigint }
  /** The permission cannot be charged at all, now or later, as it stands. */
  | {
      kind: "stop";
      reason: "noPermission" | "termsMismatch" | "notMember" | "ended";
      message: string;
    };

export type DecideInput = {
  /** Whose permission: the merchant's payment key hash. */
  puller: string;
  /** What the merchant sold. */
  terms: PullTerms;
  /** The network's slot clock (a MeshJS `TxBuilder` is one). */
  clock: SlotClock;
  /** The local clock, POSIX ms. */
  now: number;
  /** The least time, in ms, that must be left of a period to charge it. */
  minWindowMs: number;
};

/**
 * What to do about the merchant's permission, from the account alone.
 *
 * The period is the one the later of two clocks falls in: the chain's latest
 * block, or the local clock. A block can be a minute old, and the period it
 * falls in over; a charge built for that period would only be refused. So a
 * period that is over by either clock is never charged, and a period with
 * less than `minWindowMs` left is left alone too: it would expire on its way
 * to a block.
 */
export function decideCollect(state: AccountState, input: DecideInput): CollectDecision {
  const permission = state.permissions.find((p) => p.puller === input.puller);
  if (permission === undefined) {
    return {
      kind: "stop",
      reason: "noPermission",
      message:
        `the wallet holds no permission for the key ${input.puller}: it was revoked, ` +
        "or this is not the merchant's key",
    };
  }
  const mismatch = termsMismatch(permission, input.terms);
  if (mismatch !== null) {
    return {
      kind: "stop",
      reason: "termsMismatch",
      message:
        `the permission's ${mismatch.field} is not the one the merchant sold, ` +
        "so it is not charged",
    };
  }
  if (!permission.pullerIsMember) {
    return {
      kind: "stop",
      reason: "notMember",
      message: "the merchant is not a member of the wallet yet: the proposal that adds it is not applied",
    };
  }
  const later = Math.max(state.now, input.now);
  const window = pullWindow(permission, later, input.clock, { minWindowMs: input.minWindowMs });
  if (!window.chargeable) {
    if (window.reason === "ended" || window.nextPeriod === null || window.chargeableFrom === null) {
      return {
        kind: "stop",
        reason: "ended",
        message: "the permission has ended: nothing will be due again",
      };
    }
    return {
      kind: "wait",
      permission,
      reason: window.reason,
      nextPeriod: window.nextPeriod,
      chargeableFrom: window.chargeableFrom,
    };
  }
  const balance = state.tokens[unitOf(permission.asset)] ?? 0n;
  if (balance < permission.amount) {
    return { kind: "lowBalance", permission, period: window.period, balance };
  }
  const opensAt = periodStart(permission, window.period);
  return {
    kind: "charge",
    permission,
    period: window.period,
    opensAt,
    chainBehind: state.now < opensAt,
  };
}

// ---------------------------------------------------------------- one run

/** Everything a run of the collector reads, signs and waits with. */
export type Collector = Charger & {
  /** Whose permission: the merchant's payment key hash. */
  puller: string;
  minWindowMs: number;
  /** The account, read from the chain now. */
  readState(): Promise<AccountState>;
  /** Resolves once the chain's latest block is at or past `time` (POSIX ms). */
  untilChain(time: number): Promise<void>;
  /** The local clock. Default: `Date.now`. */
  now?(): number;
  /** Default: a timer. */
  sleep?(ms: number): Promise<void>;
  /** Where a run says what it is doing. Default: nowhere. */
  log?(line: string): void;
  /** Values no line of `log` may show: an API key, a mnemonic (`maskSecrets`). */
  secrets?: readonly string[];
  /** How long to wait before the one retry after a network error. Default: 20 s. */
  retryDelayMs?: number;
  /**
   * How long, after the node refused a charge because its wallet UTxO was
   * already spent, to wait for the transaction that spent it to show. Default:
   * 3 minutes, more than the longest gap between blocks seen on preprod.
   */
  settleTimeoutMs?: number;
  /** How often the account is read meanwhile. Default: 5 s. */
  settlePollMs?: number;
};

/** What a run did. */
export type CollectOutcome =
  /** It charged the current period. */
  | { kind: "charged"; period: number; amount: bigint; txHash: string }
  /** Another transaction charged the period first: a run in parallel, or a person. */
  | { kind: "chargedElsewhere"; period: number }
  | Exclude<CollectDecision, { kind: "charge" }>;

/** The exit code of a run: 0 when it did its job, charging or not. */
export function exitCodeOf(outcome: CollectOutcome): 0 | 1 {
  return outcome.kind === "stop" ? 1 : 0;
}

/** How many times a run waits for the chain to enter the present period. */
const CHAIN_ROUNDS = 3;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * How a node's mempool words a transaction whose every input is spent
 * already, by a transaction in a block or waiting beside it in the mempool.
 */
const ALL_INPUTS_SPENT = /All inputs are spent|already been included/i;

/** Whether the node, or the provider in front of it, refused a transaction. */
export function isRefusal(error: unknown): boolean {
  const text = errorText(error);
  return (
    TxError.is(error, "REJECTED") ||
    nodeRefusal(text) !== null ||
    ALL_INPUTS_SPENT.test(text)
  );
}

/** Whether the refusal says that an input was already spent: another charge won. */
export function isSpentInput(error: unknown): boolean {
  const text = errorText(error);
  const refusal = nodeRefusal(text);
  return (
    (refusal?.by === "ledger" && refusal.rule === "BadInputsUTxO") || ALL_INPUTS_SPENT.test(text)
  );
}

/**
 * Whether trying again may help: anything but a decision of this library
 * (`OneSignError`) or a refusal of the node. A connection that failed, a
 * provider that answered 5xx, a transaction not seen in time.
 */
export function isTransient(error: unknown): boolean {
  return !isOneSignError(error) && !isRefusal(error);
}

/**
 * One run of the collector: read the account, and charge the current period
 * of the merchant's permission if it is open, was not charged and the wallet
 * holds its amount. Otherwise say why not, and when the next charge is due.
 *
 * When the node refuses the charge because its wallet UTxO was spent, the
 * account is read again: if the period is charged, another transaction won
 * (`chargedElsewhere`); if the wallet moved for another reason (a deposit),
 * the charge is built once more, once. A network error is retried once,
 * after `retryDelayMs`; a second one is thrown.
 */
export async function collect(collector: Collector): Promise<CollectOutcome> {
  const sleep = collector.sleep ?? pause;
  const log = collector.log ?? (() => {});
  for (let attempt = 1; ; attempt++) {
    try {
      return await collectOnce(collector);
    } catch (error) {
      if (attempt >= 2 || !isTransient(error)) throw error;
      const delay = collector.retryDelayMs ?? 20_000;
      const said = clip(maskSecrets(errorText(error), collector.secrets ?? []), 300);
      log(`The chain could not be reached (${said}).`);
      log(`Trying once more in ${Math.round(delay / 1000)} s.`);
      await sleep(delay);
    }
  }
}

async function collectOnce(collector: Collector): Promise<CollectOutcome> {
  const now = collector.now ?? Date.now;
  const log = collector.log ?? (() => {});
  let rounds = 0;
  let movedOnce = false;
  for (;;) {
    const state = await collector.readState();
    const decision = decideCollect(state, {
      puller: collector.puller,
      terms: collector.terms,
      clock: collector.builder,
      now: now(),
      minWindowMs: collector.minWindowMs,
    });
    if (decision.kind !== "charge") return decision;

    if (decision.chainBehind) {
      rounds += 1;
      if (rounds > CHAIN_ROUNDS) {
        throw new Error(
          `The chain did not reach period ${decision.period} in ${CHAIN_ROUNDS} waits.`,
        );
      }
      log(
        `Period ${decision.period} opened at ${new Date(decision.opensAt).toISOString()}: ` +
          "waiting for the chain's first block in it.",
      );
      await collector.untilChain(decision.opensAt);
      continue;
    }

    try {
      const { tx, txHash } = await chargePeriod(collector, state, {
        puller: collector.puller,
        // The range starts at the latest block, which can lag the local clock:
        // it is made that much longer, within the period.
        ttlMs: DEFAULT_PULL_TTL_MS + Math.max(0, now() - state.now),
        onSubmitted: (hash, built) =>
          log(`Submitted the charge of period ${built.period}: ${hash}. Waiting for a block…`),
      });
      return { kind: "charged", period: tx.period, amount: tx.permission.amount, txHash };
    } catch (error) {
      if (!isRefusal(error)) throw error;
      log(
        `The node refused the charge (${refusalWords(error, collector.secrets ?? [])}). ` +
          "Reading the account again.",
      );
      const after = await settle(collector, state, decision.period, error);
      if (after === "charged") return { kind: "chargedElsewhere", period: decision.period };
      if (movedOnce) throw error;
      movedOnce = true;
      log("The wallet moved while the charge was on its way: building it again.");
    }
  }
}

/** What the node said, in a few words: the rule, or the scripts that failed. */
function refusalWords(error: unknown, secrets: readonly string[]): string {
  const text = maskSecrets(errorText(error), secrets);
  const refusal = nodeRefusal(text);
  if (refusal?.by === "ledger" && refusal.rule !== null) return refusal.rule;
  if (refusal?.by === "scripts") {
    const names = [...refusal.scripts, ...refusal.unknown];
    return `scripts failed: ${names.length === 0 ? "unnamed" : names.join(", ")}`;
  }
  if (ALL_INPUTS_SPENT.test(text)) return "all its inputs are spent already";
  return clip(text, 300);
}

/**
 * After a refusal: read the account until it says what happened. The period
 * is charged (another transaction won), or the wallet UTxO is another one
 * (it moved for another reason). A refusal that is not about a spent input
 * gets one read, and is thrown when the account did not change.
 */
async function settle(
  collector: Collector,
  before: AccountState,
  period: number,
  error: unknown,
): Promise<"charged" | "moved"> {
  const now = collector.now ?? Date.now;
  const sleep = collector.sleep ?? pause;
  const spent = before.walletUtxo.input;
  const deadline = now() + (isSpentInput(error) ? (collector.settleTimeoutMs ?? 180_000) : 0);
  for (;;) {
    const state = await collector.readState();
    const permission = state.permissions.find((p) => p.puller === collector.puller);
    if (permission !== undefined && permission.lastPeriod >= period) return "charged";
    const input = state.walletUtxo.input;
    if (input.txHash !== spent.txHash || input.outputIndex !== spent.outputIndex) return "moved";
    if (now() >= deadline) throw error;
    await sleep(collector.settlePollMs ?? 5_000);
  }
}

// ---------------------------------------------------------------- telling it

/**
 * What a run did, in lines a person reads in a log. `amount` says a quantity
 * of the permission's asset; `explorer`, where a transaction can be seen.
 */
export function describeOutcome(
  outcome: CollectOutcome,
  amount: (quantity: bigint) => string,
  explorer: (txHash: string) => string,
): string[] {
  const at = (ms: number) => new Date(ms).toISOString();
  switch (outcome.kind) {
    case "charged":
      return [
        `Charged period ${outcome.period}: ${amount(outcome.amount)}.`,
        `  tx: ${outcome.txHash}`,
        `  ${explorer(outcome.txHash)}`,
      ];
    case "chargedElsewhere":
      return [
        `Period ${outcome.period} was charged by another transaction first: nothing to do.`,
      ];
    case "wait": {
      const why = {
        alreadyCharged: `period ${outcome.nextPeriod - 1} is charged`,
        notStarted: "the permission has not started",
        periodEnding: `too little is left of period ${outcome.nextPeriod - 1} for a charge to land`,
      }[outcome.reason];
      return [`nothing due until ${at(outcome.chargeableFrom)} (period ${outcome.nextPeriod}; ${why}).`];
    }
    case "lowBalance":
      return [
        `balance too low: the wallet holds ${amount(outcome.balance)}, and period ` +
          `${outcome.period} is ${amount(outcome.permission.amount)}. Nothing was charged.`,
      ];
    case "stop":
      return [`Nothing can be collected: ${outcome.message}.`];
  }
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * `text` with every secret taken out: the values given (an API key, a
 * mnemonic, with any spacing between its words), a Demeter key in a hostname,
 * a `dmtr_` key and a Blockfrost project id. Masked before anything is cut
 * short, so that no part of one is left either.
 */
export function maskSecrets(text: string, secrets: readonly string[]): string {
  let masked = text;
  for (const secret of secrets) {
    const words = secret.trim().split(/\s+/).filter(Boolean);
    if (words.join(" ").length < 8) continue;
    masked = masked.replace(new RegExp(words.map(escapeRegExp).join("\\s+"), "g"), "<secret>");
  }
  return masked
    .replace(/[\w-]+(\.cardano-\w+\.blockfrost-m1\.demeter\.run)/g, "<key>$1")
    .replace(/\bdmtr_[0-9A-Za-z_-]+/g, "<key>")
    .replace(/\b(mainnet|preprod|preview)[0-9A-Za-z]{24,}\b/g, "$1<key>");
}
