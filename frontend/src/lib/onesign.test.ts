import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "@off-chain/blueprint.js";
import { decodeAccountState } from "@off-chain/state.js";

import DEPLOYED from "../../../deployments/preprod.json";

import { TTEST, TUSDM } from "@/config/network";
import {
  MERCHANT_B,
  MERCHANT_C,
  MERCHANT_X,
  OWNER,
  SAMPLE_INSTANCE,
  SAMPLE_LAST_TX,
  SAMPLE_TUSDM,
  SAMPLE_TUSDM_TOKEN,
  SAMPLE_TUSDM_UNIT,
  SETTINGS_ADDRESS,
  T0,
  WALLET_ADDRESS,
  sampleAccount,
  samplePermissions,
  sampleSnapshot,
} from "@/dev/fixtures";

import {
  AccountInputError,
  chargeStatus,
  looksLikeAddress,
  networkClock,
  parseAccountRecord,
  TADA,
  toAccountView,
  tokenOf,
} from "./onesign";

const MINUTE = 60_000;

// `DEPLOYED` is the record of the account deployed on preprod for the demo,
// as the repository keeps it: the file a person pastes into the app.

const problemOf = (text: string) => {
  try {
    parseAccountRecord(text);
  } catch (error) {
    if (error instanceof AccountInputError) return error.problem;
    throw error;
  }
  return null;
};

describe("toAccountView", () => {
  const account = sampleAccount(T0);

  it("names the account and when it was read", () => {
    expect(account.address).toBe(WALLET_ADDRESS);
    expect(account.settingsAddress).toBe(SETTINGS_ADDRESS);
    expect(account.owner).toBe(OWNER);
    expect(account.readAt).toBe(T0);
    expect(account.lastTxHash).toBe(SAMPLE_LAST_TX);
    expect(account).toMatchObject({ maxPermissions: 3, minPeriodMs: 60_000, applyDelayMs: 60_000 });
  });

  it("reads the balances, and leaves the wallet's own NFT out of the tokens", () => {
    expect(account.lovelace).toBe(4_512_570n);
    expect(account.tusdm).toBe(70_000_000n);
    expect(account.tokens).toEqual([{ token: SAMPLE_TUSDM_TOKEN, quantity: 70_000_000n }]);
  });

  it("lists the permissions as the wallet holds them, with the plan of each merchant", () => {
    expect(account.permissions.map((permission) => permission.index)).toEqual([0, 1, 2]);
    expect(account.permissions.map((permission) => permission.puller)).toEqual([
      MERCHANT_B,
      MERCHANT_C,
      MERCHANT_X,
    ]);
    expect(account.permissions.map((permission) => permission.planId)).toEqual([
      "demo-api-pro",
      "demo-analytics",
      null,
    ]);
    expect(account.permissions[0]).toMatchObject({
      amount: 20_000_000n,
      periodMs: 5 * MINUTE,
      lastPeriod: 2,
      token: SAMPLE_TUSDM_TOKEN,
    });
  });

  it("says which merchants the wallet lets sign, and what the pending change does", () => {
    expect(account.members).toEqual([OWNER, MERCHANT_B, MERCHANT_C]);
    expect(account.permissions.map((permission) => permission.pullerIsMember)).toEqual([
      true,
      true,
      false,
    ]);
    expect(account.pendingMembers).toEqual({
      applyAfter: T0 + 45_000,
      adds: [MERCHANT_X],
      removes: [],
    });
  });

  it("does not keep what was only true at the time of the read", () => {
    expect(account.permissions[0]).not.toHaveProperty("charge");
  });

  it("reads the configured tUSDM whatever the record names (OS-03)", () => {
    const state = decodeAccountState(SAMPLE_INSTANCE, sampleSnapshot(T0), networkClock());
    const withoutRecord = toAccountView(state);
    expect(withoutRecord.tokens[0]?.token).toEqual(SAMPLE_TUSDM_TOKEN);
    expect(withoutRecord.tokens[0]?.token.kind).toBe("usdm");
  });
});

describe("chargeStatus", () => {
  const [open, charged, notStarted] = samplePermissions(T0);

  it("says a period that was not charged can be charged, and until when", () => {
    expect(chargeStatus(open!, T0)).toEqual({
      status: "chargeable",
      period: 3,
      closesAt: T0 + 3 * MINUTE,
    });
  });

  it("counts down to the next period once the current one was charged", () => {
    expect(chargeStatus(charged!, T0)).toEqual({
      status: "waiting",
      reason: "alreadyCharged",
      nextPeriod: 3,
      opensAt: T0 + 3 * MINUTE,
    });
    // The countdown reaches zero, and the period opens.
    expect(chargeStatus(charged!, T0 + 3 * MINUTE)).toMatchObject({
      status: "chargeable",
      period: 3,
    });
  });

  it("counts down to the start of a permission that has not begun", () => {
    expect(chargeStatus(notStarted!, T0)).toEqual({
      status: "waiting",
      reason: "notStarted",
      nextPeriod: 0,
      opensAt: T0 + 2 * MINUTE,
    });
  });

  it("closes a period at the permission's end when that comes first", () => {
    const ending = { ...open!, end: T0 + MINUTE };
    expect(chargeStatus(ending, T0)).toMatchObject({ status: "chargeable", closesAt: T0 + MINUTE });
  });

  it("says a permission has ended, and when no later period can be charged", () => {
    expect(chargeStatus({ ...open!, end: T0 - MINUTE }, T0)).toEqual({ status: "ended" });
    const lastPeriodCharged = { ...charged!, end: T0 + 3 * MINUTE };
    expect(chargeStatus(lastPeriodCharged, T0)).toEqual({ status: "ended" });
  });
});

describe("tokenOf", () => {
  it("knows test ADA, the tUSDM of preprod and the faucet's tTEST", () => {
    expect(tokenOf("lovelace")).toBe(TADA);
    expect(tokenOf(TUSDM.unit)).toEqual({ unit: TUSDM.unit, symbol: "tUSDM", decimals: 6, kind: "usdm" });
    expect(tokenOf(TTEST.unit)).toMatchObject({ symbol: "tTEST", decimals: 6, kind: "test" });
  });

  it("takes its names from the network configuration alone, never from a record (OS-03)", () => {
    const fake = { policyId: "d4".repeat(28), assetName: "745553444d" };
    const unit = fake.policyId + fake.assetName;
    expect(tokenOf(unit, fake)).toEqual({ unit, symbol: "d4d4d4d4…444d", decimals: 0, kind: "unknown" });
    expect(tokenOf(SAMPLE_TUSDM_UNIT, SAMPLE_TUSDM)).toEqual(SAMPLE_TUSDM_TOKEN);
  });

  it("counts a token it does not know in base units, as an unknown token", () => {
    const unnamed = `${"ab".repeat(28)}00ff`;
    expect(tokenOf(unnamed)).toEqual({ unit: unnamed, symbol: "abababab…00ff", decimals: 0, kind: "unknown" });
  });
});

describe("parseAccountRecord", () => {
  it("refuses a text that is not JSON, or not an account", () => {
    expect(problemOf("addr_test1…")).toBe("notJson");
    expect(problemOf("{}")).toBe("notAnAccount");
    expect(problemOf("[]")).toBe("notAnAccount");
    expect(problemOf(JSON.stringify({ ...DEPLOYED.parameters, owner: "not a key hash" }))).toBe(
      "notAnAccount",
    );
    expect(problemOf(JSON.stringify({ parameters: { owner: DEPLOYED.parameters.owner } }))).toBe(
      "notAnAccount",
    );
  });

  it("refuses a record of another network", () => {
    expect(problemOf(JSON.stringify({ ...DEPLOYED, network: "mainnet" }))).toBe("wrongNetwork");
  });

  // The rest derives the account's scripts, which takes the on-chain
  // blueprint: without one (the on-chain component was not built) there is
  // nothing to derive from.
  describe.skipIf(!hasBundledBlueprint())("with the blueprint", () => {
    it("derives the address of the account deployed on preprod from its record", () => {
      const record = parseAccountRecord(JSON.stringify(DEPLOYED));
      expect(record.address).toBe(DEPLOYED.wallet.address);
      expect(record.params).toEqual(DEPLOYED.parameters);
      expect(record.tusdm).toEqual({
        policyId: DEPLOYED.tusdm.policyId,
        assetName: DEPLOYED.tusdm.assetName,
      });
    });

    it("reads the bare parameters of an account too", () => {
      const record = parseAccountRecord(JSON.stringify(DEPLOYED.parameters));
      expect(record).toEqual({
        address: DEPLOYED.wallet.address,
        params: DEPLOYED.parameters,
        tusdm: null,
      });
    });

    it("refuses a record whose address its parameters do not give", () => {
      const edited = { ...DEPLOYED, wallet: { address: WALLET_ADDRESS } };
      expect(problemOf(JSON.stringify(edited))).toBe("addressMismatch");
    });

    it("refuses parameters no account can have", () => {
      const invalid = { ...DEPLOYED.parameters, minPeriodMs: 0 };
      expect(problemOf(JSON.stringify(invalid))).toBe("invalidParameters");
    });
  });

  describe.skipIf(hasBundledBlueprint())("without the blueprint", () => {
    it("says that the validators are missing", () => {
      expect(problemOf(JSON.stringify(DEPLOYED))).toBe("blueprintMissing");
    });
  });
});

describe("looksLikeAddress", () => {
  it("tells an address from an account's JSON", () => {
    expect(looksLikeAddress(DEPLOYED.wallet.address)).toBe(true);
    expect(looksLikeAddress(`  ${WALLET_ADDRESS}\n`)).toBe(true);
    expect(looksLikeAddress(JSON.stringify(DEPLOYED.parameters))).toBe(false);
    expect(looksLikeAddress("addr_test1")).toBe(false);
  });
});
