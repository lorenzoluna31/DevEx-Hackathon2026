import { explorerTxUrl as explorerTxUrlOn } from "@off-chain/deployment.js";
import { type AssetId, unitOf } from "@off-chain/codec.js";
import { tusdm } from "@off-chain/tx/tusdm.js";

// The one network this app talks to, and what is fixed about the demo on it.
// Everything here is public chain data.

/** The demo runs on preprod. Mainnet is out of scope (docs/design.md, section 7). */
export const NETWORK = "preprod";

/** The network id of preprod: every address the app shows is a test address. */
export const NETWORK_ID = 0;

/** How often an account is read again from the chain, in ms. */
export const REFRESH_MS = 20_000;

/** How many of an account's latest transactions the history reads. */
export const HISTORY_LIMIT = 25;

/**
 * The page of a transaction on a block explorer of preprod: the same link the
 * off-chain library writes into a deployment record.
 */
export function explorerTxUrl(txHash: string): string {
  return explorerTxUrlOn(NETWORK, txHash);
}

/** The page of an address on the same explorer. */
export function explorerAddressUrl(address: string): string {
  return `${new URL(explorerTxUrl("")).origin}/address/${address}`;
}

/**
 * The key of the tUSDM policy on preprod: the payment key hash of the team
 * wallet that mints the test token. The policy id follows from it.
 */
export const TUSDM_TEAM_KEY_HASH = "0741151db3c50c02ed3f228319c34724510e47683868b52d0ef1a51c";

/** tUSDM as deployed on preprod: its policy, its asset name and its unit. */
export const TUSDM = tusdm(TUSDM_TEAM_KEY_HASH);

/**
 * The `tusdm` of an account record, kept only when it is the token configured
 * here. On preprod anyone can mint an asset called tUSDM, and a pasted or
 * stored record must not decide which asset the app calls by that name
 * (audit OS-03): any other is shown by its policy, in base units.
 */
export function configuredTusdm(asset: AssetId | null | undefined): AssetId | null {
  return asset != null && unitOf(asset) === TUSDM.unit
    ? { policyId: TUSDM.policyId, assetName: TUSDM.assetName }
    : null;
}
