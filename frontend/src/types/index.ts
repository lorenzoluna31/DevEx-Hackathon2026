import type { AccountParams } from "@off-chain/account.js";
import type { AssetId, Permission } from "@off-chain/codec.js";

// What the views are made of. These are plain data: an account as the chain
// holds it, reduced to what a person reads on screen. The off-chain library's
// own types (`AccountState`, `PermissionState`) carry scripts and UTxOs for the
// transaction builders; `lib/onesign.ts` turns one into the other.

/** A token as the app shows it. */
export type TokenInfo = {
  /** `lovelace`, or the policy id followed by the asset name, in hex. */
  unit: string;
  symbol: string;
  /** How many decimals a whole token has. */
  decimals: number;
  /**
   * What the app knows it to be, from its network configuration alone
   * (`config/network.ts`): test ADA, one of the two test dollars, or a token
   * it does not know, which is never shown as money.
   */
  kind: "ada" | "usdm" | "test" | "unknown";
};

/** An amount of one token, in its base units. */
export type TokenAmount = {
  token: TokenInfo;
  quantity: bigint;
};

/**
 * An account the app knows: its public parameters and the Smart Wallet
 * address that follows from them. The parameters are what was pasted in, or
 * what `deployments/preprod.json` records.
 */
export type AccountRecord = {
  /** The Smart Wallet address: what identifies the account in the app. */
  address: string;
  params: AccountParams;
  /** The test token named by the record, when it names one. */
  tusdm: AssetId | null;
};

/**
 * An account whose Settings was launched and whose wallet is not minted yet:
 * what the second transaction of creating it needs. Public chain data.
 */
export type PendingAccount = {
  owner: string;
  settingsSeed: AccountParams["settingsSeed"];
  applyDelayMs: number;
  minPeriodMs: number;
  maxPermissions: number;
  /** The transaction that launches the Settings. */
  launchTxHash: string;
};

/** A permission of the wallet, with what the app adds to show it. */
export type PermissionView = Permission & {
  /** Its position in the wallet's list: the `index` of `Pull` and `Revoke`. */
  index: number;
  /** Whether the merchant is in the wallet's `members` and can charge at all. */
  pullerIsMember: boolean;
  token: TokenInfo;
  /** The demo plan of this merchant (`config/plans.ts`), when it is one. */
  planId: string | null;
  /** Lovelace shortfall (if any) blocking the next charge due to datum min-ADA. */
  adaShortfall?: bigint;
};

/** A change of the wallet's `members` that was proposed and not applied yet. */
export type PendingMembersView = {
  /** The earliest time (POSIX ms) it can be applied. */
  applyAfter: number;
  /** The key hashes it adds to the members. */
  adds: string[];
  /** The key hashes it takes out of the members. */
  removes: string[];
};

/** An account as read from the chain at one time. */
export type AccountView = {
  /** The Smart Wallet address, where the funds are. */
  address: string;
  settingsAddress: string;
  /** The owner's payment key hash. */
  owner: string;
  /** The time (POSIX ms) of the block the state was read at. */
  readAt: number;
  lovelace: bigint;
  /** The tUSDM the wallet holds, in base units. */
  tusdm: bigint;
  /** Every token the wallet holds, tUSDM included, without its own NFT. */
  tokens: TokenAmount[];
  permissions: PermissionView[];
  maxPermissions: number;
  minPeriodMs: number;
  applyDelayMs: number;
  members: string[];
  pendingMembers: PendingMembersView | null;
  /** The transaction that made the wallet UTxO as it stands. */
  lastTxHash: string;
};

/**
 * What can be done with a permission at one instant: `pullWindow` of the
 * off-chain library, in the words of a screen.
 */
export type ChargeView =
  | {
      status: "chargeable";
      /** The period a charge made now is for. */
      period: number;
      /** When that period closes (POSIX ms): the charge must land before. */
      closesAt: number;
    }
  | {
      status: "waiting";
      reason: "notStarted" | "alreadyCharged" | "periodEnding";
      /** The next period that can be charged. */
      nextPeriod: number;
      /** When it opens (POSIX ms). */
      opensAt: number;
    }
  | { status: "ended" };

/** What a transaction of the wallet did. */
export type HistoryKind =
  | "created"
  | "deposit"
  | "charge"
  | "payment"
  | "permissionAdded"
  | "permissionRevoked"
  | "other";

/** One transaction of the wallet, as the history lists it. */
export type HistoryEntry = {
  txHash: string;
  /** The time of its block, POSIX ms. */
  time: number;
  kind: HistoryKind;
  /** What the wallet gained (positive) or lost (negative), its NFT aside. */
  deltas: TokenAmount[];
  /** The merchant of the permission charged, added or revoked: a key hash. */
  puller: string | null;
  /** Where a charge or a payment went, when one address says so. */
  counterparty: string | null;
  /** The period a charge was for. */
  period: number | null;
};

/** One period of a permission, for the chart of charges. */
export type ChargePoint = {
  period: number;
  /** When the period began, POSIX ms. */
  start: number;
  /** What was charged in it, in whole tokens. */
  charged: number;
  /** The most that could be charged in it, in whole tokens. */
  limit: number;
};

/** A wallet extension found in the browser (CIP-30). */
export type InstalledWallet = {
  /** The key under `window.cardano`: what `enable` takes. */
  id: string;
  name: string;
};

/** The wallet the person connected, as it describes itself. */
export type ConnectedWallet = {
  id: string;
  name: string;
  /** Its change address, bech32. */
  address: string;
  /** The payment key hash of that address, or null for a script address. */
  keyHash: string | null;
  /** All unique payment key hashes across change, used, and unused wallet addresses. */
  keyHashes: readonly string[];
  lovelace: bigint;
  /** The tUSDM of the demo it holds, in base units. */
  tusdm: bigint;
  /** The tTEST of the faucet it holds, in base units. */
  ttest: bigint;
  /** 0 on a test network, 1 on mainnet. */
  networkId: number;
};

/**
 * The pages of the app. `playground` exists in development only; `subscribe`
 * is the page a plan's link opens, and `start` the onboarding.
 */
export type Route =
  | "home"
  | "subscriptions"
  | "activity"
  | "business"
  | "subscribe"
  | "start"
  | "playground";
