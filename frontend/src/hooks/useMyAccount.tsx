import { createContext, type ReactNode, useContext, useMemo } from "react";

import { accountsStore } from "@/lib/accounts";
import { DEMO_ADDRESS } from "@/lib/demo";
import type { AccountRecord, AccountView, ConnectedWallet } from "@/types";

import { type AccountResult, useAccount } from "./useAccount";
import { type HistoryQuery, useHistory } from "./useHistory";
import { useSavedAccounts } from "./useSavedAccounts";
import { useWallet } from "./useWallet";

// The person's own account, read once for every page: the one the home page,
// the subscriptions and the activity show. It is the account chosen for the
// wallet view, which a browser that chose nothing starts with: the demo's.

export type MyAccount = {
  record: AccountRecord | null;
  query: AccountResult;
  /** The account as last read, whatever the state of the latest read. */
  account: AccountView | null;
  /** The connected wallet, when one is. */
  wallet: ConnectedWallet | null;
  /** Whether the connected wallet is the account's owner: it can act on it. */
  owned: boolean;
  /** Whether it is the demo's account, which this browser only looks at. */
  isDemo: boolean;
  /** The accounts this browser knows that the connected wallet owns. */
  mine: readonly AccountRecord[];
  /** The account's latest transactions, read again when it changes. */
  history: HistoryQuery;
};

const Context = createContext<MyAccount | null>(null);

export function MyAccountProvider({ children }: { children: ReactNode }) {
  const saved = useSavedAccounts();
  const walletState = useWallet();
  const wallet = walletState.status === "connected" ? walletState.wallet : null;
  const keys = wallet?.keyHashes ?? [];
  const mine = saved.accounts.filter((record) => keys.includes(record.params.owner));

  const selected = saved.accounts.find((record) => record.address === saved.selected.wallet) ?? null;
  // A wallet that owns an account here sees its own, not the demo's.
  const record =
    selected !== null && (wallet === null || keys.includes(selected.params.owner) || mine.length === 0)
      ? selected
      : (mine[0] ?? selected);

  const query = useAccount(record);
  const account = query.status === "ready" ? query.account : null;
  const owned = record !== null && keys.includes(record.params.owner);
  const history = useHistory(record, account?.lastTxHash ?? null);

  const value = useMemo<MyAccount>(
    () => ({
      record,
      query,
      account,
      wallet,
      owned,
      isDemo: record?.address === DEMO_ADDRESS,
      mine,
      history,
    }),
    [record, query, account, wallet, owned, mine, history],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useMyAccount(): MyAccount {
  const value = useContext(Context);
  if (value === null) throw new Error("useMyAccount outside MyAccountProvider");
  return value;
}

/** Make `record` the account the app shows. */
export function showAsMine(record: AccountRecord): void {
  accountsStore.save(record, "wallet");
}
