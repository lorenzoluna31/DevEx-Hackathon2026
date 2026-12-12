import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "@off-chain/blueprint.js";
import { checkDeployment, type Deployment } from "@off-chain/deployment.js";
import { isOneSignError } from "@off-chain/errors.js";
import { decodeAccountState } from "@off-chain/state.js";

import DEPLOYED from "../../../deployments/preprod.json";

import {
  MERCHANT_X,
  MERCHANT_X_ADDRESS,
  SAMPLE_INSTANCE,
  SAMPLE_TUSDM,
  sampleSnapshot,
  T0,
  walletDatumCbor,
} from "@/dev/fixtures";

import { chargePoints } from "./charges";
import {
  AccountInputError,
  chargeStatus,
  instanceOf,
  networkClock,
  parseAccountRecord,
  toAccountView,
} from "./onesign";

// Security audit, area C (frontend). Regression tests for what protects a
// person who pastes an account that someone else handed over: each passes
// while the protection holds.

const problemOf = (value: unknown) => {
  try {
    parseAccountRecord(JSON.stringify(value));
  } catch (error) {
    if (error instanceof AccountInputError) return error.problem;
    throw error;
  }
  return null;
};

const ATTACKER_KEY = "ab".repeat(28);
const ATTACKER_HASH = "cd".repeat(28);

describe.skipIf(!hasBundledBlueprint())("audit: a pasted account record", () => {
  it("keeps the six parameters and a token, and strips unknown extra fields", () => {
    const pasted = {
      ...DEPLOYED,
      parameters: { ...DEPLOYED.parameters, extra: "kept?", admin: ATTACKER_KEY },
      owner: ATTACKER_KEY,
    };
    const record = parseAccountRecord(JSON.stringify(pasted));

    expect(Object.keys(record).sort()).toEqual(["address", "params", "tusdm"]);
    expect(Object.keys(record.params).sort()).toEqual([
      "applyDelayMs",
      "maxPermissions",
      "minPeriodMs",
      "owner",
      "settingsSeed",
      "walletSeed",
    ]);
    expect(record.params).toEqual(DEPLOYED.parameters);

    // Every hash and address the app works with is derived, not read.
    const instance = instanceOf(record.params);
    expect(instance.wallet.address).toBe(DEPLOYED.wallet.address);
    expect(instance.wallet.scriptHash).toBe(DEPLOYED.wallet.policyId);
    expect(instance.settings.address).toBe(DEPLOYED.settings.address);
    expect(instance.settings.policyId).toBe(DEPLOYED.settings.policyId);
    expect(instance.pullPermissions.scriptHash).toBe(DEPLOYED.scripts.pullPermissions.scriptHash);
    expect(instance.ownerDeposit.scriptHash).toBe(DEPLOYED.scripts.ownerDeposit.scriptHash);
  });

  it("refuses a deployment record whose hashes, addresses, or parameters were tampered with (OS-22)", () => {
    const tampered: Record<string, object> = {
      maxPermissions: { parameters: { ...DEPLOYED.parameters, maxPermissions: 4 } },
      minPeriodMs: { parameters: { ...DEPLOYED.parameters, minPeriodMs: 120_000 } },
      pullScriptHash: {
        scripts: {
          ...DEPLOYED.scripts,
          pullPermissions: { ...DEPLOYED.scripts.pullPermissions, scriptHash: ATTACKER_HASH },
        },
      },
      depositScriptHash: {
        scripts: {
          ...DEPLOYED.scripts,
          ownerDeposit: { ...DEPLOYED.scripts.ownerDeposit, scriptHash: ATTACKER_HASH },
        },
      },
      settingsAddress: {
        settings: { ...DEPLOYED.settings, address: "addr_test1attacker" },
      },
      walletPolicy: {
        wallet: { ...DEPLOYED.wallet, policyId: ATTACKER_HASH },
      },
    };
    for (const [name, patch] of Object.entries(tampered)) {
      expect(problemOf({ ...DEPLOYED, ...patch }), name).toBe("addressMismatch");
    }
  });

  it("refuses the familiar address under another owner, other seeds or another delay", () => {
    const other32 = "ef".repeat(32);
    const edits: Record<string, object> = {
      owner: { owner: ATTACKER_KEY },
      settingsSeedHash: { settingsSeed: { ...DEPLOYED.parameters.settingsSeed, txHash: other32 } },
      settingsSeedIndex: { settingsSeed: { ...DEPLOYED.parameters.settingsSeed, outputIndex: 7 } },
      walletSeedHash: { walletSeed: { ...DEPLOYED.parameters.walletSeed, txHash: other32 } },
      walletSeedIndex: { walletSeed: { ...DEPLOYED.parameters.walletSeed, outputIndex: 7 } },
      applyDelayMs: { applyDelayMs: 0 },
    };
    for (const [name, edit] of Object.entries(edits)) {
      const pasted = { ...DEPLOYED, parameters: { ...DEPLOYED.parameters, ...edit } };
      expect(problemOf(pasted), name).toBe("addressMismatch");
    }
  });

  it("gives the attacker's key its own address: an owner cannot be swapped under an address", () => {
    const honest = parseAccountRecord(JSON.stringify(DEPLOYED.parameters));
    const crafted = parseAccountRecord(
      JSON.stringify({ ...DEPLOYED.parameters, owner: ATTACKER_KEY }),
    );
    expect(crafted.address).not.toBe(honest.address);
    // The owner the views gate on is the one every script was derived from.
    expect(instanceOf(crafted.params).params.owner).toBe(ATTACKER_KEY);
  });

  it("drops a token that is not a 28-byte policy and a hex name", () => {
    const malformed: unknown[] = [
      { policyId: "lovelace", assetName: "" },
      { policyId: "", assetName: "" },
      { policyId: "AB".repeat(28), assetName: "" },
      { policyId: "ab".repeat(27), assetName: "00" },
      { policyId: "ab".repeat(28), assetName: "0" },
      { policyId: "ab".repeat(28), assetName: "zz" },
      { policyId: "ab".repeat(28), assetName: "00".repeat(33) },
      { policyId: "ab".repeat(28) },
      { policyId: 7, assetName: "00" },
      "lovelace",
      ["ab".repeat(28), "00"],
      null,
    ];
    for (const tusdm of malformed) {
      const record = parseAccountRecord(JSON.stringify({ ...DEPLOYED, tusdm }));
      expect(record.tusdm, JSON.stringify(tusdm)).toBeNull();
    }
  });

  it("refuses parameters that are not whole, finite numbers and 32-byte seeds", () => {
    const bad: Record<string, unknown>[] = [
      { minPeriodMs: 0 },
      { minPeriodMs: -1 },
      { minPeriodMs: 1.5 },
      { maxPermissions: 0 },
      { maxPermissions: 2.5 },
      { applyDelayMs: 1.5 },
      { applyDelayMs: "60000" },
      { settingsSeed: { txHash: "ab", outputIndex: 0 } },
      { walletSeed: { txHash: DEPLOYED.parameters.walletSeed.txHash, outputIndex: -1 } },
      { walletSeed: { txHash: DEPLOYED.parameters.walletSeed.txHash, outputIndex: 0.5 } },
      { owner: "AB".repeat(28) },
      { owner: "ab".repeat(27) },
    ];
    for (const edit of bad) {
      const problem = problemOf({ ...DEPLOYED.parameters, ...edit });
      expect(["notAnAccount", "invalidParameters"], JSON.stringify(edit)).toContain(problem);
    }
    // JSON has no Infinity, but "1e999" parses to it.
    const text = JSON.stringify({ ...DEPLOYED.parameters, applyDelayMs: 0 }).replace(
      '"applyDelayMs":0',
      '"applyDelayMs":1e999',
    );
    expect(() => parseAccountRecord(text)).toThrow(AccountInputError);
  });
});

describe.skipIf(!hasBundledBlueprint())("audit: the validators of this build", () => {
  // The wallet's address does not depend on `pull_permissions` or
  // `owner_deposit`, so "the demo account derives" says nothing about those
  // two: their hashes are compared here.
  it("are the ones the demo account was deployed with, script by script", () => {
    const instance = instanceOf(parseAccountRecord(JSON.stringify(DEPLOYED)).params);
    expect(instance.pullPermissions.scriptHash).toBe(DEPLOYED.scripts.pullPermissions.scriptHash);
    expect(instance.pullPermissions.rewardAddress).toBe(
      DEPLOYED.scripts.pullPermissions.rewardAddress,
    );
    expect(instance.ownerDeposit.scriptHash).toBe(DEPLOYED.scripts.ownerDeposit.scriptHash);
    expect(instance.ownerDeposit.rewardAddress).toBe(DEPLOYED.scripts.ownerDeposit.rewardAddress);
    expect(instance.settings.address).toBe(DEPLOYED.settings.address);

    const failing = checkDeployment(DEPLOYED as unknown as Deployment).filter((check) => !check.ok);
    expect(failing).toEqual([]);
  });
});

describe("audit: a wallet datum that is not what OneSign writes", () => {
  const withPermissions = (
    permissions: Parameters<typeof walletDatumCbor>[0],
    instance = SAMPLE_INSTANCE,
  ) => {
    const snapshot = sampleSnapshot(T0);
    return decodeAccountState(
      instance,
      {
        ...snapshot,
        walletUtxo: {
          ...snapshot.walletUtxo,
          output: { ...snapshot.walletUtxo.output, plutusData: walletDatumCbor(permissions) },
        },
      },
      networkClock(),
    );
  };
  const permission = (periodMs: number) => ({
    puller: MERCHANT_X,
    payee: MERCHANT_X_ADDRESS,
    asset: SAMPLE_TUSDM,
    amount: 5_000_000n,
    periodMs,
    start: T0 - 10 * 60_000,
    end: null,
    lastPeriod: -1,
  });

  it("is not read when its spender is another script than the derived pull_permissions", () => {
    const otherBuild = {
      ...SAMPLE_INSTANCE,
      pullPermissions: { ...SAMPLE_INSTANCE.pullPermissions, scriptHash: ATTACKER_HASH },
    };
    const otherDepositor = {
      ...SAMPLE_INSTANCE,
      ownerDeposit: { ...SAMPLE_INSTANCE.ownerDeposit, scriptHash: ATTACKER_HASH },
    };
    // The same datum reads with the instance it was written for.
    expect(withPermissions([]).permissions).toEqual([]);
    for (const instance of [otherBuild, otherDepositor]) {
      let refusal: unknown;
      try {
        withPermissions([], instance);
      } catch (error) {
        refusal = error;
      }
      expect(isOneSignError(refusal, "UNEXPECTED_DATUM")).toBe(true);
    }
  });

  it("does not hang the views on a period of a millisecond or a negative one", () => {
    for (const periodMs of [1, -60_000]) {
      const view = toAccountView(withPermissions([permission(periodMs)]), SAMPLE_TUSDM);
      const [shown] = view.permissions;
      expect(shown, String(periodMs)).toBeDefined();
      if (shown === undefined) continue;
      // What the rows and the strip of periods compute, every second.
      expect(["chargeable", "waiting", "ended"]).toContain(chargeStatus(shown, T0).status);
      const currentPeriod = Math.floor((T0 - shown.start) / shown.periodMs);
      const points = chargePoints(
        shown,
        [],
        shown.start + (currentPeriod + 0.5) * shown.periodMs,
        true,
      );
      expect(points.length, String(periodMs)).toBeLessThanOrEqual(24);
    }
  });

  it("refuses a period of zero instead of dividing by it", () => {
    expect(() => withPermissions([permission(0)])).toThrow();
  });
});
