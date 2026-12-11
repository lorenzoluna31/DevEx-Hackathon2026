import {
  mint,
  type NativeScript,
  output,
  resolveNativeScriptHash,
  stringToHex,
  type TxBuilder,
} from "@meshsdk/core";

import type { AssetId } from "../codec.js";
import { OneSignError } from "../errors.js";
import {
  buildUnsigned,
  type Payer,
  paymentKeyHash,
  type UnsignedTx,
} from "./common.js";

// tUSDM: the test token of the demo, for the devnet and preprod. Its policy is
// a native script that one key of the team signs, so there is no validator of
// ours behind it and the team can mint as much as a test needs. It stands in
// for a stablecoin and has no value.
//
// This module has no Node-only dependencies.

/** The asset name of tUSDM, in hex. */
export const TUSDM_ASSET_NAME = stringToHex("tUSDM");

/** tUSDM has six decimals, like the stablecoin it stands in for. */
export const TUSDM_DECIMALS = 6;

/** One whole tUSDM, in base units. */
export const ONE_TUSDM = 10n ** BigInt(TUSDM_DECIMALS);

/** The tUSDM policy of a team key, and the token under it. */
export type Tusdm = AssetId & {
  /** The native script of the policy: the team key must sign. */
  script: NativeScript;
  /** The token as one unit. */
  unit: string;
};

/** The tUSDM minted by the team key with hash `teamKeyHash`. */
export function tusdm(teamKeyHash: string): Tusdm {
  const script: NativeScript = { type: "sig", keyHash: teamKeyHash };
  const policyId = resolveNativeScriptHash(script);
  return {
    script,
    policyId,
    assetName: TUSDM_ASSET_NAME,
    unit: policyId + TUSDM_ASSET_NAME,
  };
}

export type MintTusdmInput = {
  /** The team: pays the fee and the ADA sent along with the tokens. */
  payer: Payer;
  /** The key of the policy. Default: the key of the payer's address. */
  teamKeyHash?: string;
  /** Who gets how much, in base units. */
  recipients: { address: string; quantity: bigint }[];
};

export type MintTusdmTx = UnsignedTx & { tusdm: Tusdm };

/**
 * Build the transaction that mints tUSDM and hands it out. Each recipient
 * gets the tokens with the minimum ADA their output needs.
 */
export async function buildMintTusdm(
  builder: TxBuilder,
  input: MintTusdmInput,
): Promise<MintTusdmTx> {
  if (input.recipients.length === 0) {
    throw new OneSignError("INVALID_ARGUMENT", "There is nobody to mint for");
  }
  if (input.recipients.some((recipient) => recipient.quantity <= 0n)) {
    throw new OneSignError("INVALID_ARGUMENT", "Every quantity must be positive");
  }
  const token = tusdm(input.teamKeyHash ?? paymentKeyHash(input.payer.changeAddress));
  const total = input.recipients.reduce((sum, r) => sum + r.quantity, 0n);
  const parts = [
    mint.native({ script: token.script, assets: { [token.assetName]: total } }),
    input.recipients.map((recipient) =>
      output({ address: recipient.address, value: { [token.unit]: recipient.quantity } }),
    ),
  ];
  const tx = await buildUnsigned(builder, parts, input.payer);
  return { ...tx, tusdm: token };
}
