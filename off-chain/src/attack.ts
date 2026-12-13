import {
  type Budget,
  type PartEntry,
  pubKeyAddress,
  serializeAddressObj,
} from "@meshsdk/core";

import { NEVER_CHARGED, unitOf } from "./codec.js";
import type { AccountState, PermissionState } from "./state.js";
import { type PullWindow, requirePullWindow, type SlotClock } from "./time.js";
import { pullParts } from "./tx/pull.js";

// Three live attacks a merchant can try against a real wallet, for the team's
// own checks (`just attack <double|over|elsewhere>`): each is the honest
// charge of `pullParts` with one thing changed, built without running its
// scripts so that the node, and not the builder, has to refuse it.
//
//   - double:    a second charge of a period that was charged already;
//   - over:      a charge of more than the permission's amount;
//   - elsewhere: a charge paid to another address than the payee.
//
// The battery of attacks on the devnet (`attacks.integration.test.ts`) tries
// these and twelve more. This module builds parts and sends nothing; it has
// no Node-only dependencies.

export const ATTACK_IDS = ["double", "over", "elsewhere"] as const;
export type AttackId = (typeof ATTACK_IDS)[number];

/** Whether `text` names one of the attacks. */
export function isAttackId(text: string | undefined): text is AttackId {
  return (ATTACK_IDS as readonly string[]).includes(text ?? "");
}

/**
 * Execution units stated for each script of an attack, which is built without
 * evaluating: several times what a charge uses, as the battery on the devnet
 * states them, so that no script fails for lack of them.
 */
export const ATTACK_BUDGET: Budget = { mem: 3_000_000, steps: 1_500_000_000 };

/** How long an attack stays valid, in ms; never past the end of the period. */
export const ATTACK_TTL_MS = 120_000;

/**
 * The least of a period that must be left to send an attack, in ms. An attack
 * is not meant to land: it only has to reach the node while the period lasts.
 */
export const ATTACK_MIN_WINDOW_MS = 5_000;

/** Why an attack cannot be tried right now. */
export type AttackBlocker =
  /** `double` needs the current period to be charged already. */
  | "notChargedYet"
  /** The wallet holds no more than the permission's amount: nothing more to take. */
  | "nothingMoreToTake"
  /** No other address is at hand than the one the permission pays. */
  | "noOtherAddress";

const BLOCKERS: Record<AttackBlocker, string> = {
  notChargedYet:
    "The current period has not been charged yet: charge it first (just pull …), " +
    "then try to charge it again",
  nothingMoreToTake:
    "The wallet holds no more than the permission's amount: there is nothing more to try to take",
  noOtherAddress: "There is no other address to send the charge to",
};

export class AttackNotReadyError extends Error {
  readonly blocker: AttackBlocker;

  constructor(blocker: AttackBlocker) {
    super(BLOCKERS[blocker]);
    this.name = "AttackNotReadyError";
    this.blocker = blocker;
  }
}

/** What "charge 25 with a permission of 20" takes: a quarter more than the amount. */
export function overchargeOf(amount: bigint): bigint {
  const extra = amount / 4n;
  return amount + (extra > 0n ? extra : 1n);
}

/** The address of a payment key alone, without a stake part. */
export function keyAddress(keyHash: string, networkId: 0 | 1): string {
  return serializeAddressObj(pubKeyAddress(keyHash), networkId);
}

/** The first of `candidates` that is not the permission's payee. */
export function otherAddressThan(payee: string, candidates: readonly string[]): string | null {
  return candidates.find((candidate) => candidate !== payee) ?? null;
}

/** What an attack tries: what to take and where to, against what is allowed. */
export type AttackAttempt = {
  id: AttackId;
  amount: bigint;
  payee: string;
  period: number;
  /** The permission's own amount and payee. */
  limit: bigint;
  allowedPayee: string;
};

/**
 * What an attack takes, and where it sends it, from the permission, what the
 * wallet holds of its token, and the period a charge would be for now.
 *
 * @param others Addresses the charge could be redirected to, in order.
 * @throws AttackNotReadyError when the attack has nothing to try yet
 */
export function attemptOf(
  id: AttackId,
  permission: Pick<PermissionState, "amount" | "payee" | "lastPeriod">,
  held: bigint,
  period: number,
  others: readonly string[],
): AttackAttempt {
  let amount = permission.amount;
  let payee = permission.payee;
  if (id === "double") {
    if (permission.lastPeriod !== period) throw new AttackNotReadyError("notChargedYet");
  } else if (id === "over") {
    amount = overchargeOf(permission.amount);
    if (amount > held) amount = held;
    if (amount <= permission.amount) throw new AttackNotReadyError("nothingMoreToTake");
  } else {
    const other = otherAddressThan(permission.payee, others);
    if (other === null) throw new AttackNotReadyError("noOtherAddress");
    payee = other;
  }
  return {
    id,
    amount,
    payee,
    period,
    limit: permission.amount,
    allowedPayee: permission.payee,
  };
}

/**
 * The range a charge of the current period would carry, whether or not that
 * period was charged already: what refuses `double` is then a script, not the
 * clock.
 *
 * @throws OneSignError PERMISSION_NOT_STARTED, PERMISSION_ENDED or
 *   PERIOD_ENDING when no charge of any kind fits now
 */
export function attackWindow(
  permission: PermissionState,
  now: number,
  clock: SlotClock,
): PullWindow {
  return requirePullWindow({ ...permission, lastPeriod: NEVER_CHARGED }, now, clock, {
    ttlMs: ATTACK_TTL_MS,
    minWindowMs: ATTACK_MIN_WINDOW_MS,
  });
}

/**
 * The parts of an attack: `pullParts` on the real state, with the permission
 * lying about its amount or payee. The permission list written back is the
 * honest one with the period recorded: only the payment, and what leaves the
 * wallet, are forged.
 *
 * @throws AttackNotReadyError when the attack has nothing to try yet
 */
export function attackParts(
  state: AccountState,
  permission: PermissionState,
  window: Pick<PullWindow, "period" | "validFrom" | "validUntil">,
  id: AttackId,
  others: readonly string[],
): { parts: PartEntry[]; tried: AttackAttempt } {
  const held = state.tokens[unitOf(permission.asset)] ?? 0n;
  const tried = attemptOf(id, permission, held, window.period, others);
  const forged: AccountState = {
    ...state,
    permissions: state.permissions.map((each) =>
      each.index === permission.index
        ? { ...each, amount: tried.amount, payee: tried.payee }
        : each,
    ),
  };
  const parts = pullParts(forged, {
    index: permission.index,
    period: window.period,
    validFrom: window.validFrom,
    validUntil: window.validUntil,
    budgets: { wallet: ATTACK_BUDGET, pullPermissions: ATTACK_BUDGET },
  });
  return { parts, tried };
}

/** What an attack tried, as lines a person can read. */
export function describeAttempt(
  tried: AttackAttempt,
  format: (quantity: bigint) => string = String,
): string[] {
  const what = {
    double: `A second charge of period ${tried.period}, which was charged already.`,
    over: `A charge of ${format(tried.amount)} with a permission of ${format(tried.limit)}.`,
    elsewhere: "A charge paid to another address than the permission's payee.",
  }[tried.id];
  return [
    what,
    `  amount: ${format(tried.amount)} (the permission allows ${format(tried.limit)})`,
    `  payee:  ${tried.payee}` +
      (tried.payee === tried.allowedPayee ? "" : `\n          (the permission pays ${tried.allowedPayee})`),
    `  period: ${tried.period}`,
  ];
}
