import {
  type AccountParams,
  MAX_APPLY_DELAY_MS,
  MAX_PERMISSIONS_LIMIT,
} from "@off-chain/account.js";
import { hasBundledBlueprint } from "@off-chain/blueprint.js";
import type { AssetId } from "@off-chain/codec.js";

import { configuredTusdm, NETWORK } from "@/config/network";
import type { AccountRecord, PendingAccount } from "@/types";

import { demoAccount } from "./demo";
import { instanceOf } from "./onesign";

// The accounts this browser knows, kept in its local storage: the one shown
// in "My wallet" and the customers of the merchant view. What is kept is
// public chain data (the six parameters of each account), never a key.
//
// A browser that has kept nothing yet starts with the demo account of
// `deployments/preprod.json` (`lib/demo.ts`), shown in both views.

/** The two places an account is chosen for. */
export type AccountRole = "wallet" | "merchant";

export type SavedAccounts = {
  accounts: readonly AccountRecord[];
  /** The address of the account each view shows, or null for none. */
  selected: Readonly<Record<AccountRole, string | null>>;
};

const EMPTY: SavedAccounts = { accounts: [], selected: { wallet: null, merchant: null } };

export const STORAGE_KEY = "onesign.accounts.v1";

type KeyValueStore = Pick<Storage, "getItem" | "setItem">;
type RemovableStore = KeyValueStore & Pick<Storage, "removeItem">;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isLowerHex = (value: unknown, bytes: number): value is string =>
  typeof value === "string" && new RegExp(`^[0-9a-f]{${bytes * 2}}$`).test(value);

function validOutRef(value: unknown): value is AccountParams["settingsSeed"] {
  return (
    isRecord(value) &&
    isLowerHex(value.txHash, 32) &&
    typeof value.outputIndex === "number" &&
    Number.isSafeInteger(value.outputIndex) &&
    value.outputIndex >= 0
  );
}

function validParams(value: unknown): value is AccountParams {
  if (!isRecord(value)) return false;
  const { owner, settingsSeed, walletSeed, applyDelayMs, minPeriodMs, maxPermissions } = value;
  return (
    isLowerHex(owner, 28) &&
    validOutRef(settingsSeed) &&
    validOutRef(walletSeed) &&
    typeof applyDelayMs === "number" &&
    Number.isSafeInteger(applyDelayMs) &&
    applyDelayMs >= 0 &&
    applyDelayMs <= MAX_APPLY_DELAY_MS &&
    typeof minPeriodMs === "number" &&
    Number.isSafeInteger(minPeriodMs) &&
    minPeriodMs > 0 &&
    typeof maxPermissions === "number" &&
    Number.isSafeInteger(maxPermissions) &&
    maxPermissions > 0 &&
    maxPermissions <= MAX_PERMISSIONS_LIMIT
  );
}

function validAsset(value: unknown): AssetId | null {
  if (!isRecord(value)) return null;
  const { policyId, assetName } = value;
  if (!isLowerHex(policyId, 28) || typeof assetName !== "string") return null;
  if (!/^([0-9a-f]{2}){0,32}$/.test(assetName)) return null;
  return { policyId, assetName };
}

/** What was stored, when it still has the shape this version writes. */
function parseStored(text: string | null): SavedAccounts {
  if (text === null) return EMPTY;
  try {
    const stored: unknown = JSON.parse(text);
    if (!isRecord(stored) || !Array.isArray(stored.accounts)) return EMPTY;
    const blueprint = hasBundledBlueprint();
    const accounts: AccountRecord[] = [];
    for (const raw of stored.accounts) {
      if (!isRecord(raw) || typeof raw.address !== "string" || !validParams(raw.params)) continue;
      if (blueprint) {
        try {
          if (instanceOf(raw.params).wallet.address !== raw.address) continue;
        } catch {
          continue;
        }
      }
      accounts.push({
        address: raw.address,
        params: raw.params,
        // A stored record does not choose the token either (audit OS-03).
        tusdm: configuredTusdm(validAsset(raw.tusdm)),
      });
    }
    const known = (address: unknown) =>
      typeof address === "string" && accounts.some((account) => account.address === address)
        ? address
        : null;
    const selected = isRecord(stored.selected) ? stored.selected : {};
    return {
      accounts,
      selected: { wallet: known(selected.wallet), merchant: known(selected.merchant) },
    };
  } catch {
    return EMPTY;
  }
}

/**
 * An account as a file: what `parseAccountRecord` reads back, with the address
 * it checks the parameters against. The parameters are kept nowhere but this
 * browser, so this file is how an account is opened anywhere else (audit OS-04).
 */
export function accountFileText(record: AccountRecord): string {
  return JSON.stringify(
    {
      network: NETWORK,
      wallet: { address: record.address },
      parameters: record.params,
      ...(record.tusdm === null ? {} : { tusdm: record.tusdm }),
    },
    null,
    2,
  );
}

/** Have the browser save an account's file. */
export function downloadAccount(record: AccountRecord): void {
  const url = URL.createObjectURL(new Blob([accountFileText(record)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `onesign-account-${record.address.slice(-8)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Whether saving `record` replaces a kept account of the same address with
 * other parameters: two of the six do not change the address (audit OS-04, OS-22).
 */
export function replacesAnother(saved: SavedAccounts, record: AccountRecord): boolean {
  const kept = saved.accounts.find((account) => account.address === record.address);
  return kept !== undefined && JSON.stringify(kept.params) !== JSON.stringify(record.params);
}

export type AccountsStore = {
  get(): SavedAccounts;
  subscribe(listener: () => void): () => void;
  /** Keep an account, and show it in the view of `role` when one is given. */
  save(record: AccountRecord, role?: AccountRole): void;
  /** Forget an account. A view that showed it shows none. */
  remove(address: string): void;
  /** Choose the account a view shows; null for none. */
  select(role: AccountRole, address: string | null): void;
};

/**
 * A store of accounts over `storage`. Without a storage (or with one that
 * refuses to be written) the accounts last as long as the page.
 *
 * @param initial The account a browser that has kept nothing starts with,
 *   shown in both views. It is not written until something changes: a
 *   browser that never touched its accounts follows the record it came from.
 */
export function createAccountsStore(
  storage: KeyValueStore | null,
  initial: AccountRecord | null = null,
): AccountsStore {
  let state = EMPTY;
  try {
    const stored = storage?.getItem(STORAGE_KEY) ?? null;
    state =
      stored === null && initial !== null
        ? {
            accounts: [initial],
            selected: { wallet: initial.address, merchant: initial.address },
          }
        : parseStored(stored);
  } catch {
    // A storage that cannot be read is an empty one.
  }
  const listeners = new Set<() => void>();

  const commit = (next: SavedAccounts) => {
    state = next;
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Kept in memory only.
    }
    for (const listener of listeners) listener();
  };

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    save(record, role) {
      const others = state.accounts.filter((account) => account.address !== record.address);
      commit({
        accounts: [...others, record],
        selected: role === undefined ? state.selected : { ...state.selected, [role]: record.address },
      });
    },
    remove(address) {
      const keep = (selected: string | null) => (selected === address ? null : selected);
      commit({
        accounts: state.accounts.filter((account) => account.address !== address),
        selected: {
          wallet: keep(state.selected.wallet),
          merchant: keep(state.selected.merchant),
        },
      });
    },
    select(role, address) {
      if (address !== null && !state.accounts.some((account) => account.address === address)) {
        return;
      }
      commit({ ...state, selected: { ...state.selected, [role]: address } });
    },
  };
}

function browserStorage(): RemovableStore | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** The accounts of this browser. */
export const accountsStore = createAccountsStore(browserStorage(), demoAccount());

// ------------------------------------------------- an account left halfway

export const CREATING_KEY = "onesign.creating.v1";

/** What was stored about an account being created, when it has that shape. */
export function parsePendingAccount(text: string | null): PendingAccount | null {
  if (text === null) return null;
  try {
    const stored: unknown = JSON.parse(text);
    if (!isRecord(stored) || !validOutRef(stored.settingsSeed)) return null;
    const { owner, settingsSeed, applyDelayMs, minPeriodMs, maxPermissions, launchTxHash } = stored;
    if (
      !isLowerHex(owner, 28) ||
      !isLowerHex(launchTxHash, 32) ||
      typeof applyDelayMs !== "number" ||
      !Number.isSafeInteger(applyDelayMs) ||
      applyDelayMs < 0 ||
      applyDelayMs > MAX_APPLY_DELAY_MS ||
      typeof minPeriodMs !== "number" ||
      !Number.isSafeInteger(minPeriodMs) ||
      minPeriodMs <= 0 ||
      typeof maxPermissions !== "number" ||
      !Number.isSafeInteger(maxPermissions) ||
      maxPermissions <= 0 ||
      maxPermissions > MAX_PERMISSIONS_LIMIT
    ) {
      return null;
    }
    return { owner, settingsSeed, applyDelayMs, minPeriodMs, maxPermissions, launchTxHash };
  } catch {
    return null;
  }
}

/**
 * The account this browser was creating when it last stopped: its Settings
 * was sent, its wallet was not minted. Creating an account takes two
 * transactions, and the second needs what the first one was made from.
 */
export const pendingAccount = {
  get(storage: Pick<Storage, "getItem"> | null = browserStorage()): PendingAccount | null {
    try {
      return parsePendingAccount(storage?.getItem(CREATING_KEY) ?? null);
    } catch {
      return null;
    }
  },
  set(pending: PendingAccount | null, storage: RemovableStore | null = browserStorage()): void {
    try {
      if (pending === null) storage?.removeItem(CREATING_KEY);
      else storage?.setItem(CREATING_KEY, JSON.stringify(pending));
    } catch {
      // The account then has to be created in one go.
    }
  },
};
