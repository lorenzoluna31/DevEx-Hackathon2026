import { pubKeyAddress, serializeAddressObj } from "@meshsdk/core";
import { beforeAll, describe, expect, it } from "vitest";

import {
  ATTACK_BUDGET,
  AttackNotReadyError,
  attackParts,
  attackWindow,
  attemptOf,
  buildPull,
  buildUnsigned,
  clip,
  describeAttempt,
  errorText,
  isAttackId,
  keyAddress,
  nodeRefusal,
  otherAddressThan,
  overchargeOf,
  paymentKeyHash,
  pullTermsOf,
  refusalSentence,
  scriptNamesOf,
} from "./index.js";
import { payerOf } from "./testing/offline.js";
import { type SubscribedScene, subscribedScene } from "./testing/scene.js";

// The pure parts of `just attack <double|over|elsewhere>`: what each attack
// takes and where it sends it, the parts it is built from, and how the
// node's refusal is read. The attack itself is sent to a real node by the
// CLI; here the builder's own evaluator stands in for that node.

const KEY = "11".repeat(28);
const PAYEE = serializeAddressObj(pubKeyAddress(KEY), 0);
const OTHER = serializeAddressObj(pubKeyAddress("22".repeat(28)), 0);
const permission = { amount: 20_000_000n, payee: PAYEE, lastPeriod: 3 };

describe("the attempt of each attack", () => {
  it("knows the three attacks by name", () => {
    expect(["double", "over", "elsewhere"].every(isAttackId)).toBe(true);
    expect(isAttackId("twice")).toBe(false);
    expect(isAttackId(undefined)).toBe(false);
  });

  it("double: the same charge again, once the period was charged", () => {
    expect(attemptOf("double", permission, 100_000_000n, 3, [OTHER])).toEqual({
      id: "double",
      amount: 20_000_000n,
      payee: PAYEE,
      period: 3,
      limit: 20_000_000n,
      allowedPayee: PAYEE,
    });
    // Period 4 has not been charged: there is nothing to charge twice yet.
    expect(() => attemptOf("double", permission, 100_000_000n, 4, [OTHER])).toThrow(
      AttackNotReadyError,
    );
    try {
      attemptOf("double", permission, 100_000_000n, 4, []);
    } catch (error) {
      expect(error).toMatchObject({ blocker: "notChargedYet" });
      expect((error as Error).message).toMatch(/not been charged yet: charge it first/);
    }
  });

  it("over: a quarter more than the amount, no more than the wallet holds", () => {
    expect(overchargeOf(20_000_000n)).toBe(25_000_000n);
    expect(overchargeOf(3n)).toBe(4n);
    expect(attemptOf("over", permission, 100_000_000n, 4, [])).toMatchObject({
      amount: 25_000_000n,
      payee: PAYEE,
      limit: 20_000_000n,
    });
    expect(attemptOf("over", permission, 22_000_000n, 4, []).amount).toBe(22_000_000n);
    expect(() => attemptOf("over", permission, 20_000_000n, 4, [])).toThrow(
      expect.objectContaining({ blocker: "nothingMoreToTake" }),
    );
  });

  it("elsewhere: the permission's amount, to the first address that is not the payee", () => {
    expect(otherAddressThan(PAYEE, [PAYEE, OTHER])).toBe(OTHER);
    expect(otherAddressThan(PAYEE, [PAYEE])).toBeNull();
    expect(attemptOf("elsewhere", permission, 0n, 4, [PAYEE, OTHER])).toMatchObject({
      amount: 20_000_000n,
      payee: OTHER,
      allowedPayee: PAYEE,
    });
    expect(() => attemptOf("elsewhere", permission, 0n, 4, [PAYEE])).toThrow(
      expect.objectContaining({ blocker: "noOtherAddress" }),
    );
  });

  it("an address of a key alone, on the network asked for", () => {
    expect(keyAddress(KEY, 0)).toBe(PAYEE);
    expect(keyAddress(KEY, 1)).toMatch(/^addr1/);
  });

  it("says what it tried", () => {
    const tried = attemptOf("elsewhere", permission, 0n, 4, [OTHER]);
    const lines = describeAttempt(tried, (q) => `${Number(q) / 1e6} tUSDM`);
    expect(lines).toEqual([
      "A charge paid to another address than the permission's payee.",
      "  amount: 20 tUSDM (the permission allows 20 tUSDM)",
      `  payee:  ${OTHER}\n          (the permission pays ${PAYEE})`,
      "  period: 4",
    ]);
    expect(describeAttempt(attemptOf("over", permission, 10n ** 9n, 4, []))[0]).toBe(
      "A charge of 25000000 with a permission of 20000000.",
    );
  });
});

describe("reading the node's refusal", () => {
  const PULL = "b2".repeat(28);
  const WALLET = "5a".repeat(28);
  const names = new Map([
    [PULL, "pull_permissions" as const],
    [WALLET, "smart wallet" as const],
  ]);
  // A provider's answer: the node's JSON, escaped once more inside a JSON text.
  const answer = (hashes: string[]) =>
    new Error("Transaction submission failed", {
      cause: JSON.stringify({
        message: `{"error":["ConwayUtxowFailure (UtxoFailure (UtxosFailure (ValidationTagMismatch (IsValid True) (FailedUnexpectedly (${hashes
          .map((hash) => `PlutusFailure \\"The script hash is:ScriptHash \\\\\\"${hash}\\\\\\"\\"`)
          .join(" :| ")})))))"]}`,
      }),
    });

  it("names the scripts that failed, by the names of the account", () => {
    const text = errorText(answer([PULL]));
    expect(nodeRefusal(text, names)).toEqual({
      by: "scripts",
      scripts: ["pull_permissions"],
      unknown: [],
    });
    const two = nodeRefusal(errorText(answer([WALLET, PULL, "cc".repeat(28)])), names);
    expect(two).toEqual({
      by: "scripts",
      scripts: ["pull_permissions", "smart wallet"],
      unknown: ["cc".repeat(28)],
    });
  });

  it("names the rule of the ledger, past the failures that only wrap it", () => {
    const text =
      '{"error":["ConwayUtxowFailure (UtxoFailure (OutsideValidityIntervalUTxO (ValidityInterval {…}) (SlotNo 9)))"]}';
    expect(nodeRefusal(text)).toEqual({ by: "ledger", rule: "OutsideValidityIntervalUTxO" });
    expect(nodeRefusal("ApplyTxError [ConwayCertsFailure (…)]")).toEqual({
      by: "ledger",
      rule: null,
    });
    expect(nodeRefusal("connect ECONNREFUSED 127.0.0.1:8080")).toBeNull();
  });

  it("says it in a sentence", () => {
    expect(
      refusalSentence({ by: "scripts", scripts: ["pull_permissions"], unknown: [] }),
    ).toBe(
      "The node ran the scripts and refused the transaction: it was stopped by " +
        "pull_permissions, which lets a merchant move only its permission's amount, once per " +
        "period, to its payee. Nothing reached a block: the wallet is as it was, and no fee was paid.",
    );
    expect(
      refusalSentence({ by: "scripts", scripts: ["pull_permissions", "smart wallet"], unknown: [] }),
    ).toMatch(/stopped by pull_permissions, .*; and the Smart Wallet, which takes only/);
    expect(refusalSentence({ by: "ledger", rule: "BadInputsUTxO" })).toBe(
      "The ledger refused the transaction before any script ran (BadInputsUTxO: one of its " +
        "inputs was already spent). Nothing reached a block: the wallet is as it was, and no fee was paid.",
    );
  });

  it("keeps a provider's key out of the technical text", () => {
    expect(clip("https://preprodAbCdEfGhIjKlMnOpQrStUvWxYz12.example")).toBe(
      "https://preprod<key>.example",
    );
    expect(clip("x".repeat(50), 10)).toBe(`${"x".repeat(10)}…`);
  });
});

describe("the parts of an attack, on a real account", () => {
  let scene: SubscribedScene;

  beforeAll(async () => {
    scene = await subscribedScene();
  });

  const attempt = async (id: "double" | "over" | "elsewhere") => {
    const state = scene.state();
    const permission = state.permissions[0]!;
    const window = attackWindow(permission, state.now, scene.builder);
    const others = [scene.merchant.address, keyAddress(paymentKeyHash(scene.owner.address), 0)];
    const { parts, tried } = attackParts(state, permission, window, id, others);
    const failure = await buildUnsigned(scene.builder, parts, payerOf(scene.merchant)).then(
      () => null,
      (error: { code?: string; message?: string }) => error,
    );
    return { tried, failure, permission };
  };

  it("names its scripts as the battery on the devnet does", () => {
    const names = scriptNamesOf(scene.instance);
    expect(names.get(scene.instance.pullPermissions.scriptHash)).toBe("pull_permissions");
    expect(names.get(scene.instance.wallet.scriptHash)).toBe("smart wallet");
    expect(names.get(scene.instance.ownerDeposit.scriptHash)).toBe("owner_deposit");
  });

  it("over and elsewhere are refused by pull_permissions", async () => {
    for (const id of ["over", "elsewhere"] as const) {
      const { tried, failure, permission } = await attempt(id);
      expect(tried.period).toBe(0);
      if (id === "over") expect(tried.amount).toBe(overchargeOf(permission.amount));
      else expect(tried.payee).toBe(keyAddress(paymentKeyHash(scene.owner.address), 0));
      expect(failure).toMatchObject({
        code: "EVALUATION_FAILED",
        message: expect.stringContaining(scene.instance.pullPermissions.scriptHash),
      });
    }
  });

  it("states roomy execution units, for a builder that runs no script", async () => {
    const state = scene.state();
    const permission = state.permissions[0]!;
    const window = attackWindow(permission, state.now, scene.builder);
    const { parts } = attackParts(state, permission, window, "over", [OTHER]);
    expect(JSON.stringify(parts, (_, v) => (typeof v === "bigint" ? String(v) : v))).toContain(
      String(ATTACK_BUDGET.steps),
    );
  });

  it("double waits for a charge of the period, and is then refused by pull_permissions", async () => {
    await expect(attempt("double")).rejects.toMatchObject({ blocker: "notChargedYet" });
    const pull = await buildPull(scene.builder, {
      state: scene.state(),
      payer: payerOf(scene.merchant),
      expected: pullTermsOf(scene.plan),
    });
    scene.landWallet(pull, scene.merchant);
    const { tried, failure } = await attempt("double");
    expect(tried).toMatchObject({ period: 0, amount: scene.plan.amount, payee: scene.plan.payee });
    expect(failure).toMatchObject({
      code: "EVALUATION_FAILED",
      message: expect.stringContaining(scene.instance.pullPermissions.scriptHash),
    });
  });
});
