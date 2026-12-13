import type { AccountParams } from "@off-chain/account.js";

import { NETWORK_ID, TTEST, TUSDM } from "@/config/network";
import type { AccountRecord } from "@/types";

import { looksLikeAddress, parseAccountRecord } from "./onesign";
import { paymentKeyHashOf } from "./wallet";

// The two links that stand in for a server. A merchant shares a plan as a
// link: everything a subscriber needs is in it, in the clear (who charges, how
// much, how often, where the money goes). A subscriber shares its account
// back the same way: the six public values that define it. Neither carries a
// key or a secret, and neither is trusted: each is checked when it is read,
// and the plan's terms are what the subscriber sees and signs.

/** A plan as a merchant shares it. */
export type SharedPlan = {
  /** What the merchant calls it: shown to the subscriber, never trusted. */
  name: string;
  /** What one period costs, in base units of `unit`. */
  amount: bigint;
  /** The test dollars it charges in: tUSDM or tTEST, nothing else. */
  unit: string;
  periodMs: number;
  /** Who charges: the merchant's payment key hash (the `puller`). */
  merchantKeyHash: string;
  /** Where the money goes (the `payee`). */
  payee: string;
};

export const PLAN_NAME_MAX = 40;
export const MIN_PERIOD_MS = 60_000;
const MAX_PERIOD_MS = 366 * 24 * 60 * 60_000;
/** A billion test dollars: more than any plan of a demo could mean. */
const MAX_AMOUNT = 1_000_000_000n * 1_000_000n;

const KNOWN_UNITS: readonly string[] = [TUSDM.unit, TTEST.unit];

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(code: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(code) || code.length > 4_096) return null;
  try {
    const binary = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A plan's name as it is kept: trimmed, single spaces, printable. */
export function cleanPlanName(name: string): string {
  // Control characters are dropped: they could make a name read as another.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: that is the point
  return name.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮]/g, "").replace(/\s+/g, " ").trim();
}

/** Why a plan cannot be shared or read, or null when it can. */
export function planProblem(plan: SharedPlan): "name" | "amount" | "unit" | "period" | "merchant" | "payee" | null {
  const name = cleanPlanName(plan.name);
  if (name.length === 0 || name.length > PLAN_NAME_MAX || name !== plan.name) return "name";
  if (plan.amount <= 0n || plan.amount > MAX_AMOUNT) return "amount";
  if (!KNOWN_UNITS.includes(plan.unit)) return "unit";
  if (!Number.isSafeInteger(plan.periodMs) || plan.periodMs < MIN_PERIOD_MS || plan.periodMs > MAX_PERIOD_MS) {
    return "period";
  }
  if (!/^[0-9a-f]{56}$/.test(plan.merchantKeyHash)) return "merchant";
  const testnet = NETWORK_ID === 0 ? plan.payee.startsWith("addr_test1") : plan.payee.startsWith("addr1");
  if (!looksLikeAddress(plan.payee) || !testnet) return "payee";
  // A script holds what lands at its address: at a OneSign account, nobody can
  // spend it again (OS-01). The charges of a plan go to a key's address.
  if (paymentKeyHashOf(plan.payee) === null) return "payee";
  return null;
}

/** The code of a plan's link. */
export function encodePlan(plan: SharedPlan): string {
  return toBase64Url(
    JSON.stringify({
      v: 1,
      n: plan.name,
      a: plan.amount.toString(),
      u: plan.unit,
      p: plan.periodMs,
      k: plan.merchantKeyHash,
      to: plan.payee,
    }),
  );
}

/** A plan from the code of its link, or null when the code is not a valid plan. */
export function decodePlan(code: string): SharedPlan | null {
  const text = fromBase64Url(code);
  if (text === null) return null;
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(json) || json.v !== 1) return null;
  const { n, a, u, p, k, to } = json;
  if (typeof n !== "string" || typeof a !== "string" || !/^[1-9][0-9]{0,24}$/.test(a)) return null;
  if (typeof u !== "string" || typeof p !== "number" || typeof k !== "string" || typeof to !== "string") {
    return null;
  }
  const plan: SharedPlan = { name: n, amount: BigInt(a), unit: u, periodMs: p, merchantKeyHash: k, payee: to };
  return planProblem(plan) === null ? plan : null;
}

/** The code of an account's link: its six public parameters. */
export function encodeCustomer(params: AccountParams): string {
  return toBase64Url(JSON.stringify(params));
}

/**
 * An account from the code of its link, or null. Its address is derived again
 * from its parameters and this build's validators (`parseAccountRecord`).
 */
export function decodeCustomer(code: string): AccountRecord | null {
  const text = fromBase64Url(code);
  if (text === null) return null;
  try {
    return parseAccountRecord(text);
  } catch {
    return null;
  }
}

/** The link of a plan, on the page's own origin. */
export function planUrl(plan: SharedPlan, origin: string = window.location.origin): string {
  return `${origin}/subscribe?plan=${encodePlan(plan)}`;
}

/** The link a subscriber sends a merchant. */
export function customerUrl(params: AccountParams, origin: string = window.location.origin): string {
  return `${origin}/business?customer=${encodeCustomer(params)}`;
}

/**
 * The value of `key` in what a person pasted: a whole link of this app, a bare
 * query, or the code alone.
 */
export function codeFrom(input: string, key: "plan" | "customer"): string | null {
  const text = input.trim();
  if (text.length === 0) return null;
  if (/^[A-Za-z0-9_-]+$/.test(text)) return text;
  try {
    const url = new URL(text, "https://onesign.invalid");
    return url.searchParams.get(key);
  } catch {
    return null;
  }
}
