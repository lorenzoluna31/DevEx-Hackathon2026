import {
  applyParamsToScript,
  type PlutusScript,
  resolveScriptHash,
  serializeRewardAddress,
  stringToHex,
} from "@meshsdk/core";
import {
  credentialToData,
  SETTINGS_TOKEN_NAME,
  type SettingsParams,
  settingsScript,
  settingsScriptAddress,
  smartWalletScript,
  smartWalletScriptAddress,
} from "@contracts-library/meshjs";

import {
  getBundledValidators,
  LANGUAGE_VERSION,
  type OneSignValidators,
} from "./blueprint.js";
import { OneSignError } from "./errors.js";

// A OneSign account and everything that follows from its parameters: the four
// scripts, their hashes and their addresses. Nothing here touches a wallet or
// the network, so a frontend can derive an account's addresses before it
// builds any transaction.
//
// The Smart Wallet and the Settings validators are ContractsLibrary's, taken
// precompiled from `@contracts-library/meshjs`. `pull_permissions` and
// `owner_deposit` are ours, taken from this project's blueprint.
//
// This module has no Node-only dependencies.

/** The asset name of the NFT that identifies an account's wallet UTxO. */
export const WALLET_TOKEN_NAME = stringToHex("OneSign");

/**
 * The cap on a wallet's permission list that the CLI and the demo create
 * accounts with. The cap is a parameter of each account, and any positive
 * number is accepted: `docs/design.md`, section 12.4, says what a longer list
 * costs, and why 10 is the most that is practical.
 */
export const DEFAULT_MAX_PERMISSIONS = 3;

/** Upper bound on `applyDelayMs` (1 year in ms) so `next_apply` stays readable. */
export const MAX_APPLY_DELAY_MS = 365 * 24 * 60 * 60 * 1000;

/** Reasonable upper bound on `maxPermissions` in an account's parameters. */
export const MAX_PERMISSIONS_LIMIT = 100;

/** A transaction output, by the transaction that made it and its position. */
export type OutRef = {
  txHash: string;
  outputIndex: number;
};

/**
 * What defines one account. It is public chain data, plain JSON, and enough to
 * derive every script of the account again: keep it, and hand it to whoever
 * has to build transactions for the account (the merchants, for a charge).
 */
export type AccountParams = {
  /** The user's payment key hash, in hex. */
  owner: string;
  /** The UTxO the Settings launch spent, which makes the Settings NFT unique. */
  settingsSeed: OutRef;
  /** Minimum ms between proposing new `members` and applying them. */
  applyDelayMs: number;
  /** The UTxO the wallet mint spent, which makes the wallet NFT unique. */
  walletSeed: OutRef;
  /** Minimum period of a permission, in ms. */
  minPeriodMs: number;
  /** Cap on the number of permissions. */
  maxPermissions: number;
};

/** The Settings of an account: the wallet's M-of-N floor. */
export type SettingsInstance = {
  script: PlutusScript;
  /** Policy of the Settings NFT, which is also the script hash. */
  policyId: string;
  /** Asset name of the Settings NFT, in hex. */
  tokenName: string;
  /** The Settings NFT as one unit. */
  unit: string;
  /** Where the Settings UTxO sits. */
  address: string;
};

/** A delegated withdraw-0 script of the wallet. */
export type DelegateInstance = {
  script: PlutusScript;
  scriptHash: string;
  /** The reward address its zero-lovelace withdrawal is made from. */
  rewardAddress: string;
};

/** An account's scripts, hashes and addresses, on one network. */
export type AccountInstance = {
  params: AccountParams;
  networkId: 0 | 1;
  settings: SettingsInstance;
  wallet: {
    script: PlutusScript;
    /** The wallet script hash, which is also the policy of its NFT. */
    scriptHash: string;
    /** Asset name of the wallet NFT, in hex. */
    tokenName: string;
    /** The wallet NFT as one unit. */
    unit: string;
    /** Where the wallet UTxO sits: the address users deposit to. */
    address: string;
  };
  pullPermissions: DelegateInstance;
  ownerDeposit: DelegateInstance;
};

function checkKeyHash(value: string, what: string): void {
  if (!/^[0-9a-f]{56}$/.test(value)) {
    throw new OneSignError(
      "INVALID_ARGUMENT",
      `${what} must be a 28-byte hash in lower-case hex`,
    );
  }
}

function checkPositiveInteger(value: number, what: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new OneSignError("INVALID_ARGUMENT", `${what} must be a positive integer`);
  }
}

/** The ContractsLibrary parameters of an account's Settings. */
export function settingsParams(
  owner: string,
  settingsSeed: OutRef,
  applyDelayMs: number,
): SettingsParams {
  checkKeyHash(owner, "owner");
  if (!Number.isSafeInteger(applyDelayMs) || applyDelayMs < 0 || applyDelayMs > MAX_APPLY_DELAY_MS) {
    throw new OneSignError(
      "INVALID_ARGUMENT",
      `applyDelayMs must be an integer between 0 and ${MAX_APPLY_DELAY_MS}`,
    );
  }
  const auth = { kind: "key", hash: owner } as const;
  return {
    seedUtxo: settingsSeed,
    proposeAuth: auth,
    applyAuth: auth,
    applyDelay: applyDelayMs,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  };
}

/**
 * The Settings of an account. It depends on the Settings seed alone, so it is
 * known before the wallet is minted.
 *
 * The plain `settings` validator is used, not `settings_typed`: the typed fork
 * only accepts one-field values, and `WalletConfig` has two.
 */
export function instantiateSettings(
  owner: string,
  settingsSeed: OutRef,
  applyDelayMs: number,
  networkId: 0 | 1,
): SettingsInstance {
  const script = settingsScript(settingsParams(owner, settingsSeed, applyDelayMs));
  const policyId = resolveScriptHash(script.code, script.version);
  return {
    script,
    policyId,
    tokenName: SETTINGS_TOKEN_NAME,
    unit: policyId + SETTINGS_TOKEN_NAME,
    address: settingsScriptAddress(script, networkId),
  };
}

function delegate(code: string, networkId: 0 | 1): DelegateInstance {
  const script: PlutusScript = { code, version: LANGUAGE_VERSION };
  const scriptHash = resolveScriptHash(code, LANGUAGE_VERSION);
  return {
    script,
    scriptHash,
    rewardAddress: serializeRewardAddress(scriptHash, true, networkId),
  };
}

/**
 * Derive an account from its parameters: apply them to `pull_permissions` and
 * `owner_deposit` from the blueprint, and work out the script hashes, the
 * wallet address and the reward addresses of the two delegates.
 *
 * Pure: no wallet or network access. `validators` defaults to the blueprint
 * bundled into this build.
 */
export function instantiate(
  params: AccountParams,
  networkId: 0 | 1,
  validators: OneSignValidators = getBundledValidators(),
): AccountInstance {
  checkPositiveInteger(params.minPeriodMs, "minPeriodMs");
  checkPositiveInteger(params.maxPermissions, "maxPermissions");
  const settings = instantiateSettings(
    params.owner,
    params.settingsSeed,
    params.applyDelayMs,
    networkId,
  );

  const walletScript = smartWalletScript({
    seedUtxo: params.walletSeed,
    settingsPolicy: settings.policyId,
    settingsTokenName: settings.tokenName,
    walletTokenName: WALLET_TOKEN_NAME,
    admin: { kind: "key", hash: params.owner },
  });
  const walletHash = resolveScriptHash(walletScript.code, walletScript.version);
  // Both delegates are pinned to this wallet: its credential and the name of
  // its NFT are their first two parameters.
  const wallet = credentialToData({ kind: "script", hash: walletHash });

  // Parameters in the order of `docs/design.md`, section 3.1.
  const pullPermissions = applyParamsToScript(
    validators.pullPermissions,
    [
      wallet,
      WALLET_TOKEN_NAME,
      params.owner,
      settings.policyId,
      settings.tokenName,
      BigInt(params.minPeriodMs),
      BigInt(params.maxPermissions),
    ],
    "Mesh",
  );
  const ownerDeposit = applyParamsToScript(
    validators.ownerDeposit,
    [wallet, WALLET_TOKEN_NAME, params.owner],
    "Mesh",
  );

  return {
    params,
    networkId,
    settings,
    wallet: {
      script: walletScript,
      scriptHash: walletHash,
      tokenName: WALLET_TOKEN_NAME,
      unit: walletHash + WALLET_TOKEN_NAME,
      address: smartWalletScriptAddress(walletScript, networkId),
    },
    pullPermissions: delegate(pullPermissions, networkId),
    ownerDeposit: delegate(ownerDeposit, networkId),
  };
}
