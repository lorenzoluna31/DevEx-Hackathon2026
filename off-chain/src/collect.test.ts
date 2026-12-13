import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  type AccountState,
  buildDeposit,
  buildPull,
  isOneSignError,
  lovelaceToDeposit,
  ONE_TUSDM,
  paymentKeyHash,
  periodEnd,
  periodStart,
  type PermissionState,
  type PullTerms,
} from "./index.js";
import {
  chargePeriod,
  collect,
  type Collector,
  decideCollect,
  describeOutcome,
  exitCodeOf,
  isSpentInput,
  isTransient,
  maskSecrets,
} from "./collect.js";
import { holding, payerOf } from "./testing/offline.js";
import {
  SCENE_AMOUNT,
  SCENE_PERIOD_MS,
  type SubscribedScene,
  subscribedScene,
} from "./testing/scene.js";

// The collector (`just collect`, .github/workflows/collector.yml): what one
// run decides from the account, and what it does when it charges, when two
// charges meet, and when the network fails. The chain is the in-memory one of
// ./testing/scene.ts: merchant B subscribed to 20 tUSDM every 60 seconds,
// 100 tUSDM in the wallet. A charge "lands" the moment it is submitted.

/** The node's refusal of a transaction whose input another one spent first. */
const SPENT = new Error(
  "ConwayUtxowFailure (UtxoFailure (BadInputsUTxO (fromList [TxIn (TxId {unTxId = " +
    'SafeHash "' + "ab".repeat(32) + '"}) (TxIx {unTxIx = 0})])))',
);
/** The node's refusal of a transaction that reached it out of its range. */
const LATE = new Error(
  "ConwayUtxowFailure (UtxoFailure (OutsideValidityIntervalUTxO (ValidityInterval " +
    "{invalidBefore = SJust (SlotNo 1), invalidHereafter = SJust (SlotNo 2)}) (SlotNo 3)))",
);

const soldBy = (scene: SubscribedScene): PullTerms => ({
  payee: scene.merchant.address,
  asset: scene.token,
  amount: SCENE_AMOUNT,
  periodMs: SCENE_PERIOD_MS,
});

const withPermission = (state: AccountState, change: Partial<PermissionState>): AccountState => ({
  ...state,
  permissions: state.permissions.map((p, i) => (i === 0 ? { ...p, ...change } : p)),
});

type Probe = Collector & { submitted: string[]; waitedFor: number[]; slept: number[] };

/**
 * A collector on the scene's chain: what it submits lands at once, and its
 * local clock is the chain's unless a test says otherwise.
 */
function collectorOn(scene: SubscribedScene, change: Partial<Collector> = {}): Probe {
  const submitted: string[] = [];
  const waitedFor: number[] = [];
  const slept: number[] = [];
  const collector: Collector = {
    builder: scene.builder,
    puller: paymentKeyHash(scene.merchant.address),
    terms: soldBy(scene),
    minWindowMs: 5_000,
    readState: async () => scene.state(),
    payer: async () => payerOf(scene.merchant),
    submit: async (tx) => {
      scene.landWallet(tx, scene.merchant);
      submitted.push(tx.txHash);
      return tx.txHash;
    },
    confirm: async () => {},
    untilChain: async (time) => {
      waitedFor.push(time);
      scene.chain.now = Math.max(scene.chain.now, time);
    },
    now: () => scene.chain.now,
    sleep: async (ms) => {
      slept.push(ms);
    },
    ...change,
  };
  return Object.assign(collector, { submitted, waitedFor, slept });
}

describe("what the collector decides from the account", () => {
  let scene: SubscribedScene;
  let state: AccountState;
  let input: Parameters<typeof decideCollect>[1];
  let first: PermissionState;
  const at = (period: number, offsetMs = 10_000) => periodStart(first, period) + offsetMs;

  beforeAll(async () => {
    scene = await subscribedScene();
    first = scene.state().permissions[0]!;
    state = { ...scene.state(), now: at(3) };
    input = {
      puller: paymentKeyHash(scene.merchant.address),
      terms: soldBy(scene),
      clock: scene.builder,
      now: at(3),
      minWindowMs: 5_000,
    };
  }, 60_000);

  it("charges a period that is open, was not charged, and the wallet can pay", () => {
    expect(decideCollect(state, input)).toMatchObject({
      kind: "charge",
      period: 3,
      opensAt: periodStart(first, 3),
      chainBehind: false,
    });
  });

  it("once the period is charged, says when the next one opens", () => {
    const charged = withPermission(state, { lastPeriod: 3 });
    expect(decideCollect(charged, input)).toMatchObject({
      kind: "wait",
      reason: "alreadyCharged",
      nextPeriod: 4,
      chargeableFrom: periodStart(first, 4),
    });
  });

  it("before period 0, says when it opens", () => {
    const start = at(9, 0);
    const later = withPermission(state, { start, lastPeriod: -1 });
    expect(decideCollect(later, input)).toMatchObject({
      kind: "wait",
      reason: "notStarted",
      nextPeriod: 0,
      chargeableFrom: start,
    });
  });

  it("never charges a period that is over by the local clock, or about to be", () => {
    // The chain's latest block is in period 3; the local clock is 2 s from its end.
    const ending = decideCollect(state, { ...input, now: periodEnd(first, 3) - 2_000 });
    expect(ending).toMatchObject({ kind: "wait", reason: "periodEnding", nextPeriod: 4 });
    // The local clock is in period 4: period 3 is over, and 4 is the one to charge,
    // once the chain has a block in it.
    const over = decideCollect(state, { ...input, now: at(4, 1_000) });
    expect(over).toMatchObject({ kind: "charge", period: 4, chainBehind: true });
  });

  it("says the balance is too low when the wallet holds less than the amount", () => {
    const poor = { ...state, tokens: { [scene.token.unit]: 5n * ONE_TUSDM } };
    expect(decideCollect(poor, input)).toMatchObject({
      kind: "lowBalance",
      period: 3,
      balance: 5n * ONE_TUSDM,
    });
    // Nothing due: that comes first.
    const poorCharged = withPermission(poor, { lastPeriod: 3 });
    expect(decideCollect(poorCharged, input).kind).toBe("wait");
  });

  it("stops when the permission is gone, is not the one sold, or its merchant is no member", () => {
    const gone = decideCollect(state, { ...input, puller: "ab".repeat(28) });
    expect(gone).toMatchObject({ kind: "stop", reason: "noPermission" });
    const other = decideCollect(state, {
      ...input,
      terms: { ...input.terms, amount: SCENE_AMOUNT + 1n },
    });
    expect(other).toMatchObject({ kind: "stop", reason: "termsMismatch" });
    const outside = decideCollect(withPermission(state, { pullerIsMember: false }), input);
    expect(outside).toMatchObject({ kind: "stop", reason: "notMember" });

    // A stop is the only outcome that fails the run.
    expect(exitCodeOf(gone as never)).toBe(1);
    expect(exitCodeOf(decideCollect(withPermission(state, { lastPeriod: 3 }), input) as never)).toBe(0);
  });
});

describe("a run of the collector", () => {
  let scene: SubscribedScene;
  let unit: string;
  const periodAt = (period: number, offsetMs = 10_000) =>
    periodStart(scene.state().permissions[0]!, period) + offsetMs;

  beforeEach(async () => {
    scene = await subscribedScene();
    unit = scene.token.unit;
  }, 60_000);

  it("charges the current period once; a second run in the same period does nothing", async () => {
    scene.chain.now = periodAt(2);
    const before = scene.state().tokens[unit]!;
    const collector = collectorOn(scene);

    const first = await collect(collector);
    expect(first).toMatchObject({ kind: "charged", period: 2, amount: SCENE_AMOUNT });
    expect(collector.submitted).toEqual([(first as { txHash: string }).txHash]);
    expect(scene.state().tokens[unit]).toBe(before - SCENE_AMOUNT);
    expect(scene.state().permissions[0]!.lastPeriod).toBe(2);

    scene.chain.now = periodAt(2, 40_000);
    const second = await collect(collector);
    expect(second).toMatchObject({
      kind: "wait",
      reason: "alreadyCharged",
      nextPeriod: 3,
      chargeableFrom: periodAt(3, 0),
    });
    expect(collector.submitted).toHaveLength(1);
    expect(exitCodeOf(second)).toBe(0);
  });

  it("charges the period the later clock is in, once the chain has a block in it", async () => {
    // The latest block is 50 s into period 2, which was never charged; the
    // local clock is 3 s into period 3. Period 2 is over: it is not charged.
    scene.chain.now = periodAt(2, 50_000);
    const collector = collectorOn(scene, { now: () => Math.max(scene.chain.now, periodAt(3, 3_000)) });

    const outcome = await collect(collector);
    expect(collector.waitedFor).toEqual([periodAt(3, 0)]);
    expect(outcome).toMatchObject({ kind: "charged", period: 3 });
    expect(collector.submitted).toHaveLength(1);
  });

  it("detects a charge of the same period that another transaction made first", async () => {
    scene.chain.now = periodAt(2);
    const before = scene.state().tokens[unit]!;
    const collector = collectorOn(scene, {
      // Another run's charge lands first, and the node refuses this one: the
      // wallet UTxO it spends is gone.
      submit: async () => {
        const rival = await buildPull(scene.builder, {
          state: scene.state(),
          payer: payerOf(scene.merchant),
          expected: soldBy(scene),
        });
        scene.landWallet(rival, scene.merchant);
        throw SPENT;
      },
    });

    const outcome = await collect(collector);
    expect(outcome).toEqual({ kind: "chargedElsewhere", period: 2 });
    expect(exitCodeOf(outcome)).toBe(0);
    // Charged once, by the other transaction.
    expect(scene.state().tokens[unit]).toBe(before - SCENE_AMOUNT);
  });

  it("builds the charge again, once, when the wallet moved for another reason", async () => {
    scene.chain.now = periodAt(2);
    let calls = 0;
    const collector = collectorOn(scene);
    const land = collector.submit;
    collector.submit = async (tx) => {
      calls += 1;
      if (calls > 1) return land(tx);
      // The owner deposits while the charge is on its way: the charge spent
      // the wallet UTxO the deposit took first.
      const tokens = { [unit]: 10n * ONE_TUSDM };
      const deposit = await buildDeposit(scene.builder, {
        state: scene.state(),
        payer: payerOf(scene.owner),
        deposit: { lovelace: await lovelaceToDeposit(scene.builder, scene.state(), tokens), ...tokens },
      });
      scene.landWallet(deposit, scene.owner);
      throw SPENT;
    };

    const outcome = await collect(collector);
    expect(calls).toBe(2);
    expect(outcome).toMatchObject({ kind: "charged", period: 2 });
    expect(holding(scene.merchant, unit)).toBe(SCENE_AMOUNT);
  });

  it("retries a network error once, after a wait, and throws a second one", async () => {
    scene.chain.now = periodAt(2);
    let reads = 0;
    const flaky = collectorOn(scene, {
      readState: async () => {
        reads += 1;
        if (reads === 1) throw new TypeError("fetch failed");
        return scene.state();
      },
    });
    expect(await collect(flaky)).toMatchObject({ kind: "charged", period: 2 });
    expect(flaky.slept).toEqual([20_000]);

    const down = collectorOn(scene, {
      readState: async () => {
        throw new TypeError("fetch failed");
      },
    });
    await expect(collect(down)).rejects.toThrow("fetch failed");
    expect(down.slept).toEqual([20_000]);
  });

  it("throws a refusal that is not about a spent input, after one look, with no retry", async () => {
    scene.chain.now = periodAt(2);
    let reads = 0;
    const collector = collectorOn(scene, {
      readState: async () => {
        reads += 1;
        return scene.state();
      },
      submit: async () => {
        throw LATE;
      },
    });
    await expect(collect(collector)).rejects.toBe(LATE);
    expect(reads).toBe(2);
    expect(collector.slept).toEqual([]);
  });

  it("says the balance is too low, and submits nothing", async () => {
    scene.chain.now = periodAt(2);
    const collector = collectorOn(scene, {
      readState: async () => ({ ...scene.state(), tokens: { [unit]: ONE_TUSDM } }),
    });
    const outcome = await collect(collector);
    expect(outcome).toMatchObject({ kind: "lowBalance", balance: ONE_TUSDM, period: 2 });
    expect(collector.submitted).toEqual([]);
    expect(exitCodeOf(outcome)).toBe(0);
  });

  it("charges through the same chargePeriod as `just pull`, which refuses other terms first", async () => {
    scene.chain.now = periodAt(2);
    const collector = collectorOn(scene, { terms: { ...soldBy(scene), periodMs: 120_000 } });
    const refused = await chargePeriod(collector, scene.state()).catch((error: unknown) => error);
    expect(isOneSignError(refused, "TERMS_MISMATCH")).toBe(true);
    expect(collector.submitted).toEqual([]);

    const seen: string[] = [];
    const { tx, txHash } = await chargePeriod(collectorOn(scene), scene.state(), {
      onBuilt: (built) => seen.push(`built ${built.period}`),
      onSubmitted: (hash) => seen.push(`submitted ${hash}`),
    });
    expect(tx.period).toBe(2);
    expect(seen).toEqual(["built 2", `submitted ${txHash}`]);
  });
});

describe("what a run prints", () => {
  const tusdm = (quantity: bigint) => `${quantity / ONE_TUSDM} tUSDM`;
  const explorer = (txHash: string) => `https://preprod.cexplorer.io/tx/${txHash}`;

  it("says until when nothing is due, and where a charge can be seen", () => {
    expect(
      describeOutcome(
        {
          kind: "wait",
          reason: "alreadyCharged",
          nextPeriod: 653,
          chargeableFrom: Date.UTC(2026, 11, 13, 9, 35),
          permission: {} as PermissionState,
        },
        tusdm,
        explorer,
      ),
    ).toEqual(["nothing due until 2026-12-13T09:35:00.000Z (period 653; period 652 is charged)."]);
    const hash = "cd".repeat(32);
    expect(
      describeOutcome({ kind: "charged", period: 652, amount: SCENE_AMOUNT, txHash: hash }, tusdm, explorer),
    ).toEqual([
      "Charged period 652: 20 tUSDM.",
      `  tx: ${hash}`,
      `  https://preprod.cexplorer.io/tx/${hash}`,
    ]);
    expect(
      describeOutcome(
        {
          kind: "lowBalance",
          period: 652,
          balance: 5n * ONE_TUSDM,
          permission: { amount: SCENE_AMOUNT } as PermissionState,
        },
        tusdm,
        explorer,
      )[0],
    ).toMatch(/^balance too low: the wallet holds 5 tUSDM, and period 652 is 20 tUSDM/);
  });

  it("never shows a key or a mnemonic, whole or in part", () => {
    const key = "dmtr_utxorpc1qwertyuiopasdfghjklzxcvbnm1234";
    const words = Array.from({ length: 24 }, (_, i) => `word${i}`);
    const text =
      `request to https://${key}.cardano-preprod.blockfrost-m1.demeter.run/api/v0/txs failed; ` +
      `key=${key}; ${words.join(" ")}; spaced:\n${words.join("  ")}`;
    const masked = maskSecrets(text, [key, words.join(" ")]);
    expect(masked).not.toContain(key);
    expect(masked).not.toContain(key.slice(5, 15));
    expect(masked).not.toMatch(/word\d+ word\d+/);
    expect(masked).not.toMatch(/word\d+\s+word\d+/);
    expect(masked).toContain("https://<secret>.cardano-preprod.blockfrost-m1.demeter.run/api/v0/txs");
    // A key the caller did not name is still caught by its shape.
    expect(maskSecrets("https://abc123XYZ.cardano-preview.blockfrost-m1.demeter.run", [])).toBe(
      "https://<key>.cardano-preview.blockfrost-m1.demeter.run",
    );
    expect(maskSecrets("id preprodABCDEFGHIJKLMNOPQRSTUVWXYZ012345", [])).toBe("id preprod<key>");
  });

  it("tells a spent input and a network error apart", () => {
    expect(isSpentInput(SPENT)).toBe(true);
    // How a node's mempool says it when the rival charge is still waiting
    // there: the words the devnet answered the losing run of two at once.
    const inMempool = new Error(
      'ConwayMempoolFailure "All inputs are spent. Transaction has probably already been included"',
    );
    expect(isSpentInput(inMempool)).toBe(true);
    expect(isTransient(inMempool)).toBe(false);
    expect(isSpentInput(LATE)).toBe(false);
    expect(isTransient(SPENT)).toBe(false);
    expect(isTransient(new TypeError("fetch failed"))).toBe(true);
  });
});
