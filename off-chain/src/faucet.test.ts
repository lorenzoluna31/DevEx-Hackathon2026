import { resolveNativeScriptHash } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import {
  buildFaucetMint,
  FAUCET_AMOUNT,
  FAUCET_ASSET_NAME,
  FAUCET_SCRIPT,
  FAUCET_SCRIPT_CBOR,
  faucetPolicyId,
  faucetUnit,
  paymentKeyHash,
} from "./index.js";
import { holding, newActor, offlineBuilder, payerOf, settle } from "./testing/offline.js";

// tTEST, the token of the testnet faucet: a native policy anyone can mint
// under, minted by the payer to itself.

describe("tTEST, the faucet token", () => {
  it("is minted under the native script `all []`, whose hash is its policy id", () => {
    expect(FAUCET_SCRIPT).toEqual({ type: "all", scripts: [] });
    // `[1, []]`: the tag of `all`, then no scripts.
    expect(FAUCET_SCRIPT_CBOR).toBe("820180");
    expect(faucetPolicyId()).toBe(resolveNativeScriptHash(FAUCET_SCRIPT));
    // blake2b-224 of 0x00 (the native script tag) followed by the CBOR.
    expect(faucetPolicyId()).toBe("d441227553a0f1a965fee7d60a0f724b368dd1bddbc208730fccebcf");
    expect(FAUCET_ASSET_NAME).toBe(Buffer.from("tTEST").toString("hex"));
    expect(faucetUnit()).toBe(faucetPolicyId() + FAUCET_ASSET_NAME);
    expect(FAUCET_AMOUNT).toBe(100n * 10n ** 6n);
  });

  it("mints 100 tTEST to the payer, who alone signs", async () => {
    const builder = offlineBuilder();
    const payer = await newActor();
    const tx = await buildFaucetMint(builder, { payer: payerOf(payer) });

    expect(tx).toMatchObject({ unit: faucetUnit(), quantity: FAUCET_AMOUNT });
    expect(tx.built.prototype.body.mint).toEqual({
      [faucetPolicyId()]: { [FAUCET_ASSET_NAME]: String(FAUCET_AMOUNT) },
    });
    // No script of Plutus: no redeemer, and no collateral.
    expect(tx.built.redeemers).toEqual([]);
    expect(tx.collateral).toBe(0n);
    expect(tx.requiredSigners).toEqual([paymentKeyHash(payer.address)]);
    // Every output goes back to the payer: the tokens, and the change.
    expect(tx.built.outputs.every((output) => output.address === payer.address)).toBe(true);
    settle(tx, payer);
    expect(holding(payer, faucetUnit())).toBe(FAUCET_AMOUNT);
  });

  it("mints the quantity asked for, and refuses one that is not positive", async () => {
    const builder = offlineBuilder();
    const payer = await newActor();
    const tx = await buildFaucetMint(builder, { payer: payerOf(payer), quantity: 7n });
    expect(tx.built.prototype.body.mint).toEqual({
      [faucetPolicyId()]: { [FAUCET_ASSET_NAME]: "7" },
    });
    for (const quantity of [0n, -1n]) {
      await expect(
        buildFaucetMint(builder, { payer: payerOf(payer), quantity }),
      ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    }
  });
});
