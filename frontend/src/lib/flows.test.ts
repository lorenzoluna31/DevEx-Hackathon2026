import { describe, expect, it } from "vitest";

import { MERCHANT_B, MERCHANT_C, MERCHANT_X, OWNER, sampleAccount, T0 } from "@/dev/fixtures";
import type { AccountView } from "@/types";

import {
  leftoverMembers,
  permissionMatchesPlan,
  planStart,
  REVOKE_STEPS,
  revokeStage,
  stepState,
  SUBSCRIBE_MARGIN_MS,
  SUBSCRIBE_STEPS,
  subscribeStage,
} from "./flows";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;

describe("planStart", () => {
  // 10 December 2026, 12:00:00 UTC is a multiple of five minutes.
  const delay = MINUTE;

  it("is the first edge of a period after now, the delay and three minutes", () => {
    // 12:00:07 + 1 min + 3 min = 12:04:07: the next five-minute edge is 12:05.
    expect(planStart(T0 + 7 * SECOND, delay, 5 * MINUTE)).toBe(T0 + 5 * MINUTE);
    // The same plan asked for at 12:01:30 would open at 12:05:30: 12:10.
    expect(planStart(T0 + 90 * SECOND, delay, 5 * MINUTE)).toBe(T0 + 10 * MINUTE);
  });

  it("leaves a plan of one minute a whole first period too", () => {
    // 12:00:07 + 4 min = 12:04:07: the next whole minute is 12:05.
    expect(planStart(T0 + 7 * SECOND, delay, MINUTE)).toBe(T0 + 5 * MINUTE);
    expect(planStart(T0 + 59 * SECOND, delay, MINUTE)).toBe(T0 + 5 * MINUTE);
  });

  it("takes the next edge when the earliest start falls exactly on one", () => {
    // 12:01:00 + 4 min is 12:05:00 itself: a period opening then has no margin.
    expect(planStart(T0 + MINUTE, delay, 5 * MINUTE)).toBe(T0 + 10 * MINUTE);
    expect(planStart(T0, delay, MINUTE)).toBe(T0 + 5 * MINUTE);
  });

  it("always starts after the earliest start, and within one period of it", () => {
    for (const periodMs of [MINUTE, 5 * MINUTE, 60 * MINUTE, 7 * 24 * 60 * MINUTE]) {
      for (const offset of [0, 1, 999, 61_000, 299_999, 3_600_001]) {
        const now = T0 + offset;
        const earliest = now + delay + SUBSCRIBE_MARGIN_MS;
        const start = planStart(now, delay, periodMs);
        expect(start).toBeGreaterThan(earliest);
        expect(start - earliest).toBeLessThanOrEqual(periodMs);
        // An edge of the period: a multiple of it since the epoch.
        expect(start % periodMs).toBe(0);
      }
    }
  });

  it("counts an account without a delay, and never a negative one", () => {
    expect(planStart(T0 + 7 * SECOND, 0, MINUTE)).toBe(T0 + 4 * MINUTE);
    expect(planStart(T0 + 7 * SECOND, -5 * MINUTE, MINUTE)).toBe(T0 + 4 * MINUTE);
  });

  it("refuses a period that is not a positive whole number of milliseconds", () => {
    expect(() => planStart(T0, delay, 0)).toThrow(RangeError);
    expect(() => planStart(T0, delay, 1.5)).toThrow(RangeError);
  });
});

// The sample account: B and C hold a permission and are members; X holds one,
// is not a member, and a change that adds it is pending for 45 seconds more.
const account = sampleAccount(T0);
const STRANGER = "ee".repeat(28);

const withAccount = (change: Partial<AccountView>): AccountView => ({ ...account, ...change });
const without = (puller: string) =>
  account.permissions.filter((permission) => permission.puller !== puller);

describe("subscribeStage: a subscription picks up where the chain says it is", () => {
  it("starts with the permission when the merchant has none", () => {
    expect(subscribeStage(account, STRANGER, T0)).toBe("addPermission");
    expect(subscribeStage(withAccount({ permissions: [] }), MERCHANT_B, T0)).toBe("addPermission");
  });

  it("goes on to the proposal once the permission is on chain", () => {
    // The tab was closed after the first transaction: nothing is pending.
    const justAdded = withAccount({ pendingMembers: null });
    expect(subscribeStage(justAdded, MERCHANT_X, T0)).toBe("propose");
  });

  it("waits while the change that adds the merchant is pending", () => {
    expect(subscribeStage(account, MERCHANT_X, T0)).toBe("wait");
    expect(subscribeStage(account, MERCHANT_X, T0 + 44_999)).toBe("wait");
  });

  it("applies once the delay has passed", () => {
    expect(subscribeStage(account, MERCHANT_X, T0 + 45_000)).toBe("apply");
    expect(subscribeStage(account, MERCHANT_X, T0 + 10 * MINUTE)).toBe("apply");
  });

  it("is done when the merchant has a permission and is a member", () => {
    expect(subscribeStage(account, MERCHANT_B, T0)).toBe("done");
    // Whatever else is pending: a change that only adds another merchant.
    expect(subscribeStage(account, MERCHANT_C, T0 + 10 * MINUTE)).toBe("done");
  });

  it("proposes again when the pending change is about someone else", () => {
    const pending = { applyAfter: T0 + 45_000, adds: [STRANGER], removes: [] };
    expect(subscribeStage(withAccount({ pendingMembers: pending }), MERCHANT_X, T0)).toBe("propose");
  });
});

describe("revokeStage: a revocation picks up where the chain says it is", () => {
  it("starts with the revocation while the merchant holds its permission", () => {
    expect(revokeStage(account, MERCHANT_B, T0)).toBe("revoke");
  });

  it("goes on to the proposal once the permission is gone", () => {
    // The tab was closed after `Revoke`: B is still a member, with no permission.
    const revoked = withAccount({ permissions: without(MERCHANT_B), pendingMembers: null });
    expect(revokeStage(revoked, MERCHANT_B, T0)).toBe("propose");
  });

  it("waits, then applies, the change that takes the merchant out", () => {
    const leaving = withAccount({
      permissions: without(MERCHANT_B),
      pendingMembers: { applyAfter: T0 + MINUTE, adds: [], removes: [MERCHANT_B] },
    });
    expect(revokeStage(leaving, MERCHANT_B, T0)).toBe("wait");
    expect(revokeStage(leaving, MERCHANT_B, T0 + MINUTE)).toBe("apply");
  });

  it("is done when nothing is left of the merchant", () => {
    const gone = withAccount({
      permissions: without(MERCHANT_B),
      members: [OWNER, MERCHANT_C],
      pendingMembers: null,
    });
    expect(revokeStage(gone, MERCHANT_B, T0)).toBe("done");
    expect(revokeStage(account, STRANGER, T0)).toBe("done");
  });

  it("is done for a merchant that never became a member, even with its change pending", () => {
    // X was revoked before its change was applied: the Settings refuses a
    // proposal of the members in force, so there is nothing to propose.
    const revoked = withAccount({ permissions: without(MERCHANT_X) });
    expect(revokeStage(revoked, MERCHANT_X, T0)).toBe("done");
  });
});

describe("leftoverMembers", () => {
  it("lists no one while every member has a permission", () => {
    expect(leftoverMembers(account)).toEqual([]);
  });

  it("lists a merchant that was revoked and is still a member", () => {
    const revoked = withAccount({ permissions: without(MERCHANT_B), pendingMembers: null });
    expect(leftoverMembers(revoked)).toEqual([MERCHANT_B]);
  });

  it("leaves out a merchant that a pending change already takes out, and the owner", () => {
    const leaving = withAccount({
      permissions: [],
      pendingMembers: { applyAfter: T0, adds: [], removes: [MERCHANT_B] },
    });
    expect(leftoverMembers(leaving)).toEqual([MERCHANT_C]);
  });
});

describe("stepState", () => {
  it("marks what was done, what is next and what is still to come", () => {
    const at = (stage: (typeof SUBSCRIBE_STEPS)[number] | "done") =>
      SUBSCRIBE_STEPS.map((step) => stepState(SUBSCRIBE_STEPS, step, stage));
    expect(at("addPermission")).toEqual(["current", "upcoming", "upcoming", "upcoming"]);
    expect(at("propose")).toEqual(["done", "current", "upcoming", "upcoming"]);
    expect(at("wait")).toEqual(["done", "done", "current", "upcoming"]);
    expect(at("apply")).toEqual(["done", "done", "done", "current"]);
    expect(at("done")).toEqual(["done", "done", "done", "done"]);
  });

  it("orders the steps of a revocation the same way", () => {
    expect(REVOKE_STEPS).toEqual(["revoke", "propose", "wait", "apply"]);
    expect(stepState(REVOKE_STEPS, "revoke", "propose")).toBe("done");
    expect(stepState(REVOKE_STEPS, "apply", "wait")).toBe("upcoming");
  });

  it("matches a permission to a plan only when puller, payee, asset, amount, and period all match (OS-23)", () => {
    const base = {
      puller: "aa".repeat(28),
      payee: "addr_test1qpayee",
      asset: { policyId: "bb".repeat(28), assetName: "745553444d" },
      amount: 20_000_000n,
      periodMs: 300_000,
    };
    const plan = {
      merchantKeyHash: base.puller,
      payee: base.payee,
      amount: base.amount,
      periodMs: base.periodMs,
      assetUnit: "bb".repeat(28) + "745553444d",
    };
    expect(permissionMatchesPlan(base, plan)).toBe(true);
    expect(permissionMatchesPlan({ ...base, amount: 500_000_000n }, plan)).toBe(false);
    expect(permissionMatchesPlan({ ...base, periodMs: 60_000 }, plan)).toBe(false);
    expect(permissionMatchesPlan({ ...base, payee: "addr_test1other" }, plan)).toBe(false);
    expect(
      permissionMatchesPlan({ ...base, asset: { policyId: "cc".repeat(28), assetName: "" } }, plan),
    ).toBe(false);
  });
});
