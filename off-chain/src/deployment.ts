import { applyParamsToScript, resolveScriptHash } from "@meshsdk/core";

import { type AccountParams, instantiate } from "./account.js";
import {
  bundledBlueprint,
  compilerOf,
  getBundledValidators,
  LANGUAGE_VERSION,
  type OneSignValidators,
} from "./blueprint.js";
import type { AssetId, Permission } from "./codec.js";
import { OneSignError } from "./errors.js";
import { tusdm } from "./tx/tusdm.js";

// The record of an account deployed on a public network: the parameters it
// was created with, every hash and address that follows from them, and the
// transactions that put it on chain. It is public chain data, kept as JSON in
// `deployments/<network>.json`.
//
// OneSign has no single protocol address: `pull_permissions` and
// `owner_deposit` are instantiated per wallet, so a record describes one
// account. Checking it takes no network: the scripts are derived again from
// the blueprint and the recorded parameters, and compared with what the record
// says (`checkDeployment`).
//
// This module has no Node-only dependencies.

/** A public network an account can be deployed on. */
export type DeploymentNetwork = "preview" | "preprod" | "mainnet";

const NETWORK_IDS: Record<DeploymentNetwork, 0 | 1> = { preview: 0, preprod: 0, mainnet: 1 };

/** Where a network's transactions can be looked up, without a trailing slash. */
const EXPLORERS: Record<DeploymentNetwork, string> = {
  preview: "https://preview.cexplorer.io",
  preprod: "https://preprod.cexplorer.io",
  mainnet: "https://cexplorer.io",
};

function requireNetwork(network: string): DeploymentNetwork {
  if (!Object.hasOwn(NETWORK_IDS, network)) {
    throw new OneSignError(
      "INVALID_ARGUMENT",
      `"${network}" is not a public network: use preview, preprod or mainnet`,
    );
  }
  return network as DeploymentNetwork;
}

/** The page of a transaction on a block explorer of `network`. */
export function explorerTxUrl(network: DeploymentNetwork, txHash: string): string {
  return `${EXPLORERS[requireNetwork(network)]}/tx/${txHash}`;
}

/** A delegated script of the wallet, as deployed. */
export type DeployedDelegate = {
  scriptHash: string;
  /** The reward address its zero-lovelace withdrawal is made from. */
  rewardAddress: string;
};

/** An NFT and the script address that holds it. */
export type DeployedNft = {
  address: string;
  /** The policy of the NFT, which is the hash of the script at `address`. */
  policyId: string;
  /** The asset name of the NFT, in hex. */
  tokenName: string;
};

/**
 * A permission as it was added. What a charge changes (`lastPeriod`) is left
 * out: the wallet's datum on chain is where to read that.
 */
export type DeployedPermission = {
  puller: string;
  payee: string;
  asset: AssetId;
  /** Per period, in base units of `asset`; a string, since JSON has no bigint. */
  amount: string;
  periodMs: number;
  start: number;
  end: number | null;
};

/** A transaction of the deployment, and where to look it up. */
export type DeploymentTx = {
  /** What it did. */
  step: string;
  txHash: string;
  /** Its page on a block explorer: `explorerTxUrl(network, txHash)`. */
  explorer: string;
};

/** The blueprint a deployment's scripts were made from. */
export type DeployedBlueprint = {
  /**
   * The compiler that made it, as the blueprint names it. It is not checked:
   * what counts is the two hashes. It says where to look when they differ.
   */
  compiler: string;
  /** The hash of `pull_permissions` as the blueprint states it: no parameters applied. */
  pullPermissions: string;
  /** The hash of `owner_deposit` as the blueprint states it. */
  ownerDeposit: string;
};

/** The hash of a validator of the blueprint, before any parameter is applied. */
function blueprintHash(code: string): string {
  return resolveScriptHash(applyParamsToScript(code, [], "Mesh"), LANGUAGE_VERSION);
}

/** One deployed account. Plain JSON. */
export type Deployment = {
  network: DeploymentNetwork;
  /** The validators before their parameters: what `aiken build` gave. */
  blueprint: DeployedBlueprint;
  /** What the account's scripts are instantiated from: see `instantiate`. */
  parameters: AccountParams;
  /** The two OneSign validators, with those parameters applied. */
  scripts: {
    pullPermissions: DeployedDelegate;
    ownerDeposit: DeployedDelegate;
  };
  /** The Smart Wallet: where the funds are, and the NFT that identifies it. */
  wallet: DeployedNft;
  /** The Settings: the wallet's `members`. */
  settings: DeployedNft;
  /** The test token: the policy is a native script signed by `teamKeyHash`. */
  tusdm: { teamKeyHash: string; policyId: string; assetName: string };
  /** The permissions the wallet held when the record was made. */
  permissions: DeployedPermission[];
  /** The transactions that made the account what the record says, in order. */
  transactions: DeploymentTx[];
};

/** A permission in the form a record keeps it. */
export function deployedPermission(permission: Permission): DeployedPermission {
  return {
    puller: permission.puller,
    payee: permission.payee,
    asset: { policyId: permission.asset.policyId, assetName: permission.asset.assetName },
    amount: permission.amount.toString(),
    periodMs: permission.periodMs,
    start: permission.start,
    end: permission.end,
  };
}

/** What a record is made from: the rest of it is derived. */
export type DeploymentInput = {
  network: DeploymentNetwork;
  parameters: AccountParams;
  /** The key of the tUSDM policy: a payment key hash, in hex. */
  teamKeyHash: string;
  permissions?: readonly Permission[];
  /** The transactions, in order: what each did and its hash. */
  transactions?: readonly { step: string; txHash: string }[];
  /**
   * The compiler that made `validators`. Default: the one the bundled
   * blueprint names, which is right when `validators` is left out too.
   */
  compiler?: string;
};

/**
 * The record of an account: its parameters, and every hash and address that
 * `instantiate` derives from them and from the validators of the blueprint
 * (by default the one bundled into this build).
 */
export function describeDeployment(
  input: DeploymentInput,
  validators: OneSignValidators = getBundledValidators(),
): Deployment {
  const network = requireNetwork(input.network);
  const instance = instantiate(input.parameters, NETWORK_IDS[network], validators);
  const token = tusdm(input.teamKeyHash);
  return {
    network,
    blueprint: {
      compiler: input.compiler ?? compilerOf(bundledBlueprint),
      pullPermissions: blueprintHash(validators.pullPermissions),
      ownerDeposit: blueprintHash(validators.ownerDeposit),
    },
    parameters: {
      owner: input.parameters.owner,
      settingsSeed: {
        txHash: input.parameters.settingsSeed.txHash,
        outputIndex: input.parameters.settingsSeed.outputIndex,
      },
      applyDelayMs: input.parameters.applyDelayMs,
      walletSeed: {
        txHash: input.parameters.walletSeed.txHash,
        outputIndex: input.parameters.walletSeed.outputIndex,
      },
      minPeriodMs: input.parameters.minPeriodMs,
      maxPermissions: input.parameters.maxPermissions,
    },
    scripts: {
      pullPermissions: {
        scriptHash: instance.pullPermissions.scriptHash,
        rewardAddress: instance.pullPermissions.rewardAddress,
      },
      ownerDeposit: {
        scriptHash: instance.ownerDeposit.scriptHash,
        rewardAddress: instance.ownerDeposit.rewardAddress,
      },
    },
    wallet: {
      address: instance.wallet.address,
      policyId: instance.wallet.scriptHash,
      tokenName: instance.wallet.tokenName,
    },
    settings: {
      address: instance.settings.address,
      policyId: instance.settings.policyId,
      tokenName: instance.settings.tokenName,
    },
    tusdm: {
      teamKeyHash: input.teamKeyHash,
      policyId: token.policyId,
      assetName: token.assetName,
    },
    permissions: (input.permissions ?? []).map(deployedPermission),
    transactions: (input.transactions ?? []).map(({ step, txHash }) => ({
      step,
      txHash,
      explorer: explorerTxUrl(network, txHash),
    })),
  };
}

/** One value of a record, next to what the blueprint and the parameters give. */
export type DeploymentCheck = {
  what: string;
  /** What the record says. */
  recorded: string;
  /** What is derived again. */
  derived: string;
  ok: boolean;
};

/**
 * Check a record against the validators of a blueprint (by default the one
 * bundled into this build): apply the recorded parameters, and compare every
 * script hash, policy and address with the ones recorded. No network is used.
 *
 * A check that fails means the validators or the parameters are not the ones
 * the record was made from, or the record was edited by hand.
 *
 * @param record A record as read from its JSON file. Nothing about it is
 *   taken on trust: a value that is missing fails its check.
 * @throws OneSignError INVALID_ARGUMENT when the network or the parameters
 *   cannot be used at all
 */
export function checkDeployment(
  record: Deployment,
  validators: OneSignValidators = getBundledValidators(),
): DeploymentCheck[] {
  const isObject = (value: unknown): boolean => typeof value === "object" && value !== null;
  if (
    !isObject(record) ||
    !isObject(record.parameters) ||
    !isObject(record.parameters.settingsSeed) ||
    !isObject(record.parameters.walletSeed)
  ) {
    throw new OneSignError(
      "INVALID_ARGUMENT",
      "The record does not hold the parameters of an account",
    );
  }
  const derived = describeDeployment(
    {
      network: record.network,
      parameters: record.parameters,
      teamKeyHash: record.tusdm?.teamKeyHash ?? "",
    },
    validators,
  );
  const checks: DeploymentCheck[] = [];
  const compare = (what: string, recorded: unknown, expected: string): void => {
    const shown = typeof recorded === "string" ? recorded : "(missing)";
    checks.push({ what, recorded: shown, derived: expected, ok: shown === expected });
  };

  const { blueprint, scripts, wallet, settings } = record;
  // First the validators as compiled: when these differ, the source or the
  // compiler is not the one the account was made from, whatever the parameters.
  compare(
    "pull_permissions in the blueprint",
    blueprint?.pullPermissions,
    derived.blueprint.pullPermissions,
  );
  compare("owner_deposit in the blueprint", blueprint?.ownerDeposit, derived.blueprint.ownerDeposit);
  compare(
    "pull_permissions script hash",
    scripts?.pullPermissions?.scriptHash,
    derived.scripts.pullPermissions.scriptHash,
  );
  compare(
    "pull_permissions reward address",
    scripts?.pullPermissions?.rewardAddress,
    derived.scripts.pullPermissions.rewardAddress,
  );
  compare(
    "owner_deposit script hash",
    scripts?.ownerDeposit?.scriptHash,
    derived.scripts.ownerDeposit.scriptHash,
  );
  compare(
    "owner_deposit reward address",
    scripts?.ownerDeposit?.rewardAddress,
    derived.scripts.ownerDeposit.rewardAddress,
  );
  compare("wallet address", wallet?.address, derived.wallet.address);
  compare("wallet NFT policy", wallet?.policyId, derived.wallet.policyId);
  compare("wallet NFT name", wallet?.tokenName, derived.wallet.tokenName);
  compare("Settings address", settings?.address, derived.settings.address);
  compare("Settings NFT policy", settings?.policyId, derived.settings.policyId);
  compare("Settings NFT name", settings?.tokenName, derived.settings.tokenName);
  compare("tUSDM policy", record.tusdm?.policyId, derived.tusdm.policyId);
  compare("tUSDM asset name", record.tusdm?.assetName, derived.tusdm.assetName);

  // The links are not chain data, but a link to another transaction than the
  // one named next to it would mislead whoever follows it.
  const transactions = Array.isArray(record.transactions) ? record.transactions : [];
  for (const tx of transactions) {
    const hash = typeof tx?.txHash === "string" ? tx.txHash : "";
    compare(
      `explorer link of "${tx?.step}"`,
      tx?.explorer,
      /^[0-9a-f]{64}$/.test(hash)
        ? explorerTxUrl(derived.network, hash)
        : "(a link to a transaction hash of 64 hex digits)",
    );
  }
  return checks;
}
