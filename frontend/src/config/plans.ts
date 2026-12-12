import type { ExpectedTerms } from "@off-chain/tx/pull.js";
import { ONE_TUSDM } from "@off-chain/tx/tusdm.js";

import { TUSDM } from "./network";

// The plans of the demo's merchants: what a person can subscribe to from the
// wallet view. A plan is what `AddPermission` writes to the wallet
// (docs/design.md, section 3.2): who may charge, how much, how often and
// where the money goes.
//
// The key hashes and addresses are those of the demo's merchant wallets on
// preprod (docs/design.md, section 5: merchants B and C). They are public
// chain data: each wallet received its test tUSDM in a mint transaction.

export type Plan = {
  id: string;
  /** A generic name: the demo names no real company. */
  name: string;
  /** What one period costs, in base units of tUSDM. */
  amount: bigint;
  /** How long a period lasts, in ms. */
  periodMs: number;
  /** The merchant: the payment key hash that may charge (the `puller`). */
  merchantKeyHash: string;
  /** Where the charges are paid (the `payee`): the merchant's own address. */
  payee: string;
};

const MINUTE = 60_000;
const FIVE_MINUTES = 5 * MINUTE;

export const PLANS: readonly Plan[] = [
  {
    // Merchant B: "20 tUSDM every 5 minutes" (docs/design.md, section 5).
    id: "demo-api-pro",
    name: "Demo API Pro",
    amount: 20n * ONE_TUSDM,
    periodMs: FIVE_MINUTES,
    merchantKeyHash: "7bc99ed4079fbd5a47c773b5229f5502644721459a0b207aa67e07f6",
    payee:
      "addr_test1qpaun8k5q70m6kj8caem2g5l25pxg3epgkdqkgr65elq0anpl638lfwc45ckjlwtmw8a5ak3m3pmmtv0krr5rlqr3xdsy99sld",
  },
  {
    // Merchant C: the shortest period an account of the demo allows
    // (`min_period_ms`, one minute), so that several periods go by while
    // someone watches. A period that short is easy to miss on a public
    // network, which is the point: what is not charged in time is lost.
    id: "demo-analytics",
    name: "Demo Analytics",
    amount: 10n * ONE_TUSDM,
    periodMs: MINUTE,
    merchantKeyHash: "fc6fbdeeaf286fbe2ae8d88658dc7fdbe7b75607117127fa6ae9c3fb",
    payee:
      "addr_test1qr7xl00w4u5xl032arvgvkxu0ld70d6kqughzfl6dt5u877lewl52h0jrqvxtgc5mlmv5urulst2r9se8hwq35ufcj8srv9pf5",
  },
];

/** The demo plan of a merchant, by the key that charges. */
export function planOfMerchant(keyHash: string): Plan | undefined {
  return PLANS.find((plan) => plan.merchantKeyHash === keyHash);
}

/**
 * What a merchant of the demo sold, as `buildPull` compares it with a
 * permission naming its key (audit OS-02); undefined for a key with no plan.
 */
export function expectedTermsOf(keyHash: string): ExpectedTerms | undefined {
  const plan = planOfMerchant(keyHash);
  return plan === undefined
    ? undefined
    : { payee: plan.payee, asset: TUSDM, amount: plan.amount, periodMs: plan.periodMs };
}

/** A demo plan by its id. */
export function planById(id: string | null): Plan | undefined {
  return id === null ? undefined : PLANS.find((plan) => plan.id === id);
}
