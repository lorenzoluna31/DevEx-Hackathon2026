import { periodAt, periodStart } from "@off-chain/time.js";

import type { ChargePoint, HistoryEntry, PermissionView } from "@/types";

// The chart of the wallet view: what was charged in each period of a
// permission, next to the most that could be. Both come from the chain: the
// charges from the wallet's history, the limit from the permission itself.

/** How many periods the chart shows, at most. */
export const CHART_PERIODS = 12;

const toWhole = (quantity: bigint, decimals: number) => Number(quantity) / 10 ** decimals;

/**
 * One point per period of `permission`, up to the period `now` falls in.
 *
 * Only periods the history can vouch for are listed: when older transactions
 * exist beyond the ones that were read (`complete` false), the chart starts at
 * the first period that began after the oldest one read, so a period is never
 * shown as uncharged just because its charge was not fetched.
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
  const { start, periodMs, end, token, amount } = permission;
  if (now < start) return [];
  // After `end` the last period is the one its final instant fell in.
  const last = periodAt(permission, now) ?? Math.floor(((end ?? now) - 1 - start) / periodMs);
  if (last < 0) return [];

  const charged = new Map<number, bigint>();
  for (const entry of history) {
    if (entry.kind !== "charge" || entry.puller !== permission.puller) continue;
    // A merchant revoked and subscribed again starts a new count of periods.
    if (entry.period === null || entry.time < start) continue;
    const taken = entry.deltas.find((delta) => delta.token.unit === token.unit)?.quantity ?? 0n;
    charged.set(entry.period, (charged.get(entry.period) ?? 0n) - taken);
  }

  let first = Math.max(0, last - maxPoints + 1);
  if (!complete) {
    const oldest = Math.min(...history.map((entry) => entry.time));
    if (Number.isFinite(oldest)) {
      first = Math.max(first, Math.ceil((oldest - start) / periodMs));
    }
  }

  const limit = toWhole(amount, token.decimals);
  const points: ChargePoint[] = [];
  for (let period = Math.max(0, first); period <= last; period++) {
    points.push({
      period,
      start: periodStart(permission, period),
      charged: toWhole(charged.get(period) ?? 0n, token.decimals),
      limit,
    });
  }
  return points;
}
