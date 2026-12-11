import { pubKeyAddress, scriptAddress, serializeAddressObj } from "@meshsdk/core";

import type { Permission } from "../codec.js";

// Sample values shared by the unit tests. They mirror, value for value, the
// fixture of `on-chain/lib/onesign/encoding.test.ak`, so the bytes Aiken
// serialises them to can be compared with what the encoders here produce.
//
// Test support only: not exported from the package root.

const hash28 = (byte: string) => byte.repeat(28);

export const OWNER = hash28("01");
export const MERCHANT_B = hash28("02");
export const MERCHANT_C = hash28("03");
export const STAKE_KEY = hash28("07");
export const PAYEE_SCRIPT = hash28("a9");
export const TUSDM_POLICY = hash28("d4");
export const PULL_PERMISSIONS_HASH = hash28("b2");
export const OWNER_DEPOSIT_HASH = hash28("f6");

/** "tUSDM", in hex. */
export const TUSDM_NAME = "745553444d";

/** Merchant B's key address on a test network, without a stake part. */
export const MERCHANT_B_ADDRESS = serializeAddressObj(pubKeyAddress(MERCHANT_B), 0);

/**
 * Merchant B's plan: 20 tUSDM every 5 minutes, paid to B's key address, with
 * no end, never charged.
 */
export const PLAN_B: Permission = {
  puller: MERCHANT_B,
  payee: MERCHANT_B_ADDRESS,
  asset: { policyId: TUSDM_POLICY, assetName: TUSDM_NAME },
  amount: 20_000_000n,
  periodMs: 300_000,
  start: 1_800_000_000_000,
  end: null,
  lastPeriod: -1,
};

/**
 * Merchant C's plan: paid to a script address with a stake key, in a token
 * with an empty name, with an end, last charged in period 7.
 */
export const PLAN_C: Permission = {
  puller: MERCHANT_C,
  payee: serializeAddressObj(scriptAddress(PAYEE_SCRIPT, STAKE_KEY, false), 0),
  asset: { policyId: TUSDM_POLICY, assetName: "" },
  amount: 5_000_000n,
  periodMs: 60_000,
  start: 1_800_000_300_000,
  end: 1_900_000_000_000,
  lastPeriod: 7,
};

/**
 * Merchant B's plan, paid to B's key address with a script stake credential,
 * last charged in period 1000.
 */
export const PLAN_D: Permission = {
  ...PLAN_B,
  payee: serializeAddressObj(pubKeyAddress(MERCHANT_B, PAYEE_SCRIPT, true), 0),
  lastPeriod: 1000,
};

/**
 * The CBOR Aiken serialises the values above to, in hex. Copied from
 * `on-chain/lib/onesign/encoding.test.ak`, which pins the same bytes.
 */
export const AIKEN_CBOR = {
  emptyState: "80",
  planB:
    "d8799f581c02020202020202020202020202020202020202020202020202020202d8799fd8799f581c02020202020202020202020202020202020202020202020202020202ffd87a80ff9f581cd4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d445745553444dff1a01312d001a000493e01b000001a3185c5000d87a8020ff",
  planC:
    "d8799f581c03030303030303030303030303030303030303030303030303030303d8799fd87a9f581ca9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9ffd8799fd8799fd8799f581c07070707070707070707070707070707070707070707070707070707ffffffff9f581cd4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d440ff1a004c4b4019ea601b000001a31860e3e0d8799f1b000001ba60d33800ff07ff",
  planD:
    "d8799f581c02020202020202020202020202020202020202020202020202020202d8799fd8799f581c02020202020202020202020202020202020202020202020202020202ffd8799fd8799fd87a9f581ca9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9ffffffff9f581cd4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d445745553444dff1a01312d001a000493e01b000001a3185c5000d87a801903e8ff",
  stateB:
    "9fd8799f581c02020202020202020202020202020202020202020202020202020202d8799fd8799f581c02020202020202020202020202020202020202020202020202020202ffd87a80ff9f581cd4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d445745553444dff1a01312d001a000493e01b000001a3185c5000d87a8020ffff",
  stateBCD:
    "9fd8799f581c02020202020202020202020202020202020202020202020202020202d8799fd8799f581c02020202020202020202020202020202020202020202020202020202ffd87a80ff9f581cd4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d445745553444dff1a01312d001a000493e01b000001a3185c5000d87a8020ffd8799f581c03030303030303030303030303030303030303030303030303030303d8799fd87a9f581ca9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9ffd8799fd8799fd8799f581c07070707070707070707070707070707070707070707070707070707ffffffff9f581cd4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d440ff1a004c4b4019ea601b000001a31860e3e0d8799f1b000001ba60d33800ff07ffd8799f581c02020202020202020202020202020202020202020202020202020202d8799fd8799f581c02020202020202020202020202020202020202020202020202020202ffd8799fd8799fd87a9f581ca9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9ffffffff9f581cd4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d445745553444dff1a01312d001a000493e01b000001a3185c5000d87a801903e8ffff",
  ownerSpend: "d87980",
  pull0: "d87a9f00ff",
  pull9: "d87a9f09ff",
  addPermission: "d87b80",
  revoke1: "d87c9f01ff",
  /** `OutputReference { transaction_id: 11…11, output_index: 3 }`. */
  walletReference:
    "d8799f5820111111111111111111111111111111111111111111111111111111111111111103ff",
  /** The wallet as minted: no permissions, `owner_deposit` with its marker. */
  walletDatumAtMint:
    "d8799fa1581cb2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b280a1581cf6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f600ff",
  /** The same wallet, holding merchant B's plan. */
  walletDatumWithPlanB:
    "d8799fa1581cb2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b29fd8799f581c02020202020202020202020202020202020202020202020202020202d8799fd8799f581c02020202020202020202020202020202020202020202020202020202ffd87a80ff9f581cd4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d445745553444dff1a01312d001a000493e01b000001a3185c5000d87a8020ffffa1581cf6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f600ff",
  /** `WalletConfig { members: [owner, merchant B], threshold: 1 }`. */
  walletConfig:
    "d8799f9f581c01010101010101010101010101010101010101010101010101010101581c02020202020202020202020202020202020202020202020202020202ff01ff",
} as const;
