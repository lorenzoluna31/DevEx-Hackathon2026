import {
  mint,
  type NativeScript,
  output,
  resolveNativeScriptHash,
  resolveNativeScriptHex,
  type TxBuilder,
} from "@meshsdk/core";

import { OneSignError } from "../errors.js";
import { buildUnsigned, type Payer, type UnsignedTx } from "./common.js";

// tTEST: a token anyone can mint, for the faucet button of a testnet app. Its
// policy is the native script `all []`, which holds with no signature and at
// any time, so a minting transaction needs nothing but its payer's own
// signature. It has no value and must never stand for one: OneSign's demo
// token is tUSDM (./tusdm.ts), whose policy a team key signs.
//
// This module has no Node-only dependencies.

/** The policy of tTEST: a native script with no conditions. */
export const FAUCET_SCRIPT: NativeScript = { type: "all", scripts: [] };

/** `FAUCET_SCRIPT` in CBOR hex. */
export const FAUCET_SCRIPT_CBOR: string = resolveNativeScriptHex(FAUCET_SCRIPT);

/** The asset name of tTEST: "tTEST" in hex. */
export const FAUCET_ASSET_NAME = "7454455354";

/** tTEST has six decimals. */
export const FAUCET_DECIMALS = 6;

/** What one press of the faucet mints: 100 tTEST, in base units. */
export const FAUCET_AMOUNT = 100_000000n;

/** The policy id of tTEST: the hash of `FAUCET_SCRIPT`. */
export function faucetPolicyId(): string {
  return resolveNativeScriptHash(FAUCET_SCRIPT);
}

/** tTEST as one unit: its policy id followed by its asset name. */
export function faucetUnit(): string {
  return faucetPolicyId() + FAUCET_ASSET_NAME;
}

export type FaucetMintInput = {
  /** Who mints: pays the fee, signs, and gets the tokens. */
  payer: Payer;
  /** How much tTEST, in base units. Default: `FAUCET_AMOUNT`. */
  quantity?: bigint;
};

export type FaucetMintTx = UnsignedTx & {
  /** The unit minted. */
  unit: string;
  /** How much of it, in base units. */
  quantity: bigint;
};

/**
 * Build the transaction that mints `quantity` tTEST to the payer's own
 * address, with the minimum ADA its output needs. The policy asks for no
 * signature: the payer's, for its inputs, is the only one.
 *
 * @throws OneSignError INVALID_ARGUMENT for a quantity that is not positive
 */
export async function buildFaucetMint(
  builder: TxBuilder,
  input: FaucetMintInput,
): Promise<FaucetMintTx> {
  const quantity = input.quantity ?? FAUCET_AMOUNT;
  if (quantity <= 0n) {
    throw new OneSignError("INVALID_ARGUMENT", "The quantity to mint must be positive");
  }
  const unit = faucetUnit();
  const parts = [
    mint.native({ script: FAUCET_SCRIPT, assets: { [FAUCET_ASSET_NAME]: quantity } }),
    output({ label: "faucet", address: input.payer.changeAddress, value: { [unit]: quantity } }),
  ];
  const tx = await buildUnsigned(builder, parts, input.payer);
  return { ...tx, unit, quantity };
}
