import type { Permission } from "./codec.js";
import { OneSignError } from "./errors.js";

// Time, as `pull_permissions` reads it: the periods of a permission, and the
// validity range a charge must carry. Rule numbers refer to `docs/design.md`,
// section 3.3.
//
// A script never sees "now". It sees the validity range of its transaction,
// and the ledger only accepts a transaction whose range contains the current
// slot. So a charge is tied to a period by giving it a range that lies inside
// that period, with both bounds on slot starts: a bound at a slot start is the
// value the script reads, exactly.
//
// This module is pure and has no Node-only dependencies.

/**
 * Converts between POSIX time (ms) and the slots of one network. A MeshJS
 * `TxBuilder` is one, on the network it was made for, so nothing here fixes a
 * slot length or a start time.
 */
export type SlotClock = {
  /**
   * The slot containing `time` (`"down"`, the default), or the first slot that
   * starts at or after it (`"up"`).
   */
  slotAt(time: number, round?: "down" | "up"): number;
  /** The POSIX time (ms) at which `slot` starts. */
  timeAt(slot: number): number;
};

/** How long a charge stays valid when the caller does not say: 2 minutes. */
export const DEFAULT_PULL_TTL_MS = 120_000;

/** How the validity range of a charge is chosen. */
export type PullWindowOptions = {
  /**
   * How long the transaction stays valid, in ms: one slot at least, and never
   * past the end of the current period. Default: `DEFAULT_PULL_TTL_MS`.
   */
  ttlMs?: number;
  /**
   * The least time, in ms, that must be left of the current period for a
   * charge to be worth building. A transaction takes a few seconds to sign
   * and reach a block: with less left than that, it would expire on the way.
   * Such a period is refused as `periodEnding`. Default: 0, any whole slot.
   */
  minWindowMs?: number;
};

/**
 * How long before the upper bound of the transaction that adds it a
 * permission may start (`AddPermission`, rule 3): 10 minutes.
 */
export const MAX_BACKDATING_MS = 600_000;

type Periods = Pick<Permission, "start" | "periodMs">;

/** The first instant of `period`, POSIX ms. */
export function periodStart(permission: Periods, period: number): number {
  return permission.start + period * permission.periodMs;
}

/** The first instant after `period`, POSIX ms. */
export function periodEnd(permission: Periods, period: number): number {
  return permission.start + (period + 1) * permission.periodMs;
}

/**
 * The period `time` falls in, or `null` when the permission does not hold
 * then: before `start`, or at or after `end`.
 */
export function periodAt(
  permission: Pick<Permission, "start" | "periodMs" | "end">,
  time: number,
): number | null {
  if (time < permission.start) return null;
  if (permission.end !== null && time >= permission.end) return null;
  return Math.floor((time - permission.start) / permission.periodMs);
}

/** The start of the slot containing `time`. */
export function slotStart(clock: SlotClock, time: number): number {
  return clock.timeAt(clock.slotAt(time));
}

/** The start of the first slot that starts at or after `time`. */
export function nextSlotStart(clock: SlotClock, time: number): number {
  return clock.timeAt(clock.slotAt(time, "up"));
}

/** A charge that can be made now, and the validity range it must carry. */
export type PullWindow = {
  chargeable: true;
  /** The period the charge is for: the current one. */
  period: number;
  /** Lower bound of the validity range, POSIX ms: the start of a slot. */
  validFrom: number;
  /**
   * Upper bound of the validity range, POSIX ms: the start of the first slot
   * the transaction is no longer valid in.
   */
  validUntil: number;
};

/** Why no charge can be made now, and when the next one can. */
export type PullRefusal = {
  chargeable: false;
  reason:
    | "notStarted" /* period 0 has not begun */
    | "ended" /* the permission no longer holds */
    | "alreadyCharged" /* the current period was charged */
    | "periodEnding" /* too little of the current period is left */;
  /** The next period that can be charged, or `null` if none ever can. */
  nextPeriod: number | null;
  /** The start of the first slot it can be charged in, POSIX ms. */
  chargeableFrom: number | null;
};

/**
 * How many periods ahead `opening` looks for one with room for a charge. A
 * period of two slots or more always has room, so only a permission whose
 * period is about one slot long ever needs a second look.
 */
const OPENING_LOOKAHEAD = 16;

/**
 * The first period from `period` on that can be charged, and the first slot
 * it can be charged in. A charge needs a whole slot inside its period, before
 * `end`: a period that holds none is skipped.
 */
function opening(
  permission: Permission,
  period: number,
  clock: SlotClock,
): Pick<PullRefusal, "nextPeriod" | "chargeableFrom"> {
  for (let p = period; p < period + OPENING_LOOKAHEAD; p++) {
    const from = nextSlotStart(clock, periodStart(permission, p));
    const limit = Math.min(
      periodEnd(permission, p),
      permission.end ?? Number.POSITIVE_INFINITY,
    );
    if (slotStart(clock, limit) > from) return { nextPeriod: p, chargeableFrom: from };
    // No room left before `end`: no later period has any either.
    if (permission.end !== null && limit === permission.end) break;
  }
  return { nextPeriod: null, chargeableFrom: null };
}

/**
 * Whether `permission` can be charged at `now`, and with which validity range
 * (`Pull`, rules 4 and 5).
 *
 * The range starts at the slot containing `now` and lasts `ttlMs` (one slot at
 * least), cut short at the end of the current period and at the permission's
 * `end`. Both bounds are finite and sit on slot starts, so the script reads
 * exactly these values, and every instant of the range lies in one period: the
 * current one.
 *
 * It answers before any transaction is built: a period that was already
 * charged, a permission that has not started or has ended, are refusals, each
 * with the time the next charge becomes possible.
 *
 * @param now POSIX ms. Use the time of the chain's latest block, not the local
 *   clock: a range that starts ahead of the node's slot is rejected.
 * @param clock The slot clock of the network the transaction is built for.
 */
export function pullWindow(
  permission: Permission,
  now: number,
  clock: SlotClock,
  options: PullWindowOptions = {},
): PullWindow | PullRefusal {
  const { ttlMs = DEFAULT_PULL_TTL_MS, minWindowMs = 0 } = options;
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new OneSignError("INVALID_ARGUMENT", "ttlMs must be positive");
  }
  if (!Number.isFinite(minWindowMs) || minWindowMs < 0) {
    throw new OneSignError("INVALID_ARGUMENT", "minWindowMs cannot be negative");
  }
  const { start, periodMs, end, lastPeriod } = permission;
  const lower = slotStart(clock, now);

  if (end !== null && lower >= end) {
    return { chargeable: false, reason: "ended", nextPeriod: null, chargeableFrom: null };
  }
  // Rule 4: `lower ≥ start`. A slot that begins before `start` cannot carry
  // the charge, even when `now` itself is past `start`.
  if (lower < start) {
    return {
      chargeable: false,
      reason: "notStarted",
      ...opening(permission, Math.max(0, lastPeriod + 1), clock),
    };
  }

  const period = Math.floor((lower - start) / periodMs);
  // Rule 5: `p > last_period`.
  if (period <= lastPeriod) {
    return {
      chargeable: false,
      reason: "alreadyCharged",
      ...opening(permission, lastPeriod + 1, clock),
    };
  }

  // Rule 4: `upper ≤ start + (p + 1)·period_ms`, and `upper ≤ end`. The upper
  // bound is exclusive (deviation D5), so it may sit on the limit itself.
  const limit = Math.min(periodEnd(permission, period), end ?? Number.POSITIVE_INFINITY);
  const latest = slotStart(clock, limit);
  if (latest <= lower || latest - lower < minWindowMs) {
    // Not a whole slot is left before the limit, or less than the caller needs.
    if (end !== null && limit === end) {
      return { chargeable: false, reason: "ended", nextPeriod: null, chargeableFrom: null };
    }
    return {
      chargeable: false,
      reason: "periodEnding",
      ...opening(permission, period + 1, clock),
    };
  }
  // A range holds at least the current slot, however short `ttlMs` is.
  const oneSlotLater = clock.timeAt(clock.slotAt(lower) + 1);
  const upper = Math.min(
    latest,
    Math.max(slotStart(clock, lower + ttlMs), oneSlotLater),
  );
  return { chargeable: true, period, validFrom: lower, validUntil: upper };
}

/** `pullWindow`, or the refusal as a `OneSignError`. */
export function requirePullWindow(
  permission: Permission,
  now: number,
  clock: SlotClock,
  options?: PullWindowOptions,
): PullWindow {
  const window = pullWindow(permission, now, clock, options);
  if (window.chargeable) return window;

  const next =
    window.chargeableFrom === null
      ? "It cannot be charged again."
      : `Period ${window.nextPeriod} can be charged from ` +
        `${new Date(window.chargeableFrom).toISOString()}.`;
  const details = {
    nextPeriod: window.nextPeriod,
    chargeableFrom: window.chargeableFrom,
  };
  switch (window.reason) {
    case "notStarted":
      throw new OneSignError(
        "PERMISSION_NOT_STARTED",
        `The permission has not started yet. ${next}`,
        details,
      );
    case "ended":
      throw new OneSignError("PERMISSION_ENDED", `The permission has ended. ${next}`, details);
    case "alreadyCharged":
      throw new OneSignError(
        "PERIOD_ALREADY_CHARGED",
        `The current period was already charged. ${next}`,
        details,
      );
    case "periodEnding":
      throw new OneSignError(
        "PERIOD_ENDING",
        `Too little of the current period is left for a charge to land. ${next}`,
        details,
      );
  }
}
