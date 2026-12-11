import { describe, expect, it } from "vitest";

import { sampleAccount, sampleHistory, T0 } from "@/dev/fixtures";

import { CHART_PERIODS, chargePoints, skippedPeriods } from "./charges";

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

  it("shows every period since the start while they are 24 or fewer", () => {
    expect(CHART_PERIODS).toBe(24);
    // 24 periods of five minutes: two hours after the start, less an instant.
    const later = apiPro!.start + 24 * 5 * MINUTE - 1;
    const points = chargePoints(apiPro!, history, later, true);
    expect(points.map((point) => point.period)).toEqual(Array.from({ length: 24 }, (_, i) => i));
    expect(skippedPeriods(points)).toBe(0);
  });

  it("keeps the last period charged in sight when it is older than the latest 24", () => {
    // The demo account: charged once, in period 0, and then left for a day.
    const once = { ...apiPro!, lastPeriod: 0 };
    const charge = history.filter((entry) => entry.puller === once.puller && entry.period === 0);
    const dayLater = once.start + 24 * 60 * MINUTE + MINUTE;
    const points = chargePoints(once, charge, dayLater, true);

    expect(points).toHaveLength(24);
    // Period 0, then the latest 23: 266 to 288.
    expect(points[0]).toEqual({ period: 0, start: once.start, charged: 20, limit: 20 });
    expect(points.slice(1).map((point) => point.period)).toEqual(
      Array.from({ length: 23 }, (_, i) => 266 + i),
    );
    expect(points.slice(1).every((point) => point.charged === 0)).toBe(true);
    // What is left out between the two, all of it uncharged.
    expect(skippedPeriods(points)).toBe(265);
  });

  it("knows the last charge from the wallet itself, whatever of the history was read", () => {
    // Nothing of the history could be read: the permission still says that
    // its period 2 was charged, and a charge is always the whole amount.
    const points = chargePoints(apiPro!, [], T0, true);
    expect(points.map((point) => point.charged)).toEqual([0, 0, 20, 0]);
    // Older transactions exist beyond the ones read, and the last charge is
    // among them: it is shown all the same, before the periods vouched for.
    const recent = history.filter((entry) => entry.time >= T0 - 8 * MINUTE);
    const partial = chargePoints({ ...apiPro!, lastPeriod: 0 }, recent, T0, false);
    // Period 1 began before the oldest transaction read, so it is left out;
    // period 0 is in, on the wallet's word.
    expect(partial.map((point) => [point.period, point.charged])).toEqual([
      [0, 20],
      [2, 20],
      [3, 0],
    ]);
    expect(skippedPeriods(partial)).toBe(1);
  });

  it("says how many periods the points leave out", () => {
    const point = (period: number) => ({ period, start: 0, charged: 0, limit: 20 });
    expect(skippedPeriods([])).toBe(0);
    expect(skippedPeriods([point(4)])).toBe(0);
    expect(skippedPeriods([point(4), point(5)])).toBe(0);
    expect(skippedPeriods([point(4), point(9), point(10)])).toBe(4);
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
