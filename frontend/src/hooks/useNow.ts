import { useSyncExternalStore } from "react";

import { useChain } from "./useChain";

// One clock for every countdown on screen. It ticks once a second while
// something is watching it, and every watcher sees the same instant.

let current = Date.now();
let timer: number | undefined;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (timer === undefined) {
    timer = window.setInterval(() => {
      current = Date.now();
      for (const each of listeners) each();
    }, 1000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.clearInterval(timer);
      timer = undefined;
    }
  };
}

function snapshot(): number {
  // Between ticks the value must not move, or React would render forever;
  // but a value left over from before anyone watched is brought up to date.
  const now = Date.now();
  if (now - current >= 1000) current = now;
  return current;
}

/** The present on the local clock, POSIX ms. It changes once a second. */
export function useTick(): number {
  return useSyncExternalStore(subscribe, snapshot);
}

/**
 * The present, POSIX ms, on the chain's clock: the local clock corrected by
 * how far it is from the latest block's. It changes once a second.
 */
export function useNow(): number {
  const { skew } = useChain();
  return useTick() + skew;
}
