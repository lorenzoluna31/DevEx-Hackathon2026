import { useEffect, useRef, useState } from "react";

import { HISTORY_LIMIT } from "@/config/network";
import { fetchHistory, type History, type HistoryCache, walletIdentity } from "@/lib/history";
import { instanceOf } from "@/lib/onesign";
import type { AccountRecord } from "@/types";

import { useChain } from "./useChain";

export type HistoryQuery =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; history: History }
  | { status: "error"; error: unknown; retry(): void };

/**
 * The latest transactions of an account's wallet, and what each one did.
 *
 * A wallet's history only grows when its UTxO is spent, so it is read again
 * when `lastTxHash` (the transaction that made the UTxO) changes, not on a
 * timer.
 */
export function useHistory(record: AccountRecord | null, lastTxHash: string | null): HistoryQuery {
  const { chain } = useChain();
  const [query, setQuery] = useState<HistoryQuery>({ status: "idle" });
  const [attempt, setAttempt] = useState(0);
  // Transactions on chain do not change: each is fetched once per account.
  const cache = useRef<{ address: string; txs: HistoryCache } | null>(null);
  const latest = useRef(record);
  latest.current = record;
  const address = record?.address ?? null;

  useEffect(() => {
    const record = latest.current;
    if (record === null || chain === null || lastTxHash === null) {
      setQuery({ status: "idle" });
      return;
    }
    if (cache.current?.address !== record.address) {
      cache.current = { address: record.address, txs: new Map() };
      setQuery({ status: "loading" });
    } else {
      // A retry shows that it is trying; a refresh keeps what is on screen.
      setQuery((previous) => (previous.status === "ready" ? previous : { status: "loading" }));
    }
    let cancelled = false;
    const wallet = walletIdentity(instanceOf(record.params), record.tusdm);
    fetchHistory(chain.reader, wallet, HISTORY_LIMIT, cache.current.txs).then(
      (history) => {
        if (!cancelled) setQuery({ status: "ready", history });
      },
      (error: unknown) => {
        if (cancelled) return;
        // A history that was read stays on screen when its refresh fails.
        setQuery((previous) =>
          previous.status === "ready"
            ? previous
            : { status: "error", error, retry: () => setAttempt((n) => n + 1) },
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [chain, address, lastTxHash, attempt]);

  return query;
}
