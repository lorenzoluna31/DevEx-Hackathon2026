import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "@off-chain/blueprint.js";
import { decodeAccountState } from "@off-chain/state.js";

import { TUSDM } from "@/config/network";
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

// The account deployed on preprod for the demo: public chain data, as
// `deployments/preprod.json` records it.
const DEPLOYED = {
  network: "preprod",
  parameters: {
    owner: "f4495c36dc155afb17766c890734d72d5e946a1a7073a18e8410c6fd",
    settingsSeed: {
      txHash: "193583c5e013da0d255fca989f2693a1919cdf0e758cf10c60c0957464f79386",
      outputIndex: 1,
    },
    applyDelayMs: 60000,
    walletSeed: {
      txHash: "21505ee5950ac92509327ec5cbd6396994946aeab0f854db01e8e6e663e23d34",
      outputIndex: 1,
    },
    minPeriodMs: 60000,
    maxPermissions: 3,
  },
  wallet: { address: "addr_test1wrk9tdq5zv2ykfyhpdekmfv8z5h2szug8crmmhxke8xyr0sprkl55" },
  tusdm: {
    teamKeyHash: "0741151db3c50c02ed3f228319c34724510e47683868b52d0ef1a51c",
    policyId: "daaa0a6cd66f8284863bb404e5a07599dc08b6df85a8cdf441f6c246",
    assetName: "745553444d",
  },
};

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

  it("does not take a token for tUSDM because of its name", () => {
    const state = decodeAccountState(SAMPLE_INSTANCE, sampleSnapshot(T0), networkClock());
    const withoutRecord = toAccountView(state);
    expect(withoutRecord.tusdm).toBe(0n);
    expect(withoutRecord.tokens[0]?.token.decimals).toBe(0);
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
  it("knows test ADA and the tUSDM of preprod", () => {
    expect(tokenOf("lovelace")).toBe(TADA);
    expect(tokenOf(TUSDM.unit)).toEqual({ unit: TUSDM.unit, symbol: "tUSDM", decimals: 6 });
  });

  it("knows the test token an account's record names", () => {
    expect(tokenOf(SAMPLE_TUSDM_UNIT, SAMPLE_TUSDM)).toEqual(SAMPLE_TUSDM_TOKEN);
  });

  it("counts a token it does not know in base units, under its own name and policy", () => {
    expect(tokenOf(SAMPLE_TUSDM_UNIT)).toEqual({
      unit: SAMPLE_TUSDM_UNIT,
      symbol: "tUSDM (d4d4d4…)",
      decimals: 0,
    });
    const unnamed = `${"ab".repeat(28)}00ff`;
    expect(tokenOf(unnamed)).toEqual({ unit: unnamed, symbol: "abababab…00ff", decimals: 0 });
  });
});

describe("the demo's configuration", () => {
  it("derives the tUSDM policy that is deployed on preprod from the team's key", () => {
    expect(TUSDM.policyId).toBe(DEPLOYED.tusdm.policyId);
    expect(TUSDM.assetName).toBe(DEPLOYED.tusdm.assetName);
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
