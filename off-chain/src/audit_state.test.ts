import { type Data, mConStr, mConStr0, mConStr1, type UTxO } from "@meshsdk/core";
import {
  addressToData,
  settingsDatumToData,
  walletConfigToData,
  walletDatumToData,
} from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import { type AccountInstance, type AccountParams, instantiate } from "./account.js";
import { hasBundledBlueprint } from "./blueprint.js";
import { type Permission, permissionToData, toCbor } from "./codec.js";
import { type AccountState, chainTime, decodeAccountState, fetchAccountSnapshot } from "./state.js";
import { waitForTx } from "./wait.js";
import { MERCHANT_B, OWNER, PLAN_B, PLAN_C } from "./testing/fixtures.js";
import type { SlotClock } from "./time.js";

// Audit, area B (off-chain), reading an account. Regression tests: each one
// passes while the protection it names holds.
//
// What a provider answers is data somebody else wrote. These tests give the
// decoder data that is almost an account and check that it is refused, not
// read as something plausible: another wallet's datum, a permission with a
// field too many or of another type, a time too large to hold exactly.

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

const NOW = PLAN_B.start + 60_000;
const UNEXPECTED = expect.objectContaining({ code: "UNEXPECTED_DATUM" });

describe.runIf(hasBundledBlueprint())("audit · an account read from data somebody else wrote", () => {
  const instance: AccountInstance = instantiate(PARAMS, 0);
  const other: AccountInstance = instantiate(
    { ...PARAMS, walletSeed: { txHash: "00".repeat(32), outputIndex: 2 } },
    0,
  );

  /** A wallet UTxO of `of`, whose `pull_permissions` holds `state`. */
  const walletUtxo = (state: Data, of: AccountInstance = instance): UTxO => ({
    input: { txHash: "11".repeat(32), outputIndex: 0 },
    output: {
      address: of.wallet.address,
      amount: [
        { unit: "lovelace", quantity: "12000000" },
        { unit: of.wallet.unit, quantity: "1" },
      ],
      plutusData: toCbor(
        walletDatumToData({
          spenders: [{ scriptHash: of.pullPermissions.scriptHash, data: state }],
          depositors: [{ scriptHash: of.ownerDeposit.scriptHash, data: 0 }],
        }),
      ),
    },
  });

  const settingsUtxo = (datum: Data, of: AccountInstance = instance): UTxO => ({
    input: { txHash: "22".repeat(32), outputIndex: 0 },
    output: {
      address: of.settings.address,
      amount: [
        { unit: "lovelace", quantity: "2000000" },
        { unit: of.settings.unit, quantity: "1" },
      ],
      plutusData: toCbor(datum),
    },
  });
  const settingsOf = (members: string[], threshold: Data = 1): Data =>
    settingsDatumToData({
      current: mConStr0([members, threshold]),
      next: null,
      nextApply: null,
    });
  const honestSettings = settingsUtxo(settingsOf([OWNER, MERCHANT_B]));

  const read = (wallet: UTxO, settings: UTxO = honestSettings): AccountState =>
    decodeAccountState(instance, { walletUtxo: wallet, settingsUtxo: settings, now: NOW }, clock);

  /** The eight fields of a permission, as data, with some of them replaced. */
  const fields = (permission: Permission, change: Record<number, Data> = {}): Data[] => {
    const original: Data[] = [
      permission.puller,
      addressToData(permission.payee),
      [permission.asset.policyId, permission.asset.assetName],
      permission.amount,
      BigInt(permission.periodMs),
      BigInt(permission.start),
      permission.end === null ? mConStr1([]) : mConStr0([BigInt(permission.end)]),
      BigInt(permission.lastPeriod),
    ];
    return original.map((field, i) => change[i] ?? field);
  };

  it("reads what the encoders write, as the control of every refusal below", () => {
    const state = read(walletUtxo([mConStr0(fields(PLAN_B)), mConStr0(fields(PLAN_C))]));
    expect(state.permissions.map((p) => p.puller)).toEqual([PLAN_B.puller, PLAN_C.puller]);
    expect(state.permissions[0]).toMatchObject(PLAN_B);
    expect(state.permissions[1]).toMatchObject(PLAN_C);
    expect(toCbor(mConStr0(fields(PLAN_C)))).toBe(toCbor(permissionToData(PLAN_C)));
  });

  it("refuses the wallet of another account, whose scripts are not this account's", () => {
    // Same owner, same Settings, another wallet seed: every delegate differs.
    expect(other.pullPermissions.scriptHash).not.toBe(instance.pullPermissions.scriptHash);
    expect(other.ownerDeposit.scriptHash).not.toBe(instance.ownerDeposit.scriptHash);
    expect(() => read(walletUtxo([], other))).toThrowError(UNEXPECTED);
    // One script of the other account at a time, each with the data this
    // account's own script would hold there: nothing but the hash is wrong.
    const laidOut = (spender: AccountInstance, depositor: AccountInstance): UTxO => ({
      ...walletUtxo([]),
      output: {
        ...walletUtxo([]).output,
        plutusData: toCbor(
          walletDatumToData({
            spenders: [{ scriptHash: spender.pullPermissions.scriptHash, data: [] }],
            depositors: [{ scriptHash: depositor.ownerDeposit.scriptHash, data: 0 }],
          }),
        ),
      },
    });
    expect(read(laidOut(instance, instance)).permissions).toEqual([]);
    expect(() => read(laidOut(other, instance))).toThrowError(UNEXPECTED);
    expect(() => read(laidOut(instance, other))).toThrowError(UNEXPECTED);
    // The two scripts of this account in each other's place.
    const swapped: UTxO = walletUtxo([]);
    swapped.output.plutusData = toCbor(
      walletDatumToData({
        spenders: [{ scriptHash: instance.ownerDeposit.scriptHash, data: [] }],
        depositors: [{ scriptHash: instance.pullPermissions.scriptHash, data: 0 }],
      }),
    );
    expect(() => read(swapped)).toThrowError(UNEXPECTED);
  });

  it("refuses a state that is not a list of permissions", () => {
    for (const state of [
      0, // the marker of a stateless script
      new Map<Data, Data>(), // the empty map, which is not the empty list
      mConStr0([]),
      "",
    ] as Data[]) {
      expect(() => read(walletUtxo(state))).toThrowError(UNEXPECTED);
    }
  });

  it("refuses a permission with a field too few, too many, or under another constructor", () => {
    const eight = fields(PLAN_B);
    for (const entry of [
      mConStr0(eight.slice(0, 7)),
      mConStr0([...eight, 0n]),
      mConStr1(eight),
      mConStr(2, eight),
      eight, // a bare list
    ] as Data[]) {
      expect(() => read(walletUtxo([entry]))).toThrowError(UNEXPECTED);
    }
    // One bad entry is enough, wherever it stands.
    expect(() =>
      read(walletUtxo([mConStr0(eight), mConStr0(eight.slice(0, 7))])),
    ).toThrowError(UNEXPECTED);
  });

  it("refuses a field of another type than the validator's", () => {
    const wrong: Record<number, Data>[] = [
      { 0: 7n }, // puller: an integer
      { 1: "aa".repeat(28) }, // payee: a byte string
      { 2: [PLAN_B.asset.policyId] }, // asset: one element
      { 2: [PLAN_B.asset.policyId, PLAN_B.asset.assetName, ""] }, // asset: three
      { 2: mConStr0([PLAN_B.asset.policyId, PLAN_B.asset.assetName]) }, // asset: a constructor
      { 3: "14" }, // amount: bytes
      { 4: "ea60" }, // period: bytes
      { 5: mConStr0([1n]) }, // start: an Option
      { 6: 5n }, // end: a bare integer
      { 6: mConStr0([]) }, // end: Some of nothing
      { 6: mConStr1([5n]) }, // end: None of something
      { 6: mConStr(2, []) }, // end: a third constructor
      { 7: mConStr1([]) }, // last period: an Option
    ];
    for (const change of wrong) {
      expect(() => read(walletUtxo([mConStr0(fields(PLAN_B, change))]))).toThrowError(UNEXPECTED);
    }
  });

  it("refuses a payee that is not an address", () => {
    const address = (payment: Data, stake: Data): Data => mConStr0([payment, stake]);
    const key = mConStr0(["aa".repeat(28)]);
    const none = mConStr1([]);
    const wrong: Data[] = [
      address(mConStr0(["aa".repeat(27)]), none), // a credential of 27 bytes
      address(mConStr0(["aa".repeat(29)]), none),
      address(mConStr(2, ["aa".repeat(28)]), none), // a third kind of credential
      address(key, mConStr0([mConStr0([mConStr0(["bb".repeat(27)])])])), // a stake hash of 27 bytes
      address(key, mConStr(2, [])), // an Option with a third constructor
      mConStr0([key]), // no stake part at all
      mConStr1([key, none]),
    ];
    for (const payee of wrong) {
      expect(() => read(walletUtxo([mConStr0(fields(PLAN_B, { 1: payee }))]))).toThrowError(
        UNEXPECTED,
      );
    }
  });

  it("never rounds a time it cannot hold exactly, and keeps an amount of any size", () => {
    const beyond = 2n ** 53n + 1n;
    /** The account is refused, or the value read is the one the datum holds. */
    const exactOrRefused = (
      wallet: UTxO,
      pick: (permission: AccountState["permissions"][number]) => number | bigint | null,
    ): void => {
      let state: AccountState;
      try {
        state = read(wallet);
      } catch (error) {
        expect(error).toMatchObject({ code: "UNEXPECTED_DATUM" });
        return;
      }
      const value = pick(state.permissions[0]!);
      expect(value === null ? null : BigInt(value)).toBe(beyond);
    };
    exactOrRefused(walletUtxo([mConStr0(fields(PLAN_B, { 4: beyond }))]), (p) => p.periodMs);
    exactOrRefused(walletUtxo([mConStr0(fields(PLAN_B, { 5: beyond }))]), (p) => p.start);
    exactOrRefused(walletUtxo([mConStr0(fields(PLAN_B, { 7: beyond }))]), (p) => p.lastPeriod);
    exactOrRefused(
      walletUtxo([mConStr0(fields(PLAN_B, { 6: mConStr0([beyond]) }))]),
      (p) => p.end,
    );
    // An amount is a bigint from end to end: nothing is rounded.
    const huge = 2n ** 70n + 1n;
    const state = read(walletUtxo([mConStr0(fields(PLAN_B, { 3: huge }))]));
    expect(state.permissions[0]!.amount).toBe(huge);
    // And the data kept to be written back holds the same integer.
    const kept = state.permissionsJson[0]!;
    expect("fields" in kept ? kept.fields[3] : undefined).toEqual({ int: huge });
  });

  it("refuses a Settings that is not a wallet configuration", () => {
    const wallet = walletUtxo([]);
    const wrong: Data[] = [
      settingsOf([OWNER], "01"), // threshold: bytes
      settingsOf([OWNER], 2n ** 60n), // threshold: beyond a safe integer
      settingsDatumToData({ current: mConStr0([[7n], 1n]), next: null, nextApply: null }),
      settingsDatumToData({ current: mConStr0([[OWNER]]), next: null, nextApply: null }),
      settingsDatumToData({ current: mConStr1([[OWNER], 1n]), next: null, nextApply: null }),
      settingsDatumToData({ current: [OWNER], next: null, nextApply: null }),
      // A pending change that is not one.
      settingsDatumToData({
        current: walletConfigToData({ members: [OWNER], threshold: 1 }),
        next: 5n,
        nextApply: NOW,
      }),
      // Not a Settings datum at all: two fields.
      mConStr0([walletConfigToData({ members: [OWNER], threshold: 1 }), mConStr1([])]),
    ];
    for (const datum of wrong) {
      expect(() => read(wallet, settingsUtxo(datum))).toThrowError(UNEXPECTED);
    }
    // A time of apply beyond a safe integer.
    const late = mConStr0([
      walletConfigToData({ members: [OWNER], threshold: 1 }),
      mConStr0([walletConfigToData({ members: [OWNER, MERCHANT_B], threshold: 1 })]),
      mConStr0([2n ** 60n]),
    ]);
    expect(() => read(wallet, settingsUtxo(late))).toThrowError(UNEXPECTED);
  });

  it("says a puller is a member only when the list in force names it", () => {
    const wallet = walletUtxo([mConStr0(fields(PLAN_B))]);
    const pending = settingsUtxo(
      settingsDatumToData({
        current: walletConfigToData({ members: [OWNER], threshold: 1 }),
        next: walletConfigToData({ members: [OWNER, MERCHANT_B], threshold: 1 }),
        nextApply: NOW - 1,
      }),
    );
    // Proposed, and past its delay, is not applied.
    const state = read(wallet, pending);
    expect(state.members).toEqual([OWNER]);
    expect(state.permissions[0]!.pullerIsMember).toBe(false);
    expect(state.pendingMembers?.members).toEqual([OWNER, MERCHANT_B]);
    expect(read(wallet).permissions[0]!.pullerIsMember).toBe(true);
  });

  it("recovers readable permissions when allowUnreadablePermissions is set (OS-09)", () => {
    const wallet = walletUtxo([
      mConStr0(fields(PLAN_B)),
      mConStr0(fields(PLAN_C, { 6: mConStr0([2n ** 60n]) })),
    ]);
    expect(() => read(wallet)).toThrowError(UNEXPECTED);
    const lenient = decodeAccountState(
      instance,
      { walletUtxo: wallet, settingsUtxo: settingsUtxo(settingsOf([OWNER])), now: NOW },
      clock,
      undefined,
      { allowUnreadablePermissions: true },
    );
    expect(lenient.permissions).toHaveLength(1);
    expect(lenient.permissions[0]!.puller).toBe(MERCHANT_B);
    expect(lenient.unreadablePermissions).toEqual([
      { index: 1, reason: expect.stringContaining("safe integer") },
    ]);
  });

  it("refuses wallet or Settings UTxOs with wrong address or missing NFT (OS-17)", () => {
    const goodWallet = walletUtxo([mConStr0(fields(PLAN_B))]);
    const goodSettings = settingsUtxo(settingsOf([OWNER]));

    const wrongAddrWallet: UTxO = {
      ...goodWallet,
      output: { ...goodWallet.output, address: other.wallet.address },
    };
    expect(() => read(wrongAddrWallet, goodSettings)).toThrowError(UNEXPECTED);

    const noNftWallet: UTxO = {
      ...goodWallet,
      output: {
        ...goodWallet.output,
        amount: [{ unit: "lovelace", quantity: "12000000" }],
      },
    };
    expect(() => read(noNftWallet, goodSettings)).toThrowError(UNEXPECTED);

    const wrongAddrSettings: UTxO = {
      ...goodSettings,
      output: {
        ...goodSettings.output,
        address: "addr_test1wzzzway4v6fc5pt2xvkcq0qm8jzna7c3p7wdjcfmf5e4kuq5gqmcq",
      },
    };
    expect(() => read(goodWallet, wrongAddrSettings)).toThrowError(UNEXPECTED);

    const noNftSettings: UTxO = {
      ...goodSettings,
      output: {
        ...goodSettings.output,
        amount: [{ unit: "lovelace", quantity: "2000000" }],
      },
    };
    expect(() => read(goodWallet, noNftSettings)).toThrowError(UNEXPECTED);
  });
});

describe("audit · provider failures and waitForTx (OS-17, OS-21)", () => {
  it("rejects non-positive chainTime (OS-17)", async () => {
    for (const time of [0, -100, undefined]) {
      await expect(chainTime({ get: async () => ({ time }) } as never)).rejects.toThrow();
    }
  });

  it("propagates provider 500/429 errors from fetchAccountSnapshot instead of ACCOUNT_NOT_FOUND (OS-17)", async () => {
    const fetcher = {
      fetchAddressUTxOs: async () => [],
      get: async (url: string) => {
        if (url === "blocks/latest") return { time: 1700000000 };
        throw Object.assign(new Error("429 Too Many Requests"), { status: 429 });
      },
    };
    const fakeInstance = {
      wallet: { address: "addr_test1w...", unit: "aa".repeat(28) + "4f" },
      settings: { address: "addr_test1w...", unit: "bb".repeat(28) + "53" },
    } as never;
    await expect(fetchAccountSnapshot(fetcher as never, fakeInstance)).rejects.toThrow(/429/);
  });

  it("passes asset filter to fetchAddressUTxOs and fails fast on 401/403 (OS-17, OS-21)", async () => {
    const calls: unknown[][] = [];
    await waitForTx(
      {
        fetchUTxOs: async () => [{ input: { txHash: "aa".repeat(32), outputIndex: 0 }, output: { address: "a", amount: [] } }],
        fetchAddressUTxOs: async (...args: unknown[]) => {
          calls.push(args);
          return [{ input: { txHash: "aa".repeat(32), outputIndex: 0 }, output: { address: "a", amount: [] } }];
        },
      } as never,
      "aa".repeat(32),
      { address: "addr_test1w...", asset: "unit123" },
      1000,
      10,
    );
    expect(calls).toEqual([["addr_test1w...", "unit123"]]);

    await expect(
      waitForTx(
        {
          fetchUTxOs: async () => {
            throw Object.assign(new Error("403 Forbidden"), { status: 403 });
          },
          fetchAddressUTxOs: async () => [],
        },
        "aa".repeat(32),
        undefined,
        5000,
        10,
      ),
    ).rejects.toThrow(/403/);
  });
});
