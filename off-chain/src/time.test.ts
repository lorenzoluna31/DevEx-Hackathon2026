import { describe, expect, it } from "vitest";

import type { Permission } from "./codec.js";
import { isOneSignError } from "./errors.js";
import { PLAN_B } from "./testing/fixtures.js";
import {
  DEFAULT_PULL_TTL_MS,
  nextSlotStart,
  periodAt,
  periodEnd,
  periodStart,
  type PullRefusal,
  type PullWindow,
  pullWindow,
  requirePullWindow,
  type SlotClock,
  slotStart,
} from "./time.js";

// A network with one-second slots whose slot 0 starts on a whole second.
const SLOT_MS = 1000;
const ZERO_TIME = 1_799_999_000_000;
const clock: SlotClock = {
  slotAt: (time, round = "down") =>
    (round === "up" ? Math.ceil : Math.floor)((time - ZERO_TIME) / SLOT_MS),
  timeAt: (slot) => ZERO_TIME + slot * SLOT_MS,
};

const START = PLAN_B.start; // on a slot start
const PERIOD = PLAN_B.periodMs; // 5 minutes

/** Merchant B's plan, last charged in `lastPeriod`. */
const plan = (lastPeriod = -1, extra: Partial<Permission> = {}): Permission => ({
  ...PLAN_B,
  lastPeriod,
  ...extra,
});

/** The window, when the charge can be made. */
function chargeable(result: PullWindow | PullRefusal): PullWindow {
  if (!result.chargeable) throw new Error(`not chargeable: ${result.reason}`);
  return result;
}

/** The refusal, when it cannot. */
function refused(result: PullWindow | PullRefusal): PullRefusal {
  if (result.chargeable) throw new Error(`chargeable in period ${result.period}`);
  return result;
}

describe("periods", () => {
  it("are the half-open buckets that begin at start", () => {
    expect(periodStart(PLAN_B, 0)).toBe(START);
    expect(periodEnd(PLAN_B, 0)).toBe(START + PERIOD);
    expect(periodStart(PLAN_B, 3)).toBe(periodEnd(PLAN_B, 2));
    expect(periodAt(PLAN_B, START)).toBe(0);
    expect(periodAt(PLAN_B, START + PERIOD - 1)).toBe(0);
    expect(periodAt(PLAN_B, START + PERIOD)).toBe(1);
  });

  it("do not exist before start or from end on", () => {
    expect(periodAt(PLAN_B, START - 1)).toBeNull();
    const ending = plan(-1, { end: START + PERIOD + 1000 });
    expect(periodAt(ending, START + PERIOD + 999)).toBe(1);
    expect(periodAt(ending, START + PERIOD + 1000)).toBeNull();
  });
});

describe("slot starts", () => {
  it("round a time down to its slot, or up to the next one", () => {
    expect(slotStart(clock, START + 999)).toBe(START);
    expect(nextSlotStart(clock, START + 1)).toBe(START + 1000);
    expect(slotStart(clock, START)).toBe(START);
    expect(nextSlotStart(clock, START)).toBe(START);
  });
});

describe("the validity range of a charge", () => {
  it("at the start of a period begins with the period", () => {
    const window = chargeable(pullWindow(plan(), START, clock));
    expect(window).toEqual({
      chargeable: true,
      period: 0,
      validFrom: START,
      validUntil: START + DEFAULT_PULL_TTL_MS,
    });
  });

  it("in the middle of a period begins at the current slot", () => {
    // Two and a half periods in, 400 ms into a slot.
    const now = START + 2 * PERIOD + 150_000 + 400;
    const window = chargeable(pullWindow(plan(1), now, clock));
    expect(window.period).toBe(2);
    expect(window.validFrom).toBe(START + 2 * PERIOD + 150_000);
    expect(window.validUntil).toBe(window.validFrom + DEFAULT_PULL_TTL_MS);
  });

  it("is cut short at the end of the period", () => {
    // 30 seconds before period 0 ends, with 2 minutes asked for.
    const now = START + PERIOD - 30_000;
    const window = chargeable(pullWindow(plan(), now, clock));
    expect(window.period).toBe(0);
    expect(window.validFrom).toBe(now);
    expect(window.validUntil).toBe(START + PERIOD);
  });

  it("in the last slot of a period lasts that one slot", () => {
    const lastSlot = START + PERIOD - SLOT_MS;
    for (const now of [lastSlot, lastSlot + 1, lastSlot + 999]) {
      const window = chargeable(pullWindow(plan(), now, clock));
      expect(window).toMatchObject({
        period: 0,
        validFrom: lastSlot,
        validUntil: START + PERIOD,
      });
    }
  });

  it("in the first slot of the next period belongs to that period", () => {
    const window = chargeable(pullWindow(plan(0), START + PERIOD, clock));
    expect(window).toMatchObject({ period: 1, validFrom: START + PERIOD });
  });

  it("lasts as long as asked when that is shorter than the period", () => {
    const window = chargeable(
      pullWindow(plan(), START + 10_000, clock, { ttlMs: 15_000 }),
    );
    expect(window.validUntil - window.validFrom).toBe(15_000);
  });

  it("lasts one slot at least, however short the time asked for", () => {
    const window = chargeable(pullWindow(plan(), START + 10_000, clock, { ttlMs: 1 }));
    expect(window.validUntil - window.validFrom).toBe(SLOT_MS);
  });

  it("is cut short at the end of the permission", () => {
    const ending = plan(-1, { end: START + 20_000 });
    const window = chargeable(pullWindow(ending, START + 5_000, clock));
    expect(window.validUntil).toBe(START + 20_000);
  });

  it("after missed periods is for the current period alone", () => {
    // Period 0 was charged, periods 1 to 4 were not: only period 5 is on offer.
    const window = chargeable(pullWindow(plan(0), START + 5 * PERIOD + 7_000, clock));
    expect(window.period).toBe(5);
    expect(window.validFrom).toBeGreaterThanOrEqual(periodStart(PLAN_B, 5));
    expect(window.validUntil).toBeLessThanOrEqual(periodEnd(PLAN_B, 5));
  });
});

describe("a charge is refused before any transaction is built", () => {
  it("when the current period was already charged", () => {
    const refusal = refused(pullWindow(plan(0), START + 60_000, clock));
    expect(refusal).toEqual({
      chargeable: false,
      reason: "alreadyCharged",
      nextPeriod: 1,
      chargeableFrom: START + PERIOD,
    });
  });

  it("when a later period than the current one is recorded as charged", () => {
    const refusal = refused(pullWindow(plan(3), START + PERIOD + 60_000, clock));
    expect(refusal).toMatchObject({
      reason: "alreadyCharged",
      nextPeriod: 4,
      chargeableFrom: START + 4 * PERIOD,
    });
  });

  it("when the permission has not started", () => {
    const refusal = refused(pullWindow(plan(), START - 5_000, clock));
    expect(refusal).toEqual({
      chargeable: false,
      reason: "notStarted",
      nextPeriod: 0,
      chargeableFrom: START,
    });
  });

  it("when the permission has ended", () => {
    const ended = plan(0, { end: START + PERIOD + 1000 });
    expect(refused(pullWindow(ended, START + PERIOD + 1000, clock))).toEqual({
      chargeable: false,
      reason: "ended",
      nextPeriod: null,
      chargeableFrom: null,
    });
  });

  it("when the period was charged and the permission ends before the next one", () => {
    const ending = plan(0, { end: START + PERIOD });
    expect(refused(pullWindow(ending, START + 60_000, clock))).toMatchObject({
      reason: "alreadyCharged",
      nextPeriod: null,
      chargeableFrom: null,
    });
  });

  it("with an error that says when to come back", () => {
    let error: unknown;
    try {
      requirePullWindow(plan(0), START + 60_000, clock);
    } catch (caught) {
      error = caught;
    }
    expect(isOneSignError(error, "PERIOD_ALREADY_CHARGED")).toBe(true);
    expect(error).toMatchObject({
      details: { nextPeriod: 1, chargeableFrom: START + PERIOD },
    });
    expect(() => requirePullWindow(plan(), START - 1, clock)).toThrowError(
      expect.objectContaining({ code: "PERMISSION_NOT_STARTED" }),
    );
    expect(() =>
      requirePullWindow(plan(-1, { end: START + 1000 }), START + 1000, clock),
    ).toThrowError(expect.objectContaining({ code: "PERMISSION_ENDED" }));
  });

  it("and is granted by the same call when it can be made", () => {
    expect(requirePullWindow(plan(), START, clock).period).toBe(0);
  });

  it("when less of the period is left than the caller needs to land it", () => {
    // Four seconds before period 0 ends, with ten asked for.
    const now = START + PERIOD - 4_000;
    expect(chargeable(pullWindow(plan(), now, clock)).validUntil).toBe(START + PERIOD);
    expect(refused(pullWindow(plan(), now, clock, { minWindowMs: 10_000 }))).toEqual({
      chargeable: false,
      reason: "periodEnding",
      nextPeriod: 1,
      chargeableFrom: START + PERIOD,
    });
    // Exactly what is asked for is enough.
    expect(pullWindow(plan(), now, clock, { minWindowMs: 4_000 }).chargeable).toBe(true);
    expect(() =>
      requirePullWindow(plan(), now, clock, { minWindowMs: 10_000 }),
    ).toThrowError(expect.objectContaining({ code: "PERIOD_ENDING" }));
  });
});

describe("a permission whose periods do not fall on slot starts", () => {
  // Period 0 starts 300 ms into a slot.
  const offset = plan(-1, { start: START + 300 });

  it("cannot be charged in the slot that begins before it starts", () => {
    // `now` is past `start`, but the slot it lies in began before it.
    const refusal = refused(pullWindow(offset, START + 600, clock));
    expect(refusal).toMatchObject({
      reason: "notStarted",
      nextPeriod: 0,
      chargeableFrom: START + SLOT_MS,
    });
  });

  it("keeps both bounds on slot starts inside the period", () => {
    const window = chargeable(
      pullWindow(offset, START + SLOT_MS + 50, clock, { ttlMs: PERIOD }),
    );
    expect(window.validFrom).toBe(START + SLOT_MS);
    // The period ends 300 ms into a slot: the range stops at that slot's start.
    expect(window.validUntil).toBe(START + PERIOD);
    expect(window.validUntil).toBeLessThanOrEqual(periodEnd(offset, 0));
  });

  it("cannot be charged in the slot a period ends in", () => {
    // 100 ms of period 0 are left: no whole slot fits before it ends.
    const refusal = refused(pullWindow(offset, START + PERIOD + 200, clock));
    expect(refusal).toMatchObject({
      reason: "periodEnding",
      nextPeriod: 1,
      chargeableFrom: START + PERIOD + SLOT_MS,
    });
  });
});

describe("whatever the time, a range that is granted", () => {
  // A small deterministic generator: the same cases on every run.
  let seed = 42;
  const random = (bound: number) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed % bound;
  };

  it("has finite bounds on slot starts, inside one period that was not charged", () => {
    let granted = 0;
    for (let i = 0; i < 2_000; i++) {
      const periodMs = 2_000 + random(600_000);
      const permission = plan(random(6) - 1, {
        start: START + random(5_000),
        periodMs,
        end: random(3) === 0 ? START + random(8 * periodMs) : null,
      });
      const now = START - 3_000 + random(8 * periodMs);
      const ttl = 1 + random(400_000);
      const result = pullWindow(permission, now, clock, { ttlMs: ttl });
      if (!result.chargeable) {
        if (result.chargeableFrom !== null) {
          // The slot it names is one the charge can really be made in.
          const later = pullWindow(permission, result.chargeableFrom, clock, {
            ttlMs: ttl,
          });
          expect(later).toMatchObject({ chargeable: true, period: result.nextPeriod });
        }
        continue;
      }
      granted += 1;
      const { period, validFrom, validUntil } = result;
      expect(validFrom).toBe(slotStart(clock, validFrom));
      expect(validUntil).toBe(slotStart(clock, validUntil));
      expect(validFrom).toBeLessThan(validUntil);
      expect(validUntil - validFrom).toBeLessThanOrEqual(Math.max(ttl, SLOT_MS));
      // The ledger will accept it now: the range begins at the current slot.
      expect(validFrom).toBe(slotStart(clock, now));
      // Rule 4: at or after start, inside one period, before end.
      expect(validFrom).toBeGreaterThanOrEqual(permission.start);
      expect(Math.floor((validFrom - permission.start) / periodMs)).toBe(period);
      expect(validUntil).toBeLessThanOrEqual(periodEnd(permission, period));
      if (permission.end !== null) expect(validUntil).toBeLessThanOrEqual(permission.end);
      // Rule 5: after the last period charged.
      expect(period).toBeGreaterThan(permission.lastPeriod);
    }
    expect(granted).toBeGreaterThan(200);
  });
});
