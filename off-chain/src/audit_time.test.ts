import { TxBuilder, type UTxO } from "@meshsdk/core";
import { beforeAll, describe, expect, it } from "vitest";

import {
  type AccountInstance,
  type AccountState,
  buildAddPermission,
  buildApplyMembers,
  buildCreateAccount,
  buildDeposit,
  buildMintTusdm,
  buildProposeMembers,
  buildPull,
  buildUnsigned,
  decodeAccountState,
  hasBundledBlueprint,
  lovelaceToDeposit,
  membersWith,
  ONE_TUSDM,
  paymentKeyHash,
  type Permission,
  pullParts,
  type PullParts,
  type PullTerms,
  pullWindow,
  type SlotClock,
  type Tusdm,
  tusdm,
} from "./index.js";
import { PLAN_B } from "./testing/fixtures.js";
import {
  type Actor,
  madeUtxo,
  newActor,
  offlineBuilder,
  payerOf,
  settle,
  T0,
} from "./testing/offline.js";

// Audit, area B (off-chain), time. Regression tests: each one passes while the
// protection it names holds.
//
// What is checked: the validity range `pullWindow` gives a charge, against the
// rule the script applies to it (`charge_period`, on-chain/lib/onesign/logic.ak,
// lines 43 to 83), on the slot clock of every public network, and at the exact
// instants where an off-by-one would show: `lower == start`, `upper == period
// end`, `upper == end`. The second half runs the compiled validators on those
// same ranges.

/**
 * `logic.charge_period`, line for line: the period a range falls in, or null.
 * `upperInclusive` is the closure of the upper bound as the script reads it;
 * the ledger hands Plutus V3 an exclusive one.
 */
function chargePeriodOnChain(
  permission: Pick<Permission, "start" | "periodMs" | "end">,
  lower: number,
  upper: number,
  upperInclusive = false,
): number | null {
  if (lower < permission.start) return null;
  const period = Math.floor((lower - permission.start) / permission.periodMs);
  const periodEnd = permission.start + (period + 1) * permission.periodMs;
  const endsBy = (limit: number) => (upperInclusive ? upper < limit : upper <= limit);
  if (!endsBy(periodEnd)) return null;
  if (permission.end !== null && !endsBy(permission.end)) return null;
  return period;
}

/**
 * The range a script reads for a transaction built with `validity({ from,
 * until })`: MeshJS writes `from` as the first slot starting at or after it
 * and `until` as the slot containing it, and the ledger gives the script the
 * start of each of those slots.
 */
function rangeTheScriptReads(clock: SlotClock, from: number, until: number) {
  const invalidBefore = clock.slotAt(from, "up");
  const invalidHereafter = clock.slotAt(until, "down");
  return {
    invalidBefore,
    invalidHereafter,
    lower: clock.timeAt(invalidBefore),
    upper: clock.timeAt(invalidHereafter),
  };
}

const NETWORKS = ["preprod", "preview", "mainnet"] as const;
const clockOf = (network: (typeof NETWORKS)[number]): TxBuilder => new TxBuilder({ network });

describe("audit · the range of a charge against the script's rule", () => {
  it.each(NETWORKS)("is one the script accepts, for the current period alone (%s)", (network) => {
    const clock = clockOf(network);
    // The same cases on every run.
    let seed = 20261211;
    const random = (bound: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % bound;
    };
    const base = PLAN_B.start;
    let granted = 0;
    let refused = 0;
    for (let i = 0; i < 4_000; i++) {
      // Periods and starts that do not fall on slot starts, on purpose.
      const periodMs = 1_000 + random(900_000);
      const permission: Permission = {
        ...PLAN_B,
        start: base + random(7_000),
        periodMs,
        end: random(3) === 0 ? base + random(9 * periodMs) : null,
        lastPeriod: random(7) - 1,
      };
      const now = base - 4_000 + random(9 * periodMs);
      const ttlMs = 1 + random(500_000);
      const window = pullWindow(permission, now, clock, { ttlMs });
      const currentSlot = clock.slotAt(now);

      if (!window.chargeable) {
        refused += 1;
        // A refusal is not a charge lost: the shortest range the ledger would
        // take now, the current slot alone, is one the script refuses too, or
        // one for a period that was charged already.
        const oneSlot = chargePeriodOnChain(
          permission,
          clock.timeAt(currentSlot),
          clock.timeAt(currentSlot + 1),
        );
        expect(oneSlot === null || oneSlot <= permission.lastPeriod).toBe(true);
        continue;
      }
      granted += 1;
      const read = rangeTheScriptReads(clock, window.validFrom, window.validUntil);
      // The bounds sit on slot starts: the script reads the values chosen here.
      expect(read.lower).toBe(window.validFrom);
      expect(read.upper).toBe(window.validUntil);
      // Rule 4, as the script works it out, and the period it names.
      expect(chargePeriodOnChain(permission, read.lower, read.upper)).toBe(window.period);
      // Rule 5.
      expect(window.period).toBeGreaterThan(permission.lastPeriod);
      // The ledger takes it now: the current slot is inside the interval.
      expect(read.invalidBefore).toBeLessThanOrEqual(currentSlot);
      expect(currentSlot).toBeLessThan(read.invalidHereafter);
      // It never outlives what was asked for, but for the one slot it needs.
      expect(read.upper - read.lower).toBeLessThanOrEqual(Math.max(ttlMs, 1_000));
    }
    expect(granted).toBeGreaterThan(400);
    expect(refused).toBeGreaterThan(400);
  });

  const clock = clockOf("preprod");
  const START = PLAN_B.start; // on a slot start
  const PERIOD = PLAN_B.periodMs;
  const plan = (extra: Partial<Permission> = {}): Permission => ({ ...PLAN_B, ...extra });

  it("starts with the permission: lower == start is granted, a millisecond earlier is not", () => {
    expect(pullWindow(plan(), START, clock)).toMatchObject({
      chargeable: true,
      period: 0,
      validFrom: START,
    });
    expect(chargePeriodOnChain(plan(), START, START + 1_000)).toBe(0);
    expect(pullWindow(plan(), START - 1, clock)).toMatchObject({
      chargeable: false,
      reason: "notStarted",
      chargeableFrom: START,
    });
    // The slot before `start`, forced: the script has none of it.
    expect(chargePeriodOnChain(plan(), START - 1_000, START)).toBeNull();
  });

  it("ends with the period: upper == period end is the last range granted", () => {
    const lastSlot = START + PERIOD - 1_000;
    const window = pullWindow(plan(), lastSlot + 999, clock);
    expect(window).toMatchObject({
      chargeable: true,
      period: 0,
      validFrom: lastSlot,
      validUntil: START + PERIOD,
    });
    // On the period end itself, which the script takes for an exclusive bound…
    expect(chargePeriodOnChain(plan(), lastSlot, START + PERIOD)).toBe(0);
    // …and only for an exclusive one (deviation D5): the builder leans on the
    // ledger handing Plutus V3 the upper bound as exclusive.
    expect(chargePeriodOnChain(plan(), lastSlot, START + PERIOD, true)).toBeNull();
    // One slot further is two periods, whichever closure.
    expect(chargePeriodOnChain(plan(), lastSlot, START + PERIOD + 1_000)).toBeNull();
    // The next instant is the next period, and never the one that closed.
    expect(pullWindow(plan(), START + PERIOD, clock)).toMatchObject({
      chargeable: true,
      period: 1,
      validFrom: START + PERIOD,
    });
    expect(pullWindow(plan({ lastPeriod: 1 }), START + PERIOD, clock)).toMatchObject({
      chargeable: false,
      reason: "alreadyCharged",
    });
  });

  it("stops at the end of the permission, on a slot start or inside a slot", () => {
    // `end` half-way through period 2, on a slot start.
    const end = START + 2 * PERIOD + PERIOD / 2;
    const ending = plan({ end });
    const window = pullWindow(ending, end - 1, clock);
    expect(window).toMatchObject({
      chargeable: true,
      period: 2,
      validFrom: end - 1_000,
      validUntil: end,
    });
    expect(chargePeriodOnChain(ending, end - 1_000, end)).toBe(2);
    expect(chargePeriodOnChain(ending, end - 1_000, end + 1_000)).toBeNull();
    expect(pullWindow(ending, end, clock)).toMatchObject({ chargeable: false, reason: "ended" });

    // `end` 400 ms into a slot: that slot cannot carry a charge, the one
    // before it can.
    const inside = plan({ end: end + 400 });
    expect(pullWindow(inside, end + 100, clock)).toMatchObject({
      chargeable: false,
      reason: "ended",
    });
    expect(pullWindow(inside, end - 1, clock)).toMatchObject({
      chargeable: true,
      validUntil: end,
    });
  });

  it("is written on the clock of its own network: on another one it is expired, or not valid yet", () => {
    const preprod = clockOf("preprod");
    const preview = clockOf("preview");
    const now = START + 90_000;
    const window = pullWindow(plan(), now, preprod);
    if (!window.chargeable) throw new Error("expected a chargeable window");
    // Both test networks have the network id 0 and the same addresses, so
    // nothing but the slot clock tells a transaction of one from the other.
    const slots = rangeTheScriptReads(preprod, window.validFrom, window.validUntil);
    // The same slot numbers, read on preview: months in the future.
    expect(preview.timeAt(slots.invalidBefore)).toBeGreaterThan(now + 86_400_000);
    // And a range written with preview's clock, read on preprod: long expired.
    const onPreview = rangeTheScriptReads(preview, window.validFrom, window.validUntil);
    expect(preprod.timeAt(onPreview.invalidHereafter)).toBeLessThan(now - 86_400_000);
  });
});

describe.runIf(hasBundledBlueprint())("audit · the compiled scripts at the edges of a period", () => {
  const PERIOD_MS = 60_000;
  /** Period 0 opens ten minutes after the account is made. */
  const START = T0 + 600_000;
  /** The plan ends half-way through period 2. */
  const END = START + 2 * PERIOD_MS + PERIOD_MS / 2;

  let builder: TxBuilder;
  let owner: Actor;
  let merchant: Actor;
  let token: Tusdm;
  let instance: AccountInstance;
  let walletUtxo: UTxO;
  let settingsUtxo: UTxO;

  const stateAt = (now: number): AccountState =>
    decodeAccountState(instance, { walletUtxo, settingsUtxo, now }, builder);

  /** The terms the merchant sold: the permission added below. */
  const sold = (): PullTerms => ({
    payee: merchant.address,
    asset: token,
    amount: 20n * ONE_TUSDM,
    periodMs: PERIOD_MS,
  });

  /** The charge `parts` describe, built with the scripts run. */
  const forced = (now: number, parts: Omit<PullParts, "index">) =>
    buildUnsigned(builder, pullParts(stateAt(now), { index: 0, ...parts }), payerOf(merchant));

  const refusedByPullPermissions = () => ({
    code: "EVALUATION_FAILED",
    message: expect.stringContaining(instance.pullPermissions.scriptHash),
  });

  beforeAll(async () => {
    builder = offlineBuilder();
    let team: Actor;
    [owner, merchant, team] = await Promise.all([newActor(), newActor(), newActor()]);
    token = tusdm(paymentKeyHash(team.address));

    const created = await buildCreateAccount(builder, {
      payer: payerOf(owner),
      applyDelayMs: 60_000,
      minPeriodMs: PERIOD_MS,
      maxPermissions: 3,
    });
    instance = created.instance;
    settle(created.launch, owner);
    settle(created.mint, owner);
    settingsUtxo = madeUtxo(created.launch, "settings");
    walletUtxo = madeUtxo(created.mint, "wallet");

    const minted = await buildMintTusdm(builder, {
      payer: payerOf(team),
      recipients: [{ address: owner.address, quantity: 500n * ONE_TUSDM }],
    });
    settle(minted, team, owner);
    const tokens = { [token.unit]: 100n * ONE_TUSDM };
    const deposit = await buildDeposit(builder, {
      state: stateAt(T0),
      payer: payerOf(owner),
      deposit: { lovelace: await lovelaceToDeposit(builder, stateAt(T0), tokens), ...tokens },
    });
    settle(deposit, owner);
    walletUtxo = madeUtxo(deposit, "wallet");

    const added = await buildAddPermission(builder, {
      state: stateAt(T0),
      payer: payerOf(owner),
      permission: {
        puller: paymentKeyHash(merchant.address),
        payee: merchant.address,
        asset: token,
        amount: 20n * ONE_TUSDM,
        periodMs: PERIOD_MS,
        start: START,
        end: END,
      },
    });
    settle(added, owner);
    walletUtxo = madeUtxo(added, "wallet");

    const proposed = await buildProposeMembers(builder, {
      state: stateAt(T0),
      payer: payerOf(owner),
      members: membersWith(stateAt(T0), paymentKeyHash(merchant.address)),
      ttlMs: 30_000,
    });
    settle(proposed, owner);
    settingsUtxo = madeUtxo(proposed, "settings");
    const applied = await buildApplyMembers(builder, {
      state: stateAt(proposed.applyAfter),
      payer: payerOf(owner),
    });
    settle(applied, owner);
    settingsUtxo = madeUtxo(applied, "settings");
    expect(proposed.applyAfter).toBeLessThan(START);
    expect(stateAt(START).permissions[0]).toMatchObject({
      start: START,
      end: END,
      pullerIsMember: true,
    });
  });

  it("refuse the slot before start, and accept the slot that begins on it", async () => {
    await expect(
      buildPull(builder, { state: stateAt(START - 1), payer: payerOf(merchant), expected: sold() }),
    ).rejects.toMatchObject({ code: "PERMISSION_NOT_STARTED" });
    await expect(
      forced(START - 1_000, { period: 0, validFrom: START - 1_000, validUntil: START + 10_000 }),
    ).rejects.toMatchObject(refusedByPullPermissions());

    const pull = await buildPull(builder, { state: stateAt(START), payer: payerOf(merchant), expected: sold() });
    expect(pull).toMatchObject({ period: 0, validFrom: START });
    expect(pull.built.validity).toMatchObject({ from: START, until: pull.validUntil });
  });

  it("accept a range that ends on the period end, and refuse one a slot longer", async () => {
    const lastSlot = START + PERIOD_MS - 1_000;
    const pull = await buildPull(builder, {
      state: stateAt(lastSlot + 500),
      payer: payerOf(merchant),
      expected: sold(),
    });
    expect(pull).toMatchObject({
      period: 0,
      validFrom: lastSlot,
      validUntil: START + PERIOD_MS,
    });
    // The same charge, one slot into the next period, under either name.
    const across = { validFrom: lastSlot, validUntil: START + PERIOD_MS + 1_000 };
    await expect(forced(lastSlot, { period: 0, ...across })).rejects.toMatchObject(
      refusedByPullPermissions(),
    );
    await expect(forced(lastSlot, { period: 1, ...across })).rejects.toMatchObject(
      refusedByPullPermissions(),
    );
  });

  it("refuse a period that the range does not lie in", async () => {
    // An honest range of period 1, recorded as period 0: period 1 could then
    // be charged again.
    const inPeriod1 = {
      validFrom: START + PERIOD_MS + 5_000,
      validUntil: START + PERIOD_MS + 35_000,
    };
    await expect(forced(inPeriod1.validFrom, { period: 1, ...inPeriod1 })).resolves.toMatchObject({
      requiredSigners: [paymentKeyHash(merchant.address)],
    });
    await expect(forced(inPeriod1.validFrom, { period: 0, ...inPeriod1 })).rejects.toMatchObject(
      refusedByPullPermissions(),
    );
    // And as a later one, which would skip the periods in between.
    await expect(forced(inPeriod1.validFrom, { period: 2, ...inPeriod1 })).rejects.toMatchObject(
      refusedByPullPermissions(),
    );
  });

  it("accept a range that ends on `end`, and refuse one a slot past it", async () => {
    const pull = await buildPull(builder, {
      state: stateAt(END - 1),
      payer: payerOf(merchant),
      expected: sold(),
    });
    expect(pull).toMatchObject({ period: 2, validFrom: END - 1_000, validUntil: END });
    await expect(
      forced(END - 1_000, { period: 2, validFrom: END - 1_000, validUntil: END + 1_000 }),
    ).rejects.toMatchObject(refusedByPullPermissions());
    await expect(
      buildPull(builder, { state: stateAt(END), payer: payerOf(merchant), expected: sold() }),
    ).rejects.toMatchObject({ code: "PERMISSION_ENDED" });
    // Period 2 would run on for half a minute, were it not for `end`.
    await expect(
      forced(END, { period: 2, validFrom: END, validUntil: END + 10_000 }),
    ).rejects.toMatchObject(refusedByPullPermissions());
  });
});
