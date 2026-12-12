import { type IFetcher, minCoin, output, type TxBuilder, type UTxO } from "@meshsdk/core";
import { type SettingsDatum, walletDatumToData } from "@contracts-library/meshjs";

import type { AccountInstance } from "./account.js";
import {
  decodeSettingsDatum,
  decodeWalletDatum,
  type DelegateEntry,
  type Permission,
  permissionFromJson,
  permissionsFromJson,
  type PlutusJson,
  plutusJsonToData,
  unitOf,
  withLastPeriod,
} from "./codec.js";
import { OneSignError } from "./errors.js";
import {
  type PullRefusal,
  type PullWindow,
  pullWindow,
  type PullWindowOptions,
  type SlotClock,
} from "./time.js";
import { assetsOf, subtractValue, type Value, valueOf } from "./value.js";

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
  /** Entries in the permission list that failed to decode (when lenient mode is enabled). */
  unreadablePermissions: { index: number; reason: string }[];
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
function hasSingleNft(utxo: UTxO, unit: string): boolean {
  return (
    utxo.output.amount.filter((a) => a.unit === unit).reduce((sum, a) => sum + BigInt(a.quantity), 0n) ===
    1n
  );
}

export type DecodeAccountOptions = {
  /** Skip unreadable permission entries and report them in `unreadablePermissions` instead of throwing. */
  allowUnreadablePermissions?: boolean;
};

export function decodeAccountState(
  instance: AccountInstance,
  snapshot: AccountSnapshot,
  clock: SlotClock,
  charge?: PullWindowOptions,
  options?: DecodeAccountOptions,
): AccountState {
  const { walletUtxo, settingsUtxo, now } = snapshot;
  if (!Number.isFinite(now) || now <= 0) {
    throw new OneSignError("INVALID_ARGUMENT", "snapshot.now must be a positive finite number");
  }
  if (walletUtxo.output.address !== instance.wallet.address || !hasSingleNft(walletUtxo, instance.wallet.unit)) {
    throw new OneSignError(
      "UNEXPECTED_DATUM",
      "The wallet UTxO does not sit at the account's wallet address with its NFT",
    );
  }
  if (
    settingsUtxo.output.address !== instance.settings.address ||
    !hasSingleNft(settingsUtxo, instance.settings.unit)
  ) {
    throw new OneSignError(
      "UNEXPECTED_DATUM",
      "The Settings UTxO does not sit at the account's Settings address with its NFT",
    );
  }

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

  const unreadablePermissions: { index: number; reason: string }[] = [];
  let permissions: PermissionState[];
  if (options?.allowUnreadablePermissions) {
    permissions = [];
    for (let index = 0; index < spender.json.list.length; index++) {
      try {
        const permission = permissionFromJson(spender.json.list[index]!, instance.networkId);
        permissions.push({
          ...permission,
          index,
          pullerIsMember: members.includes(permission.puller),
          charge: pullWindow(permission, now, clock, charge),
        });
      } catch (error) {
        if (error instanceof OneSignError && error.code === "UNEXPECTED_DATUM") {
          unreadablePermissions.push({ index, reason: error.message });
        } else {
          throw error;
        }
      }
    }
  } else {
    permissions = permissionsFromJson(spender.json, instance.networkId).map(
      (permission, index): PermissionState => ({
        ...permission,
        index,
        pullerIsMember: members.includes(permission.puller),
        charge: pullWindow(permission, now, clock, charge),
      }),
    );
  }

  return {
    instance,
    now,
    walletUtxo,
    settingsUtxo,
    value,
    lovelace,
    tokens,
    permissions,
    unreadablePermissions,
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
 * Lovelace shortfall (if any) preventing a `Pull` at `index` for `period`
 * because the updated `last_period` increases the wallet datum's min-ADA.
 */
export async function pullAdaShortfall(
  builder: TxBuilder,
  state: AccountState,
  index: number,
  period: number,
): Promise<bigint> {
  const permission = state.permissions.find((p) => p.index === index);
  const entry = state.permissionsJson[index];
  if (permission === undefined || entry === undefined) return 0n;
  const remaining = subtractValue(state.value, {
    [unitOf(permission.asset)]: permission.amount,
  });
  const nextPermissions = state.permissionsJson.map((item, i) =>
    plutusJsonToData(i === index ? withLastPeriod(item, period) : item),
  );
  const datum = walletDatumToData({
    spenders: [
      { scriptHash: state.instance.pullPermissions.scriptHash, data: nextPermissions },
    ],
    depositors: [
      { scriptHash: state.depositor.scriptHash, data: state.depositor.data },
    ],
  });
  const { params } = await builder.chain();
  const needed = minCoin(
    output({
      address: state.walletUtxo.output.address,
      value: assetsOf(remaining),
      datum: { type: "inline", data: datum },
    }),
    params,
  );
  return needed > state.lovelace ? needed - state.lovelace : 0n;
}

/**
 * The chain's "now": the time of its latest block, POSIX ms. Validity ranges
 * built from it never start ahead of the slot the node checks them against,
 * as the local clock can while the next block is pending.
 */
export async function chainTime(fetcher: IFetcher): Promise<number> {
  const block = await fetcher.get("blocks/latest");
  const time = Number(block?.time);
  if (!Number.isFinite(time) || time <= 0) {
    throw new Error("The provider returned an invalid latest block time");
  }
  return time * 1000;
}

function isNotFoundError(error: unknown): boolean {
  if (typeof error === "object" && error !== null) {
    const rec = error as { status?: unknown; response?: { status?: unknown }; message?: unknown };
    if (rec.status === 404 || rec.response?.status === 404) return true;
    if (typeof rec.message === "string" && /\b404\b|not found/i.test(rec.message)) return true;
  }
  if (typeof error === "string" && /\b404\b|not found/i.test(error)) return true;
  return false;
}

/** The UTxO at `address` that holds the NFT `unit` and an inline datum. */
async function findNftUtxo(
  fetcher: IFetcher,
  address: string,
  unit: string,
): Promise<UTxO | undefined> {
  const utxos = await fetcher.fetchAddressUTxOs(address, unit);
  if (utxos.length === 0 && typeof fetcher.get === "function") {
    try {
      await fetcher.get(`addresses/${address}/utxos/${unit}`);
    } catch (error) {
      if (isNotFoundError(error)) return undefined;
      throw error;
    }
  }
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
