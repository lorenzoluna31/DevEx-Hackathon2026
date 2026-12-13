import { describe, expect, it } from "vitest";

import { sampleAccount, sampleHistory, T0 } from "@/dev/fixtures";

import {
  lastChargeOf,
  MONTH_MS,
  monthStart,
  paidSince,
  recurringCost,
  spendByMerchant,
  subscriptionsOf,
} from "./subscriptions";

// Subscriptions as the person sees them: what each merchant charged, when it
// charges next, and how far the present period has gone.

describe("subscriptionsOf", () => {
  const account = sampleAccount(T0);
  const history = sampleHistory(T0);
  const subscriptions = subscriptionsOf(account, history, T0);

  it("lists one per permission, the running ones first", () => {
    expect(subscriptions).toHaveLength(account.permissions.length);
    const order = ["active", "upcoming", "activating", "ended"];
    const ranks = subscriptions.map((each) => order.indexOf(each.state));
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
  });

  it("says when the next charge opens, or that one is due now, never both", () => {
    for (const each of subscriptions) {
      if (each.dueNow) expect(each.nextChargeAt).toBeNull();
      if (each.nextChargeAt !== null) expect(each.nextChargeAt).toBeGreaterThan(T0);
      expect(each.progress).toBeGreaterThanOrEqual(0);
      expect(each.progress).toBeLessThan(1);
    }
  });

  it("adds up what each merchant charged, from the history", () => {
    for (const each of subscriptions) {
      const charged = history
        .filter((entry) => entry.kind === "charge" && entry.puller === each.permission.puller)
        .flatMap((entry) => entry.deltas)
        .filter((delta) => delta.token.unit === each.permission.token.unit)
        .reduce((sum, delta) => sum - delta.quantity, 0n);
      expect(each.paidTotal).toBe(charged);
    }
    expect(subscriptions.some((each) => each.paidTotal > 0n)).toBe(true);
  });
});

describe("the last charge of a merchant", () => {
  const history = sampleHistory(T0);

  it("is the latest of its charges, in any order of the history", () => {
    const charges = history.filter((entry) => entry.kind === "charge" && entry.puller !== null);
    expect(charges.length).toBeGreaterThan(0);
    for (const puller of new Set(charges.map((entry) => entry.puller!))) {
      const latest = Math.max(...charges.filter((entry) => entry.puller === puller).map((entry) => entry.time));
      expect(lastChargeOf(history, puller)?.time).toBe(latest);
      expect(lastChargeOf([...history].reverse(), puller)?.time).toBe(latest);
      expect(lastChargeOf(history, puller)?.kind).toBe("charge");
    }
  });

  it("is null for a merchant that charged nothing, or an empty history", () => {
    expect(lastChargeOf(history, "00".repeat(28))).toBeNull();
    expect(lastChargeOf([], "00".repeat(28))).toBeNull();
  });
});

describe("what was paid", () => {
  const history = sampleHistory(T0);

  it("counts the dollars of charges since a moment, and nothing else", () => {
    const all = paidSince(history, 0);
    expect(all).toBeGreaterThan(0n);
    expect(paidSince(history, T0 + 60_000)).toBe(0n);
    // A deposit is not a payment.
    expect(paidSince(history.filter((entry) => entry.kind !== "charge"), 0)).toBe(0n);
  });

  it("gives each merchant its share, largest first, and sums to the whole", () => {
    const shares = spendByMerchant(history);
    expect(shares.length).toBeGreaterThan(0);
    for (let index = 1; index < shares.length; index++) {
      expect(shares[index - 1]!.total >= shares[index]!.total).toBe(true);
    }
    expect(shares.reduce((sum, share) => sum + share.total, 0n)).toBe(paidSince(history, 0));
  });

  it("starts a month on its first day, at midnight", () => {
    const start = new Date(monthStart(T0));
    expect([start.getDate(), start.getHours(), start.getMinutes()]).toEqual([1, 0, 0]);
    expect(monthStart(T0)).toBeLessThanOrEqual(T0);
  });
});

describe("what the running subscriptions cost", () => {
  const MINUTE = 60_000;
  const DAY = 24 * 60 * MINUTE;
  const dollars = sampleAccount(T0).permissions[0]!.token;
  const plan = (amount: bigint, periodMs: number, state: "active" | "ended" = "active") => ({
    state,
    permission: { amount, periodMs, token: dollars },
  });

  it("is nothing when no subscription runs", () => {
    expect(recurringCost([])).toBeNull();
    expect(recurringCost([plan(5_000_000n, 30 * DAY, "ended")])).toBeNull();
  });

  it("adds monthly plans over a month, and brings weekly ones to a month", () => {
    expect(recurringCost([plan(8_000_000n, 30 * DAY), plan(5_000_000n, 30 * DAY)])).toEqual({
      spanMs: MONTH_MS,
      total: 13_000_000n,
    });
    // Three dollars a week is thirty days' worth of weeks.
    expect(recurringCost([plan(3_000_000n, 7 * DAY)])?.total).toBe((3_000_000n * 30n) / 7n);
  });

  it("uses the longest period when a plan charges more often than daily", () => {
    // The demo: twenty dollars every five minutes and ten every minute.
    expect(recurringCost([plan(20_000_000n, 5 * MINUTE), plan(10_000_000n, MINUTE)])).toEqual({
      spanMs: 5 * MINUTE,
      total: 70_000_000n,
    });
  });

  it("leaves out what ended and what is not in dollars", () => {
    const ada = { ...dollars, kind: "ada" as const, unit: "lovelace" };
    expect(
      recurringCost([plan(8_000_000n, 30 * DAY), plan(9_000_000n, 30 * DAY, "ended"), { state: "active", permission: { amount: 1n, periodMs: DAY, token: ada } }]),
    ).toEqual({ spanMs: MONTH_MS, total: 8_000_000n });
  });
});
