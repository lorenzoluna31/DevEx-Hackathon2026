import type { IFetcher, UTxO } from "@meshsdk/core";
import type { SettingsDatum } from "@contracts-library/meshjs";

import type { AccountInstance } from "./account.js";
import {
  decodeSettingsDatum,
  decodeWalletDatum,
  type DelegateEntry,
  type Permission,
  permissionsFromJson,
  type PlutusJson,
} from "./codec.js";
import { OneSignError } from "./errors.js";
import {
  type PullRefusal,
  type PullWindow,
  pullWindow,
  type PullWindowOptions,
  type SlotClock,
} from "./time.js";
import { type Value, valueOf } from "./value.js";

// Reading an account: the wallet UTxO and its Settings UTxO, decoded into what
// a person or a builder needs. `decodeAccountState` is pure (data in, data
// out); `fetchAccountState` reads the two UTxOs and the chain's time first.
//
// This module has no Node-only dependencies.

/** A permission as the wallet holds it, with what can be done with it now. */
export type PermissionState = Permission & {
  /** Its position in the list: the `index` of `Pull` and `Revoke`. */
  index: number;
  /**
   * Whether the puller is in the wallet's `members`. Until the proposal that
   * adds it is applied, the wallet itself refuses its charges.
   */
  pullerIsMember: boolean;
  /**
   * Whether it can be charged at `now` and with which validity range, or why
   * not and when the next period becomes chargeable.
   */
  charge: PullWindow | PullRefusal;
};

/** A change of `members` that was proposed and not applied yet. */
export type PendingMembers = {
  members: string[];
  threshold: number;
  /** The earliest time (POSIX ms) it can be applied. */
  applyAfter: number;
};

/** Everything read from the chain about one account, at one time. */
export type AccountState = {
  instance: AccountInstance;
  /** The time (POSIX ms) the state was read for: the chain's latest block. */
  now: number;
  walletUtxo: UTxO;
  settingsUtxo: UTxO;
  /** Everything the wallet UTxO holds, its own NFT included. */
  value: Value;
  /** The ADA the wallet holds, in lovelace. */
  lovelace: bigint;
  /** The tokens the wallet holds, by unit, without its own NFT. */
  tokens: Value;
  permissions: PermissionState[];
  /** The permissions as the datum holds them, in the same order. */
  permissionsJson: PlutusJson[];
  /** The wallet's `owner_deposit` entry, written back unchanged. */
  depositor: DelegateEntry;
  /** The wallet's M-of-N floor: who may sign a spend at all. */
  members: string[];
  threshold: number;
  pendingMembers: PendingMembers | null;
  /** The Settings datum as the library's parts take it. */
  settingsDatum: SettingsDatum;
};

/** The UTxOs of an account and the time they were read at. */
export type AccountSnapshot = {
  walletUtxo: UTxO;
  settingsUtxo: UTxO;
  /** POSIX ms: the time of the chain's latest block. */
  now: number;
};

function inlineDatum(utxo: UTxO, what: string): string {
  const datum = utxo.output.plutusData;
  if (datum === undefined) {
    throw new OneSignError("UNEXPECTED_DATUM", `The ${what} UTxO has no inline datum`);
  }
  return datum;
}

/**
 * Decode an account from its two UTxOs.
 *
 * The wallet must be laid out as OneSign mints it: `pull_permissions` its only
 * spender and `owner_deposit` its only depositor. Anything else is refused,
 * since the builders would then write a datum the scripts reject.
 *
 * @param clock The slot clock of the network (a MeshJS `TxBuilder` is one),
 *   used to say which period each permission can be charged for at `now`.
 * @param charge How the validity range of a charge is chosen (`pullWindow`).
 */
export function decodeAccountState(
  instance: AccountInstance,
  snapshot: AccountSnapshot,
  clock: SlotClock,
  charge?: PullWindowOptions,
): AccountState {
  const { walletUtxo, settingsUtxo, now } = snapshot;

  const wallet = decodeWalletDatum(inlineDatum(walletUtxo, "wallet"));
  const [spender, ...otherSpenders] = wallet.spenders;
  const [depositor, ...otherDepositors] = wallet.depositors;
  if (
    spender?.scriptHash !== instance.pullPermissions.scriptHash ||
    depositor?.scriptHash !== instance.ownerDeposit.scriptHash ||
    otherSpenders.length > 0 ||
    otherDepositors.length > 0
  ) {
    throw new OneSignError(
      "UNEXPECTED_DATUM",
      "The wallet is not laid out as OneSign mints it: pull_permissions as " +
        "its only spender and owner_deposit as its only depositor",
    );
  }
  if (!("list" in spender.json)) {
    throw new OneSignError("UNEXPECTED_DATUM", "The permission list is not a list");
  }

  const settings = decodeSettingsDatum(inlineDatum(settingsUtxo, "Settings"));
  const members = settings.current.members;

  const value = valueOf(walletUtxo.output.amount);
  const { lovelace = 0n, [instance.wallet.unit]: _nft, ...tokens } = value;

  const permissions = permissionsFromJson(spender.json, instance.networkId).map(
    (permission, index): PermissionState => ({
      ...permission,
      index,
      pullerIsMember: members.includes(permission.puller),
      charge: pullWindow(permission, now, clock, charge),
    }),
  );

  return {
    instance,
    now,
    walletUtxo,
    settingsUtxo,
    value,
    lovelace,
    tokens,
    permissions,
    permissionsJson: spender.json.list,
    depositor,
    members,
    threshold: settings.current.threshold,
    pendingMembers:
      settings.next !== null && settings.nextApply !== null
        ? {
            members: settings.next.members,
            threshold: settings.next.threshold,
            applyAfter: settings.nextApply,
          }
        : null,
    settingsDatum: settings.datum,
  };
}

/**
 * The chain's "now": the time of its latest block, POSIX ms. Validity ranges
 * built from it never start ahead of the slot the node checks them against,
 * as the local clock can while the next block is pending.
 */
export async function chainTime(fetcher: IFetcher): Promise<number> {
  const block = await fetcher.get("blocks/latest");
  const time = Number(block?.time);
  if (!Number.isFinite(time)) {
    throw new OneSignError("ACCOUNT_NOT_FOUND", "The provider returned no latest block");
  }
  return time * 1000;
}

/** The UTxO at `address` that holds the NFT `unit` and an inline datum. */
async function findNftUtxo(
  fetcher: IFetcher,
  address: string,
  unit: string,
): Promise<UTxO | undefined> {
  const utxos = await fetcher.fetchAddressUTxOs(address, unit);
  return utxos.find(
    (utxo) =>
      utxo.output.plutusData !== undefined &&
      utxo.output.amount.some((asset) => asset.unit === unit),
  );
}

/** The wallet UTxO of an account, or undefined if it is not on chain. */
export function findWalletUtxo(
  fetcher: IFetcher,
  instance: AccountInstance,
): Promise<UTxO | undefined> {
  return findNftUtxo(fetcher, instance.wallet.address, instance.wallet.unit);
}

/** The Settings UTxO of an account, or undefined if it is not on chain. */
export function findSettingsUtxo(
  fetcher: IFetcher,
  instance: Pick<AccountInstance, "settings">,
): Promise<UTxO | undefined> {
  return findNftUtxo(fetcher, instance.settings.address, instance.settings.unit);
}

/** Read the two UTxOs of an account and the chain's time. */
export async function fetchAccountSnapshot(
  fetcher: IFetcher,
  instance: AccountInstance,
): Promise<AccountSnapshot> {
  const [walletUtxo, settingsUtxo, now] = await Promise.all([
    findWalletUtxo(fetcher, instance),
    findSettingsUtxo(fetcher, instance),
    chainTime(fetcher),
  ]);
  if (walletUtxo === undefined) {
    throw new OneSignError(
      "ACCOUNT_NOT_FOUND",
      `No wallet UTxO at ${instance.wallet.address}: the account was not created on this network, or was closed`,
    );
  }
  if (settingsUtxo === undefined) {
    throw new OneSignError(
      "ACCOUNT_NOT_FOUND",
      `No Settings UTxO at ${instance.settings.address}: the account was not created on this network`,
    );
  }
  return { walletUtxo, settingsUtxo, now };
}

/**
 * Read an account from the chain: its permissions decoded, its balance, and
 * for each permission the next period that can be charged.
 *
 * @param clock The slot clock of the network (a MeshJS `TxBuilder` is one).
 */
export async function fetchAccountState(
  fetcher: IFetcher,
  instance: AccountInstance,
  clock: SlotClock,
  charge?: PullWindowOptions,
): Promise<AccountState> {
  return decodeAccountState(
    instance,
    await fetchAccountSnapshot(fetcher, instance),
    clock,
    charge,
  );
}
