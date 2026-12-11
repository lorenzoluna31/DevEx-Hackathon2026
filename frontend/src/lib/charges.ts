import { periodAt, periodStart } from "@off-chain/time.js";

import type { ChargePoint, HistoryEntry, PermissionView } from "@/types";

// The chart of the wallet view: what was charged in each period of a
// permission, next to the most that could be. Both come from the chain: the
// charges from the wallet's history and from the permission's own record of
// its last charge, the limit from the permission itself.

/** How many periods the chart shows, at most. */
export const CHART_PERIODS = 24;

const toWhole = (quantity: bigint, decimals: number) => Number(quantity) / 10 ** decimals;

/**
 * One point per period of `permission`, from its start to the period `now`
 * falls in: all of them while they are `maxPoints` or fewer, and the latest
 * ones beyond that.
 *
 * The last period that was charged is always among them. When it is older
 * than the latest periods it takes the place of the oldest of them, so the
 * points then skip from it to the rest: a merchant that charged once, long
 * ago, is not drawn as one that never charged.
 *
 * Only periods that can be vouched for are listed. When older transactions
 * exist beyond the ones that were read (`complete` false), the chart starts at
 * the first period that began after the oldest one read, so a period is never
 * shown as uncharged just because its charge was not fetched. The last period
 * charged needs no transaction to vouch for it: the wallet itself records it,
 * and a charge is always the permission's amount.
 *
 * @param history The wallet's transactions, in any order.
 */
export function chargePoints(
  permission: PermissionView,
  history: readonly HistoryEntry[],
  now: number,
  complete: boolean,
  maxPoints = CHART_PERIODS,
): ChargePoint[] {
  const { start, periodMs, end, token, amount, lastPeriod } = permission;
  if (now < start) return [];
  // After `end` the last period is the one its final instant fell in.
  const last = periodAt(permission, now) ?? Math.floor(((end ?? now) - 1 - start) / periodMs);
  if (last < 0) return [];

  const charged = new Map<number, bigint>();
  // What the wallet records: the period of its last charge.
  if (lastPeriod >= 0) charged.set(lastPeriod, amount);
  const fromHistory = new Map<number, bigint>();
  for (const entry of history) {
    if (entry.kind !== "charge" || entry.puller !== permission.puller) continue;
    // A merchant revoked and subscribed again starts a new count of periods.
    if (entry.period === null || entry.time < start) continue;
    const taken = entry.deltas.find((delta) => delta.token.unit === token.unit)?.quantity ?? 0n;
    fromHistory.set(entry.period, (fromHistory.get(entry.period) ?? 0n) - taken);
  }
  for (const [period, quantity] of fromHistory) charged.set(period, quantity);

  let first = Math.max(0, last - maxPoints + 1);
  if (!complete) {
    const oldest = Math.min(...history.map((entry) => entry.time));
    if (Number.isFinite(oldest)) {
      first = Math.max(first, Math.ceil((oldest - start) / periodMs));
    }
  }
  first = Math.max(0, first);

  const periods: number[] = [];
  for (let period = first; period <= last; period++) periods.push(period);
  if (lastPeriod >= 0 && lastPeriod < first) {
    // It takes the place of the oldest one when there is no room to spare.
    if (periods.length >= maxPoints) periods.shift();
    periods.unshift(lastPeriod);
  }

  const limit = toWhole(amount, token.decimals);
  return periods.map((period) => ({
    period,
    start: periodStart(permission, period),
    charged: toWhole(charged.get(period) ?? 0n, token.decimals),
    limit,
  }));
}

/**
 * How many periods the points leave out between the last one charged and the
 * latest ones: 0 when the points follow one another.
 */
export function skippedPeriods(points: readonly ChargePoint[]): number {
  const [first, second] = points;
  if (first === undefined || second === undefined) return 0;
  return Math.max(0, second.period - first.period - 1);
}
