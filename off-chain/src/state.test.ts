import type { Data, UTxO } from "@meshsdk/core";
import {
  settingsDatumToData,
  walletConfigToData,
  walletDatumToData,
} from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import { type AccountInstance, type AccountParams, instantiate } from "./account.js";
import { hasBundledBlueprint } from "./blueprint.js";
import { permissionsToData, toCbor } from "./codec.js";
import { decodeAccountState } from "./state.js";
import {
  MERCHANT_B,
  MERCHANT_C,
  OWNER,
  PLAN_B,
  PLAN_C,
  PLAN_D,
  TUSDM_NAME,
  TUSDM_POLICY,
} from "./testing/fixtures.js";
import type { SlotClock } from "./time.js";

// Decoding an account is pure: two UTxOs and a time in, the state out.

const clock: SlotClock = {
  slotAt: (time, round = "down") => (round === "up" ? Math.ceil : Math.floor)(time / 1000),
  timeAt: (slot) => slot * 1000,
};

const PARAMS: AccountParams = {
  owner: OWNER,
  settingsSeed: { txHash: "00".repeat(32), outputIndex: 0 },
  applyDelayMs: 60_000,
  walletSeed: { txHash: "00".repeat(32), outputIndex: 1 },
  minPeriodMs: 60_000,
  maxPermissions: 10,
};

const TUSDM = TUSDM_POLICY + TUSDM_NAME;

describe.runIf(hasBundledBlueprint())("decodeAccountState", () => {
  const instance: AccountInstance = instantiate(PARAMS, 0);

  /** A wallet UTxO as a provider returns it. */
  function walletUtxo(
    spenders: { scriptHash: string; data: Data }[],
    depositors: { scriptHash: string; data: Data }[] = [
      { scriptHash: instance.ownerDeposit.scriptHash, data: 0 },
    ],
  ): UTxO {
    return {
      input: { txHash: "11".repeat(32), outputIndex: 0 },
      output: {
        address: instance.wallet.address,
        amount: [
          { unit: "lovelace", quantity: "12000000" },
          { unit: instance.wallet.unit, quantity: "1" },
          { unit: TUSDM, quantity: "100000000" },
        ],
        plutusData: toCbor(walletDatumToData({ spenders, depositors })),
      },
    };
  }

  const holding = (permissions = [PLAN_B, PLAN_C, PLAN_D]) =>
    walletUtxo([
      {
        scriptHash: instance.pullPermissions.scriptHash,
        data: permissionsToData(permissions),
      },
    ]);

  function settingsUtxo(
    members: string[],
    pending?: { members: string[]; applyAfter: number },
  ): UTxO {
    return {
      input: { txHash: "22".repeat(32), outputIndex: 0 },
      output: {
        address: instance.settings.address,
        amount: [
          { unit: "lovelace", quantity: "2000000" },
          { unit: instance.settings.unit, quantity: "1" },
        ],
        plutusData: toCbor(
          settingsDatumToData({
            current: walletConfigToData({ members, threshold: 1 }),
            next: pending
              ? walletConfigToData({ members: pending.members, threshold: 1 })
              : null,
            nextApply: pending?.applyAfter ?? null,
          }),
        ),
      },
    };
  }

  // One minute into period 0 of plans B and D; plan C starts 4 minutes later.
  const now = PLAN_B.start + 60_000;

  it("reads the balance, without counting the wallet's own NFT as a token", () => {
    const state = decodeAccountState(
      instance,
      { walletUtxo: holding(), settingsUtxo: settingsUtxo([OWNER]), now },
      clock,
    );
    expect(state.lovelace).toBe(12_000_000n);
    expect(state.tokens).toEqual({ [TUSDM]: 100_000_000n });
    expect(state.value[instance.wallet.unit]).toBe(1n);
  });

  it("reads the permissions in order, each with its index", () => {
    const state = decodeAccountState(
      instance,
      { walletUtxo: holding(), settingsUtxo: settingsUtxo([OWNER]), now },
      clock,
    );
    expect(state.permissions.map(({ index, puller }) => [index, puller])).toEqual([
      [0, MERCHANT_B],
      [1, MERCHANT_C],
      [2, MERCHANT_B],
    ]);
    expect(state.permissions[0]).toMatchObject(PLAN_B);
    expect(state.permissionsJson).toHaveLength(3);
  });

  it("says which period of each permission can be charged next", () => {
    const state = decodeAccountState(
      instance,
      { walletUtxo: holding(), settingsUtxo: settingsUtxo([OWNER]), now },
      clock,
    );
    const [b, c, d] = state.permissions;
    // B: never charged, in period 0.
    expect(b!.charge).toMatchObject({ chargeable: true, period: 0, validFrom: now });
    // C: starts later, and was charged up to period 7.
    expect(c!.charge).toEqual({
      chargeable: false,
      reason: "notStarted",
      nextPeriod: 8,
      chargeableFrom: PLAN_C.start + 8 * PLAN_C.periodMs,
    });
    // D: charged up to period 1000.
    expect(d!.charge).toMatchObject({
      chargeable: false,
      reason: "alreadyCharged",
      nextPeriod: 1001,
    });
  });

  it("says whether each puller is a member of the wallet", () => {
    const state = decodeAccountState(
      instance,
      { walletUtxo: holding(), settingsUtxo: settingsUtxo([OWNER, MERCHANT_C]), now },
      clock,
    );
    expect(state.members).toEqual([OWNER, MERCHANT_C]);
    expect(state.threshold).toBe(1);
    expect(state.permissions.map((p) => p.pullerIsMember)).toEqual([false, true, false]);
  });

  it("reads a pending change of members", () => {
    const applyAfter = now + 90_000;
    const state = decodeAccountState(
      instance,
      {
        walletUtxo: holding([]),
        settingsUtxo: settingsUtxo([OWNER], { members: [OWNER, MERCHANT_B], applyAfter }),
        now,
      },
      clock,
    );
    expect(state.permissions).toEqual([]);
    expect(state.pendingMembers).toEqual({
      members: [OWNER, MERCHANT_B],
      threshold: 1,
      applyAfter,
    });
  });

  it("refuses a wallet that is not laid out as OneSign mints it", () => {
    const settings = settingsUtxo([OWNER]);
    const unexpected = expect.objectContaining({ code: "UNEXPECTED_DATUM" });
    const own = { scriptHash: instance.pullPermissions.scriptHash, data: [] };
    const other = { scriptHash: "ee".repeat(28), data: 0 };

    // Another spender next to ours, ours missing, or another depositor.
    for (const wallet of [
      walletUtxo([own, other]),
      walletUtxo([other]),
      walletUtxo([]),
      walletUtxo([own], [other]),
      walletUtxo([own], []),
    ]) {
      expect(() =>
        decodeAccountState(instance, { walletUtxo: wallet, settingsUtxo: settings, now }, clock),
      ).toThrowError(unexpected);
    }
  });

  it("refuses a UTxO without an inline datum", () => {
    const wallet = holding();
    const bare: UTxO = { ...wallet, output: { ...wallet.output, plutusData: undefined } };
    expect(() =>
      decodeAccountState(
        instance,
        { walletUtxo: bare, settingsUtxo: settingsUtxo([OWNER]), now },
        clock,
      ),
    ).toThrowError(expect.objectContaining({ code: "UNEXPECTED_DATUM" }));
  });
});
