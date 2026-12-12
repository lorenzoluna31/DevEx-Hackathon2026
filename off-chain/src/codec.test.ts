import { deserializeDatum, pubKeyAddress, scriptAddress, serializeAddressObj } from "@meshsdk/core";
import {
  settingsDatumToData,
  walletConfigToData,
  walletDatumToData,
} from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import {
  addPermissionRedeemer,
  assetOf,
  assertPaymentAddress,
  decodeSettingsDatum,
  decodeWalletDatum,
  isAssetNameHex,
  isHash28Hex,
  outputReferenceToData,
  ownerSpendRedeemer,
  permissionFromJson,
  permissionsFromJson,
  permissionsToData,
  permissionToData,
  type PlutusJson,
  plutusJsonToData,
  pullRedeemer,
  revokeRedeemer,
  toCbor,
  unitOf,
  withLastPeriod,
} from "./codec.js";
import { isOneSignError } from "./errors.js";
import {
  AIKEN_CBOR,
  MERCHANT_B,
  OWNER,
  OWNER_DEPOSIT_HASH,
  PLAN_B,
  PLAN_C,
  PLAN_D,
  PULL_PERMISSIONS_HASH,
  TUSDM_NAME,
  TUSDM_POLICY,
} from "./testing/fixtures.js";

// The encoders must produce the very bytes Aiken serialises the same values
// to. `AIKEN_CBOR` holds those bytes, pinned on the on-chain side by
// `on-chain/lib/onesign/encoding.test.ak`.

describe("the state of pull_permissions is encoded as Aiken encodes it", () => {
  it("the empty state is the empty list, CBOR 80", () => {
    expect(toCbor(permissionsToData([]))).toBe(AIKEN_CBOR.emptyState);
  });

  it("a permission never charged and without an end", () => {
    expect(toCbor(permissionToData(PLAN_B))).toBe(AIKEN_CBOR.planB);
  });

  it("a permission with an end, a script payee, a stake key and an empty asset name", () => {
    expect(toCbor(permissionToData(PLAN_C))).toBe(AIKEN_CBOR.planC);
  });

  it("a permission whose payee has a script stake credential", () => {
    expect(toCbor(permissionToData(PLAN_D))).toBe(AIKEN_CBOR.planD);
  });

  it("a state of one permission", () => {
    expect(toCbor(permissionsToData([PLAN_B]))).toBe(AIKEN_CBOR.stateB);
  });

  it("a state of three permissions, in order", () => {
    expect(toCbor(permissionsToData([PLAN_B, PLAN_C, PLAN_D]))).toBe(AIKEN_CBOR.stateBCD);
  });
});

describe("the withdraw redeemers are encoded as Aiken encodes them", () => {
  it("OwnerSpend is Constr 0 [], the redeemer the library's builders send", () => {
    expect(toCbor(ownerSpendRedeemer())).toBe(AIKEN_CBOR.ownerSpend);
  });

  it("Pull { index } is Constr 1 [index]", () => {
    expect(toCbor(pullRedeemer(0))).toBe(AIKEN_CBOR.pull0);
    expect(toCbor(pullRedeemer(9))).toBe(AIKEN_CBOR.pull9);
  });

  it("AddPermission is Constr 2 []", () => {
    expect(toCbor(addPermissionRedeemer())).toBe(AIKEN_CBOR.addPermission);
  });

  it("Revoke { index } is Constr 3 [index]", () => {
    expect(toCbor(revokeRedeemer(1))).toBe(AIKEN_CBOR.revoke1);
  });
});

describe("the data around the state is encoded as Aiken encodes it", () => {
  it("the wallet reference that tags a payment", () => {
    const walletRef = { txHash: "11".repeat(32), outputIndex: 3 };
    expect(toCbor(outputReferenceToData(walletRef))).toBe(AIKEN_CBOR.walletReference);
  });

  it("the wallet datum at mint: no permissions, owner_deposit with its marker", () => {
    const datum = walletDatumToData({
      spenders: [{ scriptHash: PULL_PERMISSIONS_HASH, data: permissionsToData([]) }],
      depositors: [{ scriptHash: OWNER_DEPOSIT_HASH, data: 0 }],
    });
    expect(toCbor(datum)).toBe(AIKEN_CBOR.walletDatumAtMint);
  });

  it("the wallet datum holding a permission", () => {
    const datum = walletDatumToData({
      spenders: [{ scriptHash: PULL_PERMISSIONS_HASH, data: permissionsToData([PLAN_B]) }],
      depositors: [{ scriptHash: OWNER_DEPOSIT_HASH, data: 0 }],
    });
    expect(toCbor(datum)).toBe(AIKEN_CBOR.walletDatumWithPlanB);
  });

  it("the wallet configuration kept in the Settings", () => {
    const config = walletConfigToData({ members: [OWNER, MERCHANT_B], threshold: 1 });
    expect(toCbor(config)).toBe(AIKEN_CBOR.walletConfig);
  });
});

describe("the state is decoded back to what was encoded", () => {
  it.each([
    ["plan B", PLAN_B, AIKEN_CBOR.planB],
    ["plan C", PLAN_C, AIKEN_CBOR.planC],
    ["plan D", PLAN_D, AIKEN_CBOR.planD],
  ])("reads %s from Aiken's bytes", (_name, plan, cbor) => {
    expect(permissionFromJson(deserializeDatum<PlutusJson>(cbor), 0)).toEqual(plan);
  });

  it("reads a list of permissions in order", () => {
    const json = deserializeDatum<PlutusJson>(AIKEN_CBOR.stateBCD);
    expect(permissionsFromJson(json, 0)).toEqual([PLAN_B, PLAN_C, PLAN_D]);
  });

  it("reads the empty list", () => {
    const json = deserializeDatum<PlutusJson>(AIKEN_CBOR.emptyState);
    expect(permissionsFromJson(json, 0)).toEqual([]);
  });

  it("gives the payee the address prefix of the network asked for", () => {
    const json = deserializeDatum<PlutusJson>(AIKEN_CBOR.planB);
    expect(permissionFromJson(json, 0).payee).toMatch(/^addr_test1/);
    expect(permissionFromJson(json, 1).payee).toMatch(/^addr1/);
  });

  it("refuses data that is not a permission", () => {
    const notAPermission = deserializeDatum<PlutusJson>(AIKEN_CBOR.walletConfig);
    expect(() => permissionFromJson(notAPermission, 0)).toThrowError(
      expect.objectContaining({ code: "UNEXPECTED_DATUM" }),
    );
  });
});

describe("data read from the chain is written back unchanged", () => {
  it.each(Object.entries(AIKEN_CBOR))("%s survives a round trip", (_name, cbor) => {
    expect(toCbor(plutusJsonToData(deserializeDatum<PlutusJson>(cbor)))).toBe(cbor);
  });

  it("keeps integers too large for a JavaScript number, and empty byte strings", () => {
    const large: PlutusJson = {
      constructor: 0,
      fields: [{ int: 2n ** 70n }, { int: -(2n ** 62n) }, { bytes: "" }],
    };
    const cbor = toCbor(plutusJsonToData(large));
    const read = deserializeDatum<PlutusJson>(cbor);
    expect(read).toEqual({
      constructor: 0n,
      fields: [{ int: 2n ** 70n }, { int: -(2n ** 62n) }, { bytes: "" }],
    });
    expect(toCbor(plutusJsonToData(read))).toBe(cbor);
  });

  it("records a charge by changing the last period and nothing else", () => {
    const json = deserializeDatum<PlutusJson>(AIKEN_CBOR.planD);
    const charged = toCbor(plutusJsonToData(withLastPeriod(json, 1001)));
    expect(charged).toBe(toCbor(permissionToData({ ...PLAN_D, lastPeriod: 1001 })));
    // The first charge of a plan: -1 becomes 0.
    const first = withLastPeriod(deserializeDatum<PlutusJson>(AIKEN_CBOR.planB), 0);
    expect(toCbor(plutusJsonToData(first))).toBe(
      toCbor(permissionToData({ ...PLAN_B, lastPeriod: 0 })),
    );
  });
});

describe("the wallet datum is decoded", () => {
  it("lists the spender with its state and the depositor with its marker", () => {
    const datum = decodeWalletDatum(AIKEN_CBOR.walletDatumWithPlanB);
    expect(datum.spenders.map((s) => s.scriptHash)).toEqual([PULL_PERMISSIONS_HASH]);
    expect(datum.depositors.map((d) => d.scriptHash)).toEqual([OWNER_DEPOSIT_HASH]);
    expect(permissionsFromJson(datum.spenders[0]!.json, 0)).toEqual([PLAN_B]);
    // Each script's data can be written back as it was read.
    expect(toCbor(datum.spenders[0]!.data)).toBe(AIKEN_CBOR.stateB);
    expect(toCbor(datum.depositors[0]!.data)).toBe("00");
  });

  it("reads the wallet as it is minted", () => {
    const datum = decodeWalletDatum(AIKEN_CBOR.walletDatumAtMint);
    expect(permissionsFromJson(datum.spenders[0]!.json, 0)).toEqual([]);
  });

  it("refuses a datum of another shape", () => {
    expect(() => decodeWalletDatum(AIKEN_CBOR.walletConfig)).toThrowError(
      expect.objectContaining({ code: "UNEXPECTED_DATUM" }),
    );
  });
});

describe("the Settings datum is decoded", () => {
  const current = walletConfigToData({ members: [OWNER], threshold: 1 });
  const next = walletConfigToData({ members: [OWNER, MERCHANT_B], threshold: 1 });

  it("reads the members in force when nothing is pending", () => {
    const cbor = toCbor(settingsDatumToData({ current, next: null, nextApply: null }));
    const settings = decodeSettingsDatum(cbor);
    expect(settings.current).toEqual({ members: [OWNER], threshold: 1 });
    expect(settings.next).toBeNull();
    expect(settings.nextApply).toBeNull();
    // What the library's parts take back is the same datum.
    expect(toCbor(settingsDatumToData(settings.datum))).toBe(cbor);
  });

  it("reads a pending change and when it can be applied", () => {
    const cbor = toCbor(
      settingsDatumToData({ current, next, nextApply: 1_800_000_060_000 }),
    );
    const settings = decodeSettingsDatum(cbor);
    expect(settings.next).toEqual({ members: [OWNER, MERCHANT_B], threshold: 1 });
    expect(settings.nextApply).toBe(1_800_000_060_000);
    expect(toCbor(settingsDatumToData(settings.datum))).toBe(cbor);
  });

  it("refuses a Settings whose value is not a wallet configuration", () => {
    const cbor = toCbor(
      settingsDatumToData({ current: permissionToData(PLAN_B), next: null, nextApply: null }),
    );
    let error: unknown;
    try {
      decodeSettingsDatum(cbor);
    } catch (caught) {
      error = caught;
    }
    expect(isOneSignError(error, "UNEXPECTED_DATUM")).toBe(true);
  });
});

describe("assets are named by one unit", () => {
  it("joins and splits the policy id and the asset name", () => {
    const asset = { policyId: TUSDM_POLICY, assetName: TUSDM_NAME };
    expect(unitOf(asset)).toBe(TUSDM_POLICY + TUSDM_NAME);
    expect(assetOf(unitOf(asset))).toEqual(asset);
    expect(assetOf(TUSDM_POLICY)).toEqual({ policyId: TUSDM_POLICY, assetName: "" });
  });

  it("rejects malformed hashes, asset names, and non-payment addresses (OS-10, OS-16)", () => {
    expect(isHash28Hex("aa".repeat(28))).toBe(true);
    expect(isHash28Hex("AA".repeat(28))).toBe(false);
    expect(isHash28Hex("aa".repeat(27))).toBe(false);
    expect(isAssetNameHex("")).toBe(true);
    expect(isAssetNameHex("745553444d")).toBe(true);
    expect(isAssetNameHex("aa".repeat(33))).toBe(false);
    expect(isAssetNameHex("abc")).toBe(false);

    // Every mix of key and script, in the payment and the stake part, is a payment address.
    const key = "94".repeat(28);
    const script = "ec".repeat(28);
    for (const address of [
      serializeAddressObj(pubKeyAddress(key, key), 0),
      serializeAddressObj(pubKeyAddress(key, script, true), 0),
      serializeAddressObj(scriptAddress(script, key), 0),
      serializeAddressObj(scriptAddress(script, script, true), 0),
      serializeAddressObj(pubKeyAddress(key), 0),
    ]) {
      expect(assertPaymentAddress(address, 0, "payee"), address).toBe(address);
    }

    expect(() =>
      assertPaymentAddress(
        "stake_test1uzw5ede487x45q7t35k57s52j5207v6r5x73z2f2l7h2w0q70j3f6",
        0,
        "payee",
        "INVALID_PERMISSION",
      ),
    ).toThrowError(expect.objectContaining({ code: "INVALID_PERMISSION" }));

    expect(() =>
      assertPaymentAddress(
        "addr1qy2kpv3y9326y0p3333333333333333333333333333333333333333333333333333333333333333333333333333s9x7k8",
        0,
        "payee",
        "INVALID_PERMISSION",
      ),
    ).toThrowError(expect.objectContaining({ code: "INVALID_PERMISSION" }));

    expect(() =>
      permissionToData({
        puller: "aa".repeat(27),
        payee:
          "addr_test1vz09v9y229326y0p3333333333333333333333333333333333333333333333333333333333333333333333333333s5k7k8",
        asset: { policyId: "bb".repeat(28), assetName: "" },
        amount: 1n,
        periodMs: 1000,
        start: 1000,
        end: null,
        lastPeriod: -1,
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_ARGUMENT" }));

    expect(() =>
      permissionToData({
        puller: "aa".repeat(28),
        payee:
          "addr_test1vz09v9y229326y0p3333333333333333333333333333333333333333333333333333333333333333333333333333s5k7k8",
        asset: { policyId: "bb".repeat(27), assetName: "cc745553444d" },
        amount: 1n,
        periodMs: 1000,
        start: 1000,
        end: null,
        lastPeriod: -1,
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_ARGUMENT" }));
  });
});
