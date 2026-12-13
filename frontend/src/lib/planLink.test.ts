import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "@off-chain/blueprint.js";

import { TTEST, TUSDM } from "@/config/network";
import { PLANS } from "@/config/plans";

import DEPLOYED from "../../../deployments/preprod.json";
import {
  cleanPlanName,
  codeFrom,
  customerUrl,
  decodeCustomer,
  decodePlan,
  encodePlan,
  planProblem,
  planUrl,
  type SharedPlan,
} from "./planLink";

// A plan travels in its link, with no server behind it: whatever a link says
// is read as untrusted, and a plan is shown only when every term is one the
// app can sell.

const demo = PLANS[0]!;
const plan: SharedPlan = {
  name: "Café del mes",
  amount: 20_000_000n,
  unit: TUSDM.unit,
  periodMs: 30 * 24 * 60 * 60_000,
  merchantKeyHash: demo.merchantKeyHash,
  payee: demo.payee,
};
const ORIGIN = "https://onesign.example";

/** The code of a link, written by hand: what someone could put in one. */
const forged = (json: unknown) =>
  btoa(JSON.stringify(json)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

describe("a plan's link", () => {
  it("carries the plan and gives it back as it was, accents included", () => {
    expect(decodePlan(encodePlan(plan))).toEqual(plan);
    expect(planUrl(plan, ORIGIN)).toBe(`${ORIGIN}/subscribe?plan=${encodePlan(plan)}`);
    expect(decodePlan(encodePlan({ ...plan, unit: TTEST.unit }))).toEqual({ ...plan, unit: TTEST.unit });
  });

  it("is read out of a whole link, a bare query or the code alone", () => {
    const code = encodePlan(plan);
    expect(codeFrom(planUrl(plan, ORIGIN), "plan")).toBe(code);
    expect(codeFrom(`?plan=${code}`, "plan")).toBe(code);
    expect(codeFrom(`  ${code}\n`, "plan")).toBe(code);
    expect(codeFrom("https://onesign.example/subscribe", "plan")).toBeNull();
    expect(codeFrom("", "plan")).toBeNull();
  });

  it("refuses a plan in any token the network configuration does not name (OS-03)", () => {
    const fake = `${"d4".repeat(28)}745553444d`; // named tUSDM, another policy
    expect(planProblem({ ...plan, unit: fake })).toBe("unit");
    expect(decodePlan(encodePlan({ ...plan, unit: fake }))).toBeNull();
    expect(decodePlan(encodePlan({ ...plan, unit: "lovelace" }))).toBeNull();
  });

  it("refuses an amount, a period, a merchant or a destination that cannot be sold", () => {
    expect(planProblem({ ...plan, amount: 0n })).toBe("amount");
    expect(planProblem({ ...plan, periodMs: 59_999 })).toBe("period");
    expect(planProblem({ ...plan, periodMs: 1.5 })).toBe("period");
    expect(planProblem({ ...plan, merchantKeyHash: "ab" })).toBe("merchant");
    expect(planProblem({ ...plan, payee: DEPLOYED.wallet.address.replace("addr_test1", "addr1") })).toBe("payee");
    expect(planProblem({ ...plan, payee: "not an address" })).toBe("payee");
    // A script's address, such as a OneSign account's: the charges would be lost (OS-01).
    expect(planProblem({ ...plan, payee: DEPLOYED.wallet.address })).toBe("payee");
  });

  it("refuses a name that is empty, too long, or carries characters that hide", () => {
    expect(planProblem({ ...plan, name: "" })).toBe("name");
    expect(planProblem({ ...plan, name: "x".repeat(41) })).toBe("name");
    expect(planProblem({ ...plan, name: "Demo‮orP IPA" })).toBe("name");
    expect(cleanPlanName("  Café ​ del   mes ")).toBe("Café del mes");
  });

  it("is null for a code that is not a plan, however it was made", () => {
    for (const code of [
      "",
      "not base64!",
      forged({ ...JSON.parse(atob(encodePlan(plan).replace(/-/g, "+").replace(/_/g, "/"))), v: 2 }),
      forged({ v: 1, n: "x", a: "-5", u: TUSDM.unit, p: 60_000, k: plan.merchantKeyHash, to: plan.payee }),
      forged({ v: 1, n: "x", a: 20, u: TUSDM.unit, p: 60_000, k: plan.merchantKeyHash, to: plan.payee }),
      forged([1, 2, 3]),
      "A".repeat(5_000),
    ]) {
      expect(decodePlan(code), code.slice(0, 30)).toBeNull();
    }
  });
});

describe.runIf(hasBundledBlueprint())("a customer's link", () => {
  it("carries the six parameters of an account, and derives its address again", () => {
    const url = customerUrl(DEPLOYED.parameters as never, ORIGIN);
    const code = codeFrom(url, "customer");
    expect(code).not.toBeNull();
    const record = decodeCustomer(code ?? "");
    expect(record?.address).toBe(DEPLOYED.wallet.address);
  });

  it("is null for parameters that make no account", () => {
    expect(decodeCustomer(forged({ owner: "not a key hash" }))).toBeNull();
    expect(decodeCustomer("%%%")).toBeNull();
  });
});
