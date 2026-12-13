import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";

import { hasBundledBlueprint } from "@off-chain/blueprint.js";

import { REFRESH_MS } from "@/config/network";
import { clockSkew } from "@/lib/format";
import { type Chain, openChain } from "@/lib/onesign";
import { createProvider, type ProviderProblem, readProviderSettings } from "@/lib/provider";

// The app's one connection to preprod, made from `.env`, and what it knows
// about the chain right now: whether it answers, its latest block, and how
// far the local clock is from its own.

/** The latest block the provider served. */
export type ChainTip = {
  height: number;
  /** The time of the block, POSIX ms. */
  time: number;
};

export type ChainStatus =
  /** `.env` names no usable provider. */
  | "unconfigured"
  /** No answer yet. */
  | "connecting"
  /** The last request was answered. */
  | "live"
  /** The last request failed. */
  | "offline";

export type ChainContext = {
  /** The connection, or null when `.env` does not describe one. */
  chain: Chain | null;
  /** Why there is no connection. */
  problem: ProviderProblem | null;
  /** Whether this build carries the OneSign validators. */
  hasBlueprint: boolean;
  status: ChainStatus;
  tip: ChainTip | null;
  /** Milliseconds to add to the local clock to read the chain's. */
  skew: number;
};

// Each variable is read by name: Vite inlines `import.meta.env.X` alone, while
// the object itself would carry every VITE_* variable of the build into the
// bundle (OS-05, guarded by lib/provider_env.test.ts).
const settings = readProviderSettings({
  VITE_PROVIDER: import.meta.env.VITE_PROVIDER,
  VITE_PROVIDER_API_KEY: import.meta.env.VITE_PROVIDER_API_KEY,
});
const problem = "problem" in settings ? settings : null;
const chain = "problem" in settings ? null : openChain(createProvider(settings));

const initial: ChainContext = {
  chain,
  problem,
  hasBlueprint: hasBundledBlueprint(),
  status: chain === null ? "unconfigured" : "connecting",
  tip: null,
  skew: 0,
};

const Context = createContext<ChainContext>(initial);

export function ChainProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<ChainStatus>(initial.status);
  const [tip, setTip] = useState<ChainTip | null>(null);
  const [skew, setSkew] = useState(0);

  useEffect(() => {
    if (chain === null) return;
    let stopped = false;

    // A tab nobody looks at does not poll; the first read is always made.
    const readTip = async (always = false) => {
      if (!always && document.visibilityState === "hidden") return;
      try {
        const block = await chain.reader.get("blocks/latest");
        const time = Number(block?.time) * 1000;
        const height = Number(block?.height);
        if (stopped) return;
        if (!Number.isFinite(time)) throw new Error("The provider returned no latest block");
        setTip({ height, time });
        setSkew(clockSkew(time, Date.now()));
        setStatus("live");
      } catch {
        if (!stopped) setStatus("offline");
      }
    };

    const poll = () => void readTip();
    void readTip(true);
    const timer = window.setInterval(poll, REFRESH_MS);
    document.addEventListener("visibilitychange", poll);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, []);

  const value = useMemo(() => ({ ...initial, status, tip, skew }), [status, tip, skew]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useChain(): ChainContext {
  return useContext(Context);
}
