import { pubKeyAddress, scriptAddress, serializeAddressObj } from "@meshsdk/core";
import { beforeAll, describe, expect, it } from "vitest";

import {
  buildAddPermission,
  buildOwnerPay,
  buildPull,
  hasBundledBlueprint,
  ONE_TUSDM,
  paymentKeyHash,
  type PullTerms,
  pullTermsOf,
  termsMismatch,
  tusdm,
} from "./index.js";
import { newActor, payerOf } from "./testing/offline.js";
import { type SubscribedScene, subscribedScene } from "./testing/scene.js";

// Audit findings OS-01 and OS-02 (docs/audit.md): who a payment out of a
// wallet may go to.
//
//   - OS-02: a merchant charges only a permission with the terms it sold; the
//     owner writes every field of a permission, payee included.
//   - OS-01: a plain transfer to a script address is refused, since one to a
//     Smart Wallet address can never be spent.

const KEY = "11".repeat(28);
const SCRIPT = "a9".repeat(28);
const STAKE = "07".repeat(28);

describe("termsMismatch", () => {
  const terms: PullTerms = {
    payee: serializeAddressObj(pubKeyAddress(KEY), 0),
    asset: { policyId: "d4".repeat(28), assetName: "745553444d" },
    amount: 20_000_000n,
    periodMs: 300_000,
  };

  it("finds nothing between a plan and itself, its extra fields aside", () => {
    expect(termsMismatch(terms, pullTermsOf(terms))).toBeNull();
    expect(termsMismatch({ ...terms, puller: KEY } as PullTerms, terms)).toBeNull();
  });

  it("names the first field that differs, with both values", () => {
    const other = serializeAddressObj(pubKeyAddress(STAKE), 0);
    expect(termsMismatch({ ...terms, payee: other }, terms)).toEqual({
      field: "payee",
      expected: terms.payee,
      actual: other,
    });
    expect(
      termsMismatch({ ...terms, asset: { ...terms.asset, assetName: "" } }, terms),
    ).toEqual({
      field: "asset",
      expected: terms.asset,
      actual: { policyId: terms.asset.policyId, assetName: "" },
    });
    expect(termsMismatch({ ...terms, amount: 25_000_000n }, terms)).toMatchObject({
      field: "amount",
      expected: 20_000_000n,
      actual: 25_000_000n,
    });
    expect(termsMismatch({ ...terms, periodMs: 60_000 }, terms)).toMatchObject({
      field: "periodMs",
      expected: 300_000,
      actual: 60_000,
    });
  });
});

describe.runIf(hasBundledBlueprint())("audit · OS-02 · a charge of the terms sold only", () => {
  let scene: SubscribedScene;
  let sold: PullTerms;

  beforeAll(async () => {
    scene = await subscribedScene();
    sold = pullTermsOf(scene.plan);
  });

  const pullWith = (expected: PullTerms) =>
    buildPull(scene.builder, {
      state: scene.state(),
      payer: payerOf(scene.merchant),
      expected,
    });

  it("refuses a permission paid to another payee than the one sold", async () => {
    const elsewhere = (await newActor([])).address;
    await expect(pullWith({ ...sold, payee: elsewhere })).rejects.toMatchObject({
      code: "TERMS_MISMATCH",
      message: expect.stringMatching(/payee/),
      details: { field: "payee", expected: elsewhere, actual: scene.merchant.address },
    });
  });

  it("refuses a permission in another asset", async () => {
    const other = tusdm(paymentKeyHash(scene.owner.address));
    await expect(pullWith({ ...sold, asset: other })).rejects.toMatchObject({
      code: "TERMS_MISMATCH",
      details: {
        field: "asset",
        expected: { policyId: other.policyId, assetName: other.assetName },
        actual: { policyId: scene.token.policyId, assetName: scene.token.assetName },
      },
    });
  });

  it("refuses a permission for another amount, larger or smaller", async () => {
    for (const amount of [sold.amount + 1n, sold.amount - ONE_TUSDM]) {
      await expect(pullWith({ ...sold, amount })).rejects.toMatchObject({
        code: "TERMS_MISMATCH",
        details: { field: "amount", expected: amount, actual: sold.amount },
      });
    }
  });

  it("refuses a permission with another period", async () => {
    await expect(pullWith({ ...sold, periodMs: sold.periodMs * 2 })).rejects.toMatchObject({
      code: "TERMS_MISMATCH",
      details: { field: "periodMs", expected: sold.periodMs * 2, actual: sold.periodMs },
    });
  });

  it("builds the charge when every term is the one sold", async () => {
    const pull = await pullWith(sold);
    expect(pull.requiredSigners).toEqual([paymentKeyHash(scene.merchant.address)]);
    expect(pull.permission).toMatchObject(sold);
    const payment = pull.built.outputs[1]!;
    expect(payment.address).toBe(sold.payee);
    expect(payment.value[scene.token.unit]).toBe(sold.amount);
  });
});

describe.runIf(hasBundledBlueprint())("audit · OS-01 · no plain transfer to a script", () => {
  let scene: SubscribedScene;

  beforeAll(async () => {
    scene = await subscribedScene();
  });

  const pay = (recipient: string) =>
    buildOwnerPay(scene.builder, {
      state: scene.state(),
      payer: payerOf(scene.owner),
      recipient,
      amount: { [scene.token.unit]: ONE_TUSDM },
    });

  it("refuses a Smart Wallet address, and any other script address", async () => {
    const others = [
      scene.instance.wallet.address,
      serializeAddressObj(scriptAddress(SCRIPT), 0),
      serializeAddressObj(scriptAddress(SCRIPT, STAKE), 0),
    ];
    for (const recipient of others) {
      await expect(pay(recipient)).rejects.toMatchObject({
        code: "RECIPIENT_IS_SCRIPT",
        message: expect.stringMatching(/^The recipient is a script address/),
      });
    }
  });

  it("pays a key address, with or without a stake part", async () => {
    const enterprise = serializeAddressObj(pubKeyAddress(KEY), 0);
    const base = serializeAddressObj(pubKeyAddress(KEY, STAKE), 0);
    for (const recipient of [enterprise, base, scene.merchant.address]) {
      const tx = await pay(recipient);
      expect(tx.requiredSigners).toEqual([scene.instance.params.owner]);
      expect(tx.built.outputs.some((output) => output.address === recipient)).toBe(true);
    }
  });

  it("refuses a script as the payee of a new permission", async () => {
    const permission = { ...scene.plan, puller: KEY };
    await expect(
      buildAddPermission(scene.builder, {
        state: scene.state(),
        payer: payerOf(scene.owner),
        permission: { ...permission, payee: serializeAddressObj(scriptAddress(SCRIPT), 0) },
      }),
    ).rejects.toMatchObject({
      code: "RECIPIENT_IS_SCRIPT",
      message: expect.stringMatching(/^The payee is a script address/),
    });
    // The wallet itself keeps its own reason.
    await expect(
      buildAddPermission(scene.builder, {
        state: scene.state(),
        payer: payerOf(scene.owner),
        permission: { ...permission, payee: scene.instance.wallet.address },
      }),
    ).rejects.toMatchObject({ code: "INVALID_PERMISSION", message: /wallet itself/ });
    // A key address is taken.
    const added = await buildAddPermission(scene.builder, {
      state: scene.state(),
      payer: payerOf(scene.owner),
      permission: { ...permission, payee: serializeAddressObj(pubKeyAddress(KEY), 0) },
    });
    expect(added.permission.payee).toBe(serializeAddressObj(pubKeyAddress(KEY), 0));
  });
});
