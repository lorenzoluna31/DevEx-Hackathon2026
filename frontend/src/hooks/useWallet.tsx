import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { NETWORK_ID, REFRESH_MS } from "@/config/network";
import { useT } from "@/i18n";
import {
  deleteTestWallet,
  hasTestWallet,
  openTestWallet,
  TEST_WALLET_ENABLED,
  TEST_WALLET_ID,
} from "@/lib/testWallet";
import { enableWallet, installedWallets, readWallet, type WalletSession } from "@/lib/wallet";
import type { ConnectedWallet, InstalledWallet } from "@/types";

import { useChain } from "./useChain";

// The person's CIP-30 wallet: which extensions the browser has, which one is
// connected, and its address and balance, read again every 20 seconds and
// after each transaction of this page. What signs is the session, which
// `useTx` asks for when a transaction is sent.
//
// On a test network, the wallet can also be the test wallet kept in this
// browser (lib/testWallet.ts), for whoever has no extension: it is connected
// as `{ id: TEST_WALLET_ID }`, through the same calls.

export type WalletState =
  | { status: "disconnected" }
  | { status: "connecting"; name: string }
  | { status: "connected"; wallet: ConnectedWallet };

export type WalletContext = WalletState & {
  /** The wallet extensions found in this browser. */
  installed: readonly InstalledWallet[];
  /** Look for extensions again: some inject themselves late. */
  rescan(): void;
  /**
   * Ask a wallet for access and read it.
   *
   * @throws what the wallet answered, when the person declined or it failed
   */
  connect(wallet: InstalledWallet): Promise<ConnectedWallet>;
  disconnect(): void;
  /** Whether this build offers the test wallet: on a test network only. */
  testWalletEnabled: boolean;
  /** Whether this browser keeps a test wallet. */
  testWalletKept: boolean;
  /** Whether the connected wallet is the test wallet of this browser. */
  testWalletConnected: boolean;
  /** Forget the test wallet of this browser, and disconnect it when it is the one connected. */
  deleteTestWallet(): void;
  /** Whether the connected wallet is on another network than the app. */
  wrongNetwork: boolean;
  /** Whether the wallet of the last visit is still being reconnected. */
  restoring: boolean;
  /** The connected wallet, to sign with; null when none is connected. */
  session(): WalletSession | null;
  /** Read the wallet's address and balance again now. */
  refresh(): Promise<void>;
};

const STORAGE_KEY = "onesign.wallet";

const remember = (id: string | null) => {
  try {
    if (id === null) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // The wallet is then asked for again on the next visit.
  }
};

const remembered = (): string | null => {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

const Context = createContext<WalletContext>({
  status: "disconnected",
  installed: [],
  rescan: () => {},
  connect: () => Promise.reject(new Error("No wallet provider")),
  disconnect: () => {},
  testWalletEnabled: false,
  testWalletKept: false,
  testWalletConnected: false,
  deleteTestWallet: () => {},
  wrongNetwork: false,
  restoring: false,
  session: () => null,
  refresh: () => Promise.resolve(),
});

export function WalletProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const { chain } = useChain();
  const [state, setState] = useState<WalletState>({ status: "disconnected" });
  const [installed, setInstalled] = useState<InstalledWallet[]>(installedWallets);
  const [restoring, setRestoring] = useState(() => remembered() !== null);
  const [testWalletKept, setTestWalletKept] = useState(() => hasTestWallet());
  const session = useRef<WalletSession | null>(null);

  const rescan = useCallback(() => setInstalled(installedWallets()), []);

  // The test wallet reads the chain through the app's own provider.
  const reader = chain?.reader ?? null;
  const open = useCallback(
    async (wallet: InstalledWallet): Promise<WalletSession> => {
      if (wallet.id !== TEST_WALLET_ID) return enableWallet(wallet);
      if (reader === null) throw new Error("The app has no provider to read the test wallet with");
      const api = await openTestWallet(reader, { create: true });
      setTestWalletKept(hasTestWallet());
      return { id: TEST_WALLET_ID, name: wallet.name, kind: "test", api };
    },
    [reader],
  );

  const connect = useCallback(async (wallet: InstalledWallet) => {
    setState({ status: "connecting", name: wallet.name });
    try {
      const opened = await open(wallet);
      const read = await readWallet(opened);
      session.current = opened;
      remember(wallet.id);
      setState({ status: "connected", wallet: read });
      return read;
    } catch (error) {
      session.current = null;
      setState({ status: "disconnected" });
      throw error;
    }
  }, [open]);

  const disconnect = useCallback(() => {
    session.current = null;
    remember(null);
    setState({ status: "disconnected" });
  }, []);

  const forgetTestWallet = useCallback(() => {
    deleteTestWallet();
    setTestWalletKept(false);
    if (session.current?.kind === "test" || remembered() === TEST_WALLET_ID) disconnect();
  }, [disconnect]);

  // Extensions inject `window.cardano` on their own schedule: look again
  // shortly after the page loads, and reconnect the wallet of the last visit.
  useEffect(() => {
    let cancelled = false;
    const timers = [300, 1500].map((delay) => window.setTimeout(rescan, delay));
    const last = remembered();
    const reconnect = window.setTimeout(() => {
      const wallet =
        last === TEST_WALLET_ID && hasTestWallet()
          ? { id: TEST_WALLET_ID, name: TEST_WALLET_ID }
          : installedWallets().find((found) => found.id === last);
      if (!cancelled && wallet !== undefined && session.current === null) {
        connect(wallet)
          .catch(() => remember(null))
          .finally(() => setRestoring(false));
      } else {
        setRestoring(false);
      }
    }, 400);
    return () => {
      cancelled = true;
      for (const timer of [...timers, reconnect]) window.clearTimeout(timer);
    };
  }, [connect, rescan]);

  const refresh = useCallback(async () => {
    const current = session.current;
    if (current === null) return;
    try {
      const read = await readWallet(current);
      if (session.current === current) setState({ status: "connected", wallet: read });
    } catch {
      // A locked wallet does not answer: what was read stays on screen.
    }
  }, []);
  const currentSession = useCallback(() => session.current, []);

  // The balance moves, and the person can switch accounts in the extension.
  const connected = state.status === "connected";
  useEffect(() => {
    if (!connected) return;
    // A tab nobody looks at does not poll.
    const poll = () => {
      if (document.visibilityState !== "hidden") void refresh();
    };
    const timer = window.setInterval(poll, REFRESH_MS);
    window.addEventListener("focus", poll);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", poll);
    };
  }, [connected, refresh]);

  // The test wallet's name is the app's, in the language on screen.
  const testWalletConnected = state.status === "connected" && state.wallet.id === TEST_WALLET_ID;
  const testWalletName = t.testWallet.name;
  const shown: WalletState = useMemo(
    () =>
      state.status === "connected" && state.wallet.id === TEST_WALLET_ID
        ? { ...state, wallet: { ...state.wallet, name: testWalletName } }
        : state.status === "connecting" && state.name === TEST_WALLET_ID
          ? { ...state, name: testWalletName }
          : state,
    [state, testWalletName],
  );
  const value = useMemo(
    () => ({
      ...shown,
      installed,
      rescan,
      connect,
      disconnect,
      testWalletEnabled: TEST_WALLET_ENABLED,
      testWalletKept,
      testWalletConnected,
      deleteTestWallet: forgetTestWallet,
      wrongNetwork: state.status === "connected" && state.wallet.networkId !== NETWORK_ID,
      restoring,
      session: currentSession,
      refresh,
    }),
    [shown, state, installed, rescan, connect, disconnect, testWalletKept, testWalletConnected, forgetTestWallet, restoring, currentSession, refresh],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useWallet(): WalletContext {
  return useContext(Context);
}
