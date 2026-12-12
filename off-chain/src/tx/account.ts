import {
  type BuildOptions,
  type BuiltTxData,
  type IFetcher,
  minCoin,
  output,
  toMeshUtxo,
  toUtxo,
  type TxBuilder,
  type Utxo,
  utxosAfter,
} from "@meshsdk/core";
import {
  launchParts,
  settingsDatumToData,
  walletConfigToData,
  walletMintParts,
} from "@contracts-library/meshjs";

import {
  type AccountInstance,
  type AccountParams,
  instantiate,
  instantiateSettings,
  type OutRef,
  type SettingsInstance,
  WALLET_TOKEN_NAME,
} from "../account.js";
import { OneSignError } from "../errors.js";
import {
  buildUnsigned,
  networkIdOf,
  type Payer,
  paymentKeyHash,
  type UnsignedTx,
} from "./common.js";

// Creating an account takes two transactions, in this order:
//
//   1. launch the Settings: members = [owner], threshold 1, with the owner's
//      key as the only one that may propose and apply changes;
//   2. mint the Smart Wallet, with `pull_permissions` (holding no permissions)
//      as its only spender and `owner_deposit` as its only depositor, and
//      register the stake credentials of both in the same transaction.
//
// Both use ContractsLibrary's own parts (`launchParts`, `walletMintParts`)
// unchanged. One transaction cannot hold both: the four scripts together are
// larger than a transaction may be.
//
// This module has no Node-only dependencies.

function sameRef(a: OutRef, b: OutRef): boolean {
  return a.txHash === b.txHash && a.outputIndex === b.outputIndex;
}

function cryptoRandomIndex(length: number): number {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0]! % length;
}

/**
 * Pick a UTxO for a one-shot mint randomly from the payer's ADA-only UTxOs
 * (or all non-excluded UTxOs if none is ADA-only), so the resulting script
 * hashes are not predictable ahead of submission (L2 mitigation).
 */
export function pickSeed(
  utxos: readonly Utxo[],
  exclude: readonly OutRef[] = [],
  random?: () => number,
): Utxo {
  const candidates = utxos.filter((utxo) => !exclude.some((ref) => sameRef(ref, utxo)));
  const adaOnly = candidates.filter((utxo) => Object.keys(utxo.value).length === 1);
  const pool = adaOnly.length > 0 ? adaOnly : candidates;
  if (pool.length === 0) {
    throw new OneSignError(
      "NO_SEED_UTXO",
      "The payer has no UTxO to spend as the seed of the one-shot mint",
    );
  }
  const index =
    random !== undefined
      ? Math.floor(Math.min(Math.max(random(), 0), 0.999999999) * pool.length)
      : cryptoRandomIndex(pool.length);
  return pool[index]!;
}

// ------------------------------------------------------------------ launch

export type LaunchSettingsInput = {
  /** Pays, and provides the seed UTxO. */
  payer: Payer;
  /** The user's payment key hash. Default: the key of the payer's address. */
  owner?: string;
  /** Minimum ms between proposing new `members` and applying them. */
  applyDelayMs: number;
  /**
   * How many merchants the Settings UTxO must have room for. Its datum grows
   * with every member and holds a second list while a change is pending, and
   * a propose or an apply cannot add ADA through the library's parts: the ADA
   * for the largest datum is locked at launch.
   */
  maxPermissions: number;
  /** Optional RNG in `[0, 1)` for deterministic tests. */
  random?: () => number;
};

export type LaunchSettingsTx = UnsignedTx & {
  owner: string;
  /** The UTxO the launch spends; with `owner`, it identifies the Settings. */
  settingsSeed: OutRef;
  settings: SettingsInstance;
};

/**
 * Build the transaction that launches the account's Settings: the wallet's
 * M-of-N floor, with `members = [owner]` and threshold 1. The owner's key is
 * the only one that may propose and apply changes to it.
 */
export async function buildLaunchSettings(
  builder: TxBuilder,
  input: LaunchSettingsInput,
): Promise<LaunchSettingsTx> {
  const networkId = networkIdOf(builder);
  const owner = input.owner ?? paymentKeyHash(input.payer.changeAddress);
  const seed = pickSeed(input.payer.utxos.map(toUtxo), [], input.random);
  const settingsSeed = { txHash: seed.txHash, outputIndex: seed.outputIndex };
  const settings = instantiateSettings(owner, settingsSeed, input.applyDelayMs, networkId);

  // The largest datum this Settings will ever hold: the owner and every
  // merchant as members, with a change of the same size pending.
  const everyone = Array.from({ length: 1 + input.maxPermissions }, () => owner);
  const fullConfig = walletConfigToData({ members: everyone, threshold: 1 });
  const { params } = await builder.chain();
  const minUtxoLovelace = minCoin(
    output({
      address: settings.address,
      value: { [settings.unit]: 1n },
      datum: {
        type: "inline",
        data: settingsDatumToData({
          current: fullConfig,
          next: fullConfig,
          nextApply: Number.MAX_SAFE_INTEGER,
        }),
      },
    }),
    params,
  );

  const parts = launchParts({
    script: settings.script,
    seedUtxo: toMeshUtxo(seed),
    datum: {
      current: walletConfigToData({ members: [owner], threshold: 1 }),
      next: null,
      nextApply: null,
    },
    applyAuth: { kind: "key", hash: owner },
    networkId,
    minUtxoLovelace,
  });
  const tx = await buildUnsigned(builder, parts, input.payer);
  return { ...tx, owner, settingsSeed, settings };
}

// -------------------------------------------------------------------- mint

/** Whether the stake credential of each delegate is registered already. */
export type DelegateRegistration = {
  /** `undefined` when the provider cannot tell. */
  pullPermissions: boolean | undefined;
  ownerDeposit: boolean | undefined;
};

function isNotFound(error: unknown): boolean {
  const text = typeof error === "string" ? error : JSON.stringify(error ?? "");
  return /"status(_code)?":\s*404\b/.test(text) || /\b404\b.*not found/i.test(text);
}

/**
 * Whether the stake credential behind `rewardAddress` is registered, as far
 * as the provider can tell. A Blockfrost-compatible `accounts/{address}`
 * answers with `active`; an indexer that leaves it out gives `undefined`.
 */
export async function isCredentialRegistered(
  fetcher: Pick<IFetcher, "get">,
  rewardAddress: string,
): Promise<boolean | undefined> {
  try {
    const account = await fetcher.get(`accounts/${rewardAddress}`);
    return typeof account?.active === "boolean" ? account.active : undefined;
  } catch (error) {
    // Never seen on chain: not registered.
    return isNotFound(error) ? false : undefined;
  }
}

/** Read whether the delegates of an account are registered already. */
export async function fetchDelegateRegistration(
  fetcher: Pick<IFetcher, "get">,
  instance: AccountInstance,
): Promise<DelegateRegistration> {
  const [pullPermissions, ownerDeposit] = await Promise.all([
    isCredentialRegistered(fetcher, instance.pullPermissions.rewardAddress),
    isCredentialRegistered(fetcher, instance.ownerDeposit.rewardAddress),
  ]);
  return { pullPermissions, ownerDeposit };
}

/**
 * The error of known limitation L2 (`docs/design.md`, section 10): someone
 * registered a delegate's stake credential before the wallet existed, so the
 * mint, which must register it itself, can no longer succeed.
 *
 * `details.walletSeed` is the seed that gave the scripts those hashes: mint
 * again with it in `avoidSeeds`.
 */
export function credentialAlreadyRegistered(
  scripts: readonly string[],
  account: AccountParams,
  instance: AccountInstance,
): OneSignError {
  return new OneSignError(
    "CREDENTIAL_ALREADY_REGISTERED",
    `The stake credential of ${scripts.join(" and ")} is already registered, so this ` +
      "wallet cannot be minted: its mint has to register that credential itself. " +
      "No funds are at risk, since the wallet does not exist yet. Mint it again " +
      "from another seed UTxO, which gives the wallet and both scripts new " +
      "hashes; the Settings that was launched can be kept.",
    {
      scripts,
      walletSeed: account.walletSeed,
      pullPermissions: instance.pullPermissions.rewardAddress,
      ownerDeposit: instance.ownerDeposit.rewardAddress,
    },
  );
}

/** Everything an error says, its cause included. */
function errorText(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) {
    const cause = (error as { cause?: unknown }).cause;
    return `${error.message} ${cause === undefined ? "" : errorText(cause)}`;
  }
  return JSON.stringify(error ?? "");
}

/**
 * Limitation L2 seen at submission, for a provider that could not tell
 * beforehand: when `error` is the ledger refusing to register a stake
 * credential that is registered already, the same error
 * `buildMintWallet` raises when it knows in advance; `null` for any other
 * failure.
 */
export function mintRefusedAsRegistered(
  error: unknown,
  mint: Pick<MintWalletTx, "account" | "instance">,
): OneSignError | null {
  const text = errorText(error);
  if (!/StakeKeyRegisteredDELEG|StakeKeyAlreadyRegistered/.test(text)) return null;
  const { instance } = mint;
  // The ledger names the credential it found registered.
  const named = [
    text.includes(instance.pullPermissions.scriptHash) && "pull_permissions",
    text.includes(instance.ownerDeposit.scriptHash) && "owner_deposit",
  ].filter((name): name is string => name !== false);
  return credentialAlreadyRegistered(
    named.length > 0 ? named : ["pull_permissions or owner_deposit"],
    mint.account,
    instance,
  );
}

export type MintWalletInput = {
  /** Pays, and provides the seed UTxO. */
  payer: Payer;
  /** The user's payment key hash. */
  owner: string;
  /** The seed of the account's Settings, launched before. */
  settingsSeed: OutRef;
  /** The apply delay the Settings was launched with, in ms. */
  applyDelayMs: number;
  /** Minimum period of a permission, in ms. */
  minPeriodMs: number;
  /** Cap on the number of permissions. */
  maxPermissions: number;
  /**
   * Whether each delegate's stake credential is registered already. Default:
   * read through the builder's provider, for the hashes this mint gives them.
   */
  registration?: DelegateRegistration;
  /**
   * The transaction that launches the Settings, when it was built and is not
   * on chain yet: the mint then avoids its inputs and may spend its change.
   */
  after?: BuiltTxData;
  /**
   * UTxOs not to spend as the seed: the seeds of earlier attempts whose
   * scripts turned out to be registered already (limitation L2).
   */
  avoidSeeds?: readonly OutRef[];
  /** Optional RNG in `[0, 1)` for deterministic tests. */
  random?: () => number;
};

export type MintWalletTx = UnsignedTx & {
  /** What to keep: every script of the account derives from it. */
  account: AccountParams;
  instance: AccountInstance;
};

/**
 * Build the transaction that mints the account's Smart Wallet. Its datum
 * lists `pull_permissions`, with the empty permission list, as the only
 * spender and `owner_deposit` as the only depositor, and the transaction
 * registers the stake credentials of both.
 *
 * The wallet starts with the minimum ADA. Deposit before adding permissions:
 * each one makes the datum larger, and a spend cannot add ADA to the wallet.
 *
 * @throws OneSignError CREDENTIAL_ALREADY_REGISTERED when either delegate's
 *   credential is registered already (limitation L2): build again with
 *   `details.walletSeed` in `avoidSeeds`, so that another seed is spent.
 */
export async function buildMintWallet(
  builder: TxBuilder,
  input: MintWalletInput,
): Promise<MintWalletTx> {
  const networkId = networkIdOf(builder);
  const payerUtxos: readonly Utxo[] = input.payer.utxos.map(toUtxo);
  // Once the launch lands, its inputs are gone and its change is there.
  const available =
    input.after === undefined ? payerUtxos : utxosAfter(payerUtxos, input.after);
  const seed = pickSeed(
    available,
    [input.settingsSeed, ...(input.avoidSeeds ?? [])],
    input.random,
  );

  const account: AccountParams = {
    owner: input.owner,
    settingsSeed: input.settingsSeed,
    applyDelayMs: input.applyDelayMs,
    walletSeed: { txHash: seed.txHash, outputIndex: seed.outputIndex },
    minPeriodMs: input.minPeriodMs,
    maxPermissions: input.maxPermissions,
  };
  const instance = instantiate(account, networkId);

  const registration =
    input.registration ??
    (builder.provider === undefined
      ? { pullPermissions: undefined, ownerDeposit: undefined }
      : await fetchDelegateRegistration(builder.provider, instance));
  const registered = [
    registration.pullPermissions === true && "pull_permissions",
    registration.ownerDeposit === true && "owner_deposit",
  ].filter((name): name is string => name !== false);
  if (registered.length > 0) {
    throw credentialAlreadyRegistered(registered, account, instance);
  }

  const parts = walletMintParts({
    script: instance.wallet.script,
    walletTokenName: WALLET_TOKEN_NAME,
    seedUtxo: toMeshUtxo(seed),
    datum: {
      // The initial state of `pull_permissions` is the empty list; the marker
      // of the stateless `owner_deposit` is 0.
      spenders: [{ scriptHash: instance.pullPermissions.scriptHash, data: [] }],
      depositors: [{ scriptHash: instance.ownerDeposit.scriptHash, data: 0 }],
    },
    admin: { kind: "key", hash: input.owner },
    registerScripts: [instance.pullPermissions.script, instance.ownerDeposit.script],
    networkId,
  });
  const options: Omit<BuildOptions, "payer"> =
    input.after === undefined ? {} : { after: input.after };
  const tx = await buildUnsigned(builder, parts, input.payer, options);
  return { ...tx, account, instance };
}

// ---------------------------------------------------------- create account

export type CreateAccountInput = {
  /** Pays for both transactions and provides both seed UTxOs. */
  payer: Payer;
  /** The user's payment key hash. Default: the key of the payer's address. */
  owner?: string;
  /** Minimum ms between proposing new `members` and applying them. */
  applyDelayMs: number;
  /** Minimum period of a permission, in ms. */
  minPeriodMs: number;
  /** Cap on the number of permissions. */
  maxPermissions: number;
  /** See `MintWalletInput.registration`. */
  registration?: DelegateRegistration;
  /** Optional RNG in `[0, 1)` for deterministic tests. */
  random?: () => number;
};

export type CreateAccountTxs = {
  /** First transaction: launches the Settings. */
  launch: LaunchSettingsTx;
  /** Second transaction: mints the wallet. Submit it after `launch`. */
  mint: MintWalletTx;
  /** What to keep: every script of the account derives from it. */
  account: AccountParams;
  instance: AccountInstance;
};

/**
 * Build both transactions that create an account, from one read of the
 * payer's UTxOs. The mint is built on top of the launch, so the two must be
 * submitted in order; the second may follow the first at once.
 *
 * To build them one at a time, waiting for the first to be on chain, call
 * `buildLaunchSettings` and then `buildMintWallet`.
 */
export async function buildCreateAccount(
  builder: TxBuilder,
  input: CreateAccountInput,
): Promise<CreateAccountTxs> {
  const launch = await buildLaunchSettings(builder, {
    payer: input.payer,
    owner: input.owner,
    applyDelayMs: input.applyDelayMs,
    maxPermissions: input.maxPermissions,
    random: input.random,
  });
  const mint = await buildMintWallet(builder, {
    payer: input.payer,
    owner: launch.owner,
    settingsSeed: launch.settingsSeed,
    applyDelayMs: input.applyDelayMs,
    minPeriodMs: input.minPeriodMs,
    maxPermissions: input.maxPermissions,
    registration: input.registration,
    after: launch.built,
    random: input.random,
  });
  return { launch, mint, account: mint.account, instance: mint.instance };
}
