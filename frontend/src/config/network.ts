import { explorerTxUrl as explorerTxUrlOn } from "@off-chain/deployment.js";
import { FAUCET_ASSET_NAME, FAUCET_DECIMALS, faucetPolicyId } from "@off-chain/tx/faucet.js";
import { tusdm } from "@off-chain/tx/tusdm.js";

// The one network this app talks to, and what is fixed about the demo on it.
// Everything here is public chain data.

/** The demo runs on preprod. Mainnet is out of scope (docs/design.md, section 7). */
export const NETWORK = "preprod";

/** The network id of preprod: every address the app shows is a test address. */
export const NETWORK_ID = 0;

/** Cardano's official faucet of test ADA, where the person chooses Preprod. */
export const ADA_FAUCET_URL = "https://docs.cardano.org/cardano-testnets/tools/faucet";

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
 * tTEST: the test dollars of the faucet. Its policy is a native script with no
 * condition (`off-chain/src/tx/faucet.ts`), so anyone can mint it: it is what a
 * person who just arrived pays with. The app offers its button on preprod only.
 */
export const TTEST = {
  policyId: faucetPolicyId(),
  assetName: FAUCET_ASSET_NAME,
  unit: faucetPolicyId() + FAUCET_ASSET_NAME,
  decimals: FAUCET_DECIMALS,
} as const;

/** Whether the faucet button is offered: on a test network only. */
export const FAUCET_ENABLED: boolean = NETWORK === "preprod";
