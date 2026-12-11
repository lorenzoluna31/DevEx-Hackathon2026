import { useCallback, useEffect, useRef, useState } from "react";

import { REFRESH_MS } from "@/config/network";
import { isOneSignError, readAccount } from "@/lib/onesign";
import type { AccountRecord, AccountView } from "@/types";

import { useChain } from "./useChain";
import { useTx } from "./useTx";

// An account, read from preprod with the off-chain library's
// `fetchAccountState` and read again every 20 seconds, so that a charge made
// by a merchant shows up without anyone reloading the page. It is also read
// again as soon as a transaction of this page is confirmed: what the screen
// shows after a transaction is what the chain holds, never a guess.

export type AccountQuery =
  /** No account to read, or nothing to read it through. */
  | { status: "idle" }
  /** The first read is on its way. */
  | { status: "loading" }
  | {
      status: "ready";
      account: AccountView;
      /** When it was read, on the local clock (POSIX ms). */
      fetchedAt: number;
      /** Why the latest refresh failed, when it did: `account` is then older. */
      refreshError: unknown;
    }
  /** The chain was read and the account is not on it. */
  | { status: "missing" }
  /** The first read failed. */
  | { status: "error"; error: unknown };

export type AccountResult = AccountQuery & {
  /** Read the account again now. */
  refresh(): void;
  /** Whether a read is on its way. */
  refreshing: boolean;
};

/**
 * The state of an account on preprod.
 *
 * @param record The account to read: its parameters and its address. `null`
 *   reads nothing.
 */
export function useAccount(record: AccountRecord | null): AccountResult {
  const { chain } = useChain();
  const { confirmed } = useTx();
  const [query, setQuery] = useState<AccountQuery>({ status: "idle" });
  const [refreshing, setRefreshing] = useState(false);
  // Each account read gets a number: an answer that arrives after the account
  // changed, or after a newer read, is dropped.
  const generation = useRef(0);
  const reading = useRef(false);
  // A read asked for while another is on its way: that one may have started
  // before what it is asked for happened, so one more follows it.
  const again = useRef(false);
  const read = useRef<() => void>(() => {});
  // The account is known by its address: the same account saved again is not
  // a reason to start over.
  const latest = useRef(record);
  latest.current = record;
  const address = record?.address ?? null;

  useEffect(() => {
    generation.current += 1;
    const mine = generation.current;
    reading.current = false;
    again.current = false;
    const record = latest.current;
    if (record === null || chain === null) {
      setQuery({ status: "idle" });
      setRefreshing(false);
      read.current = () => {};
      return;
    }
    setQuery({ status: "loading" });

    // A tab nobody looks at does not poll; the first read is always made.
    const run = async (always = false) => {
      if (reading.current) {
        again.current ||= always;
        return;
      }
      if (!always && document.visibilityState === "hidden") return;
      reading.current = true;
      setRefreshing(true);
      try {
        const account = await readAccount(chain, record);
        if (generation.current !== mine) return;
        setQuery({ status: "ready", account, fetchedAt: Date.now(), refreshError: null });
      } catch (error) {
        if (generation.current !== mine) return;
        setQuery((previous) => {
          if (isOneSignError(error, "ACCOUNT_NOT_FOUND")) return { status: "missing" };
          // A refresh that fails keeps what was read before on screen.
          return previous.status === "ready"
            ? { ...previous, refreshError: error }
            : { status: "error", error };
        });
      } finally {
        if (generation.current === mine) {
          reading.current = false;
          setRefreshing(false);
          if (again.current) {
            again.current = false;
            void run(true);
          }
        }
      }
    };

    const poll = () => void run();
    read.current = () => void run(true);
    void run(true);
    const timer = window.setInterval(poll, REFRESH_MS);
    // A tab that comes back to the front reads at once.
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [chain, address]);

  // A transaction of this page was confirmed: the chain moved.
  const seen = useRef(confirmed);
  useEffect(() => {
    if (seen.current === confirmed) return;
    seen.current = confirmed;
    read.current();
  }, [confirmed]);

  const refresh = useCallback(() => read.current(), []);
  return { ...query, refresh, refreshing };
}
