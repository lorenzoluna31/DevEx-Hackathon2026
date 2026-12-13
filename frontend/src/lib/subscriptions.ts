import type { AccountView, ChargeView, HistoryEntry, PermissionView } from "@/types";

import { leftoverMembers } from "./flows";
import { chargeStatus } from "./onesign";

// A subscription, as the person reads it: not a permission and its periods,
// but what it costs, when it charges next, what it charged so far, and
// whether it is still running. Everything here follows from the chain.

export type SubscriptionState =
  /** Added, and its merchant not yet able to charge: the minute of delay. */
  | "activating"
  /** Before its first period. */
  | "upcoming"
  | "active"
  | "ended";

export type Subscription = {
  permission: PermissionView;
  state: SubscriptionState;
  charge: ChargeView;
  /** When the merchant can charge next (POSIX ms); null when it can now, or never. */
  nextChargeAt: number | null;
  /** Whether a charge is open now and was not made yet. */
  dueNow: boolean;
  /** How far the present period has gone, from 0 to 1. */
  progress: number;
  /** What this merchant charged, as far as the history read reaches. */
  paidTotal: bigint;
};

/** The subscriptions of an account at `now`, the running ones first. */
export function subscriptionsOf(
  account: AccountView,
  history: readonly HistoryEntry[],
  now: number,
): Subscription[] {
  const order: Record<SubscriptionState, number> = { active: 0, upcoming: 1, activating: 2, ended: 3 };
  return account.permissions
    .map((permission) => {
      const charge = chargeStatus(permission, now);
      const ended = charge.status === "ended";
      const state: SubscriptionState = ended
        ? "ended"
        : !permission.pullerIsMember
          ? "activating"
          : now < permission.start
            ? "upcoming"
            : "active";
      const dueNow = charge.status === "chargeable" && permission.lastPeriod < charge.period;
      const nextChargeAt = charge.status === "waiting" ? charge.opensAt : null;
      const elapsed = now - permission.start;
      const progress =
        elapsed <= 0 || ended ? 0 : (elapsed % permission.periodMs) / permission.periodMs;
      const paidTotal = history
        .filter((entry) => entry.kind === "charge" && entry.puller === permission.puller)
        .reduce((sum, entry) => {
          const moved = entry.deltas.find((delta) => delta.token.unit === permission.token.unit);
          return sum + (moved === undefined ? 0n : -moved.quantity);
        }, 0n);
      return { permission, state, charge, nextChargeAt, dueNow, progress, paidTotal };
    })
    .sort((a, b) => order[a.state] - order[b.state]);
}

/**
 * The merchants a cancellation left in the account's members: the optional
 * last step of cancelling, which frees the account to close.
 */
export function leftovers(account: AccountView): string[] {
  return leftoverMembers(account);
}

/** The latest charge of a merchant in the history read, or null when there is none. */
export function lastChargeOf(history: readonly HistoryEntry[], puller: string): HistoryEntry | null {
  let last: HistoryEntry | null = null;
  for (const entry of history) {
    if (entry.kind !== "charge" || entry.puller !== puller) continue;
    if (last === null || entry.time > last.time) last = entry;
  }
  return last;
}

/** What the account paid this calendar month, in base units of dollars, by charges. */
export function paidSince(history: readonly HistoryEntry[], since: number): bigint {
  return history
    .filter((entry) => entry.kind === "charge" && entry.time >= since)
    .reduce(
      (sum, entry) =>
        sum +
        entry.deltas
          .filter((delta) => delta.token.kind === "usdm" || delta.token.kind === "test")
          .reduce((inner, delta) => inner - delta.quantity, 0n),
      0n,
    );
}

/** What each merchant took, largest first: the chart of the home page. */
export function spendByMerchant(history: readonly HistoryEntry[]): { puller: string; total: bigint }[] {
  const totals = new Map<string, bigint>();
  for (const entry of history) {
    if (entry.kind !== "charge" || entry.puller === null) continue;
    const taken = entry.deltas
      .filter((delta) => delta.token.kind === "usdm" || delta.token.kind === "test")
      .reduce((sum, delta) => sum - delta.quantity, 0n);
    totals.set(entry.puller, (totals.get(entry.puller) ?? 0n) + taken);
  }
  return [...totals.entries()]
    .map(([puller, total]) => ({ puller, total }))
    .filter(({ total }) => total > 0n)
    .sort((a, b) => (b.total > a.total ? 1 : b.total < a.total ? -1 : 0));
}

/** The first day of the month `now` falls in, local time. */
export function monthStart(now: number): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
}

const DAY_MS = 86_400_000;
/** The month of the plans: thirty days, as `config/plans.ts` counts it. */
export const MONTH_MS = 30 * DAY_MS;

/**
 * What the running subscriptions cost together over one span, in base units
 * of dollars: over a month when every plan charges once a day or less often;
 * otherwise over the longest period among them, so that plans charging every
 * few minutes (the demo's) do not add up to a monthly figure nobody pays. Null
 * when no subscription in dollars is running.
 */
export function recurringCost(
  subscriptions: readonly { state: SubscriptionState; permission: Pick<PermissionView, "amount" | "periodMs" | "token"> }[],
): { spanMs: number; total: bigint } | null {
  const running = subscriptions.filter(
    (each) =>
      each.state !== "ended" &&
      each.permission.periodMs > 0 &&
      (each.permission.token.kind === "usdm" || each.permission.token.kind === "test"),
  );
  if (running.length === 0) return null;
  const spanMs = running.every((each) => each.permission.periodMs >= DAY_MS)
    ? MONTH_MS
    : Math.max(...running.map((each) => each.permission.periodMs));
  const total = running.reduce(
    (sum, each) => sum + (each.permission.amount * BigInt(spanMs)) / BigInt(each.permission.periodMs),
    0n,
  );
  return { spanMs, total };
}
