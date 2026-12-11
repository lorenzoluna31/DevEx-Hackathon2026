import { describe, expect, it } from "vitest";

import { sampleAccount, sampleHistory, T0 } from "@/dev/fixtures";

import { chargePoints } from "./charges";

const MINUTE = 60_000;

describe("chargePoints", () => {
  const account = sampleAccount(T0);
  const history = sampleHistory(T0);
  const [apiPro, analytics, notStarted] = account.permissions;

  it("lists every period up to the current one, with what was charged in each", () => {
    // Demo API Pro: 20 tUSDM per period, period 1 missed, period 3 still open.
    expect(chargePoints(apiPro!, history, T0, true)).toEqual([
      { period: 0, start: T0 - 17 * MINUTE, charged: 20, limit: 20 },
      { period: 1, start: T0 - 12 * MINUTE, charged: 0, limit: 20 },
      { period: 2, start: T0 - 7 * MINUTE, charged: 20, limit: 20 },
      { period: 3, start: T0 - 2 * MINUTE, charged: 0, limit: 20 },
    ]);
  });

  it("keeps the charges of each merchant apart", () => {
    const points = chargePoints(analytics!, history, T0, true);
    expect(points.map((point) => point.charged)).toEqual([10, 10, 10]);
    expect(points.every((point) => point.limit === 10)).toBe(true);
  });

  it("shows nothing for a permission that has not started", () => {
    expect(chargePoints(notStarted!, history, T0, true)).toEqual([]);
  });

  it("shows the latest periods when there are more than fit", () => {
    const points = chargePoints(apiPro!, history, T0, true, 2);
    expect(points.map((point) => point.period)).toEqual([2, 3]);
  });

  it("starts after the oldest transaction read when older ones exist beyond it", () => {
    // Only the transactions of the last 8 minutes were read. Period 1 began
    // before that: a charge in it may be among the ones not read, so it is
    // not drawn as uncharged.
    const recent = history.filter((entry) => entry.time >= T0 - 8 * MINUTE);
    const oldest = Math.min(...recent.map((entry) => entry.time));
    const points = chargePoints(apiPro!, recent, T0, false);
    expect(points.map((point) => point.period)).toEqual([2, 3]);
    expect(points[0]?.start).toBeGreaterThanOrEqual(oldest);
  });

  it("stops at the last period of a permission that ended", () => {
    const ended = { ...apiPro!, end: T0 - 4 * MINUTE };
    const points = chargePoints(ended, history, T0, true);
    expect(points.map((point) => point.period)).toEqual([0, 1, 2]);
  });

  it("does not count the charges of an earlier permission of the same merchant", () => {
    // Revoked and subscribed again: the new permission starts its own count.
    const again = { ...apiPro!, start: T0 - MINUTE, lastPeriod: -1 };
    expect(chargePoints(again, history, T0, true)).toEqual([
      { period: 0, start: T0 - MINUTE, charged: 0, limit: 20 },
    ]);
  });
});
