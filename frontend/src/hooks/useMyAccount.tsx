import { createContext, type ReactNode, useContext, useMemo, useSyncExternalStore } from "react";

import { accountsStore } from "@/lib/accounts";
import { DEMO_ADDRESS, demoAccount } from "@/lib/demo";
import { chooseRecord, demoPeek } from "@/lib/myAccount";
import type { AccountRecord, AccountView, ConnectedWallet } from "@/types";

import { type AccountResult, useAccount } from "./useAccount";
import { type HistoryQuery, useHistory } from "./useHistory";
import { useSavedAccounts } from "./useSavedAccounts";
import { useWallet } from "./useWallet";

// The person's own account, read once for every page: the one the home page,
// the subscriptions and the activity show (lib/myAccount.ts says which). With
// no wallet it is the account chosen for the wallet view, which a browser that
// chose nothing starts with: the demo's. With a wallet it is that wallet's
// own, or none: the person starts from zero, and looks at the sample account
// only when they ask to.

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
  /** Whether a connected wallet looks at the sample account, by its own choice. */
  peekingDemo: boolean;
  /** A connected wallet with no account here: its view starts from zero. */
  empty: boolean;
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

  const peekingFor = useSyncExternalStore(demoPeek.subscribe, demoPeek.get);
  const peekingDemo = wallet !== null && peekingFor === wallet.address;
  const record = chooseRecord({
    accounts: saved.accounts,
    selected: saved.selected.wallet,
    walletKeys: wallet === null ? null : keys,
    demo: demoAccount(),
    peekingDemo,
  });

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
      peekingDemo,
      empty: wallet !== null && record === null,
      mine,
      history,
    }),
    [record, query, account, wallet, owned, peekingDemo, mine, history],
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
  demoPeek.set(null);
  accountsStore.save(record, "wallet");
}

/**
 * Show the sample account. With a wallet connected it is a look, which
 * `backToMine` ends; without one it becomes the account this browser shows.
 */
export function seeDemo(walletAddress: string | null): void {
  const demo = demoAccount();
  if (demo === null) return;
  if (walletAddress !== null) demoPeek.set(walletAddress);
  else showAsMine(demo);
}

/** Back from the sample account to the connected wallet's own view. */
export function backToMine(): void {
  demoPeek.set(null);
}
