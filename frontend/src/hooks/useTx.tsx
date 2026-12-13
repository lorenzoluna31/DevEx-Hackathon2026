import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";

import { useToasts } from "@/components/Toasts";
import { useI18n } from "@/i18n";
import { beginOperation, endOperation } from "@/lib/consent";
import { type ErrorAction, errorActionOf, type HumanError, humanizeError } from "@/lib/errors";
import { instanceOf } from "@/lib/onesign";
import { scriptsOf } from "@/lib/refusal";
import { openTxSession, TxAbortedError, type TxPhase, type TxSession } from "@/lib/tx";
import type { AccountRecord } from "@/types";

import { useChain } from "./useChain";
import { useWallet } from "./useWallet";

// The one place a transaction is sent from. A view says what to do with a
// session (`lib/actions.ts`); this runs it, one operation at a time, and tells
// the person where it stands in a toast that stays: preparing, "sign in your
// wallet", submitting, "Confirming…" with the hash, and then what it came to.
//
// Nothing on screen is changed by an operation itself. When one of its
// transactions is confirmed, `confirmed` moves, and whoever shows the chain
// (`useAccount`) reads it again.

/** What is running now, for whoever shows its progress. */
export type TxActivity = {
  /** Which operation: "charge:<puller>", "subscribe:<puller>", "deposit"… */
  key: string;
  phase: TxPhase;
  /** The transaction it is about, once one was built. */
  txHash: string | null;
  /** What is being done, in words: the operation's `RunOptions.title`. */
  title: string;
};

/** The last operation that did not go through, for the activity to show. */
export type TxFailure = {
  key: string;
  title: string;
  /** When it failed, POSIX ms. */
  at: number;
};

export type RunOptions = {
  /** Names the operation: see `TxActivity.key`. */
  key: string;
  /** What is being done, as the toast is titled while it runs: "Cobrando 20 tUSDM". */
  title: string;
  /** What to say when it is done. Without it, nothing is said: the caller does. */
  success?: string;
  /** The account at hand: a refusal names its scripts. */
  record?: AccountRecord | null;
};

export type RunResult<T> = { ok: true; value: T } | { ok: false; error: HumanError };

/** Who has to be connected for an operation. */
export type GateNeed = {
  /** The payment key hash that must sign: the owner of the account. */
  owner?: string;
};

export type TxApi = {
  activity: TxActivity | null;
  /**
   * The last operation of this page that failed, until the next one starts.
   * Not one the person stopped (a signature declined): that is not a failure.
   */
  failed: TxFailure | null;
  /** Whether an operation is running: one at a time. */
  busy: boolean;
  /** How many transactions of this page were confirmed so far. */
  confirmed: number;
  /**
   * Run an operation with the connected wallet. It never throws: what went
   * wrong comes back in words, and was already said in a toast.
   */
  run<T>(options: RunOptions, work: (tx: TxSession) => Promise<T>): Promise<RunResult<T>>;
  /**
   * Why no transaction can be sent now, in a sentence to put next to a
   * disabled button; null when one can.
   */
  gate(need?: GateNeed): string | null;
  /**
   * Who opens what an error's button asks for (the top-up dialog, the
   * wallet's): the dialogs, which live under this provider. Trying again is
   * done here.
   */
  setActionHandler(handler: ((action: Exclude<ErrorAction, "retry">) => void) | null): void;
};

const Context = createContext<TxApi>({
  activity: null,
  failed: null,
  busy: false,
  confirmed: 0,
  run: () => Promise.resolve({ ok: false, error: { code: "unknown", message: "" } }),
  setActionHandler: () => {},
  gate: () => null,
});

export function TxProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const toasts = useToasts();
  const { chain, skew } = useChain();
  const wallet = useWallet();
  const [activity, setActivity] = useState<TxActivity | null>(null);
  const [failed, setFailed] = useState<TxFailure | null>(null);
  const [confirmed, setConfirmed] = useState(0);
  const running = useRef(false);
  const handler = useRef<((action: Exclude<ErrorAction, "retry">) => void) | null>(null);
  const setActionHandler = useCallback(
    (next: ((action: Exclude<ErrorAction, "retry">) => void) | null) => {
      handler.current = next;
    },
    [],
  );
  // The same operation once more, for an error's "Try again".
  const again = useRef<(() => void) | null>(null);
  // The words and the clock as they are when something happens, not as they
  // were when `run` was made.
  const live = useRef({ t, skew });
  live.current = { t, skew };

  const run = useCallback(
    async <T,>(options: RunOptions, work: (tx: TxSession) => Promise<T>): Promise<RunResult<T>> => {
      const words = () => live.current.t;
      const session = wallet.session();
      if (running.current || chain === null || session === null) {
        const message = running.current
          ? words().tx.gate.busy
          : chain === null
            ? words().tx.gate.noProvider
            : words().tx.gate.connect;
        const connect = !running.current && chain !== null;
        toasts.push({
          kind: "info",
          title: message,
          action: connect
            ? { label: words().errorActions.connect, run: () => handler.current?.("connect") }
            : undefined,
        });
        return { ok: false, error: { code: connect ? "gate:connect" : "gate", message } };
      }
      running.current = true;
      again.current = () => void run(options, work);
      setFailed(null);

      const { key, title } = options;
      // Where the operation stands, as its transactions move on.
      const at: { phase: TxPhase; since: number; txHash: string | null } = {
        phase: "preparing",
        since: Date.now(),
        txHash: null,
      };
      const pending = () => ({
        kind: "pending" as const,
        title,
        detail: words().tx.phase[at.phase],
        txHash: at.txHash ?? undefined,
        since: at.since,
      });
      const toast = toasts.push(pending());
      setActivity({ key, phase: at.phase, txHash: at.txHash, title });

      const stop = new AbortController();
      // What a wallet without a window of its own (the test wallet) signs
      // for: this operation, once the person confirmed it (lib/consent.ts).
      const operation = beginOperation(title);
      try {
        const tx = await openTxSession({
          chain,
          wallet: session,
          signal: stop.signal,
          // A wallet disconnected, or changed for another, signs nothing more.
          stillConnected: () => wallet.session() === session,
          onProgress(progress) {
            if (progress.phase !== at.phase) at.since = Date.now();
            at.phase = progress.phase;
            at.txHash = progress.txHash ?? at.txHash;
            setActivity({ key, phase: at.phase, txHash: at.txHash, title });
            toasts.update(toast, pending());
          },
          onConfirmed() {
            setConfirmed((count) => count + 1);
            void wallet.refresh();
          },
        });
        const value = await work(tx);
        if (options.success === undefined) toasts.dismiss(toast);
        else {
          toasts.update(toast, {
            kind: "success",
            title: options.success,
            txHash: at.txHash ?? undefined,
          });
        }
        return { ok: true, value };
      } catch (failure) {
        const record = options.record ?? null;
        let scripts;
        try {
          scripts = record === null ? undefined : scriptsOf(instanceOf(record.params));
        } catch {
          // Without the validators the scripts have no names: the hash stays.
        }
        const error = humanizeError(failure, words(), Date.now() + live.current.skew, { scripts });
        if (!error.quiet) setFailed({ key, title, at: Date.now() });
        const action = error.quiet ? null : errorActionOf(error.code);
        const retry = again.current;
        toasts.update(toast, {
          action:
            action === null
              ? undefined
              : action === "retry"
                ? retry === null
                  ? undefined
                  : { label: words().errorActions.retry, run: retry }
                : { label: words().errorActions[action], run: () => handler.current?.(action) },
          kind: error.quiet ? "info" : "error",
          title: error.message,
          technical: error.technical,
          // The hash is worth a link once the transaction may be on its way.
          txHash:
            at.phase === "confirming" && !(failure instanceof TxAbortedError)
              ? (at.txHash ?? undefined)
              : undefined,
        });
        return { ok: false, error };
      } finally {
        endOperation(operation);
        stop.abort(new TxAbortedError());
        running.current = false;
        setActivity(null);
      }
    },
    [chain, toasts, wallet],
  );

  const connected = wallet.status === "connected" ? wallet.wallet : null;
  const { wrongNetwork } = wallet;
  const busy = activity !== null;
  const gate = useCallback(
    (need: GateNeed = {}) => {
      const words = t.tx.gate;
      if (chain === null) return words.noProvider;
      if (connected === null) return words.connect;
      if (wrongNetwork) return words.wrongNetwork;
      if (connected.keyHashes.length === 0) return words.noKey;
      if (need.owner !== undefined && !connected.keyHashes.includes(need.owner)) return words.notOwner;
      if (busy) return words.busy;
      return null;
    },
    [t, chain, connected, wrongNetwork, busy],
  );

  const value = useMemo(
    () => ({ activity, failed, busy, confirmed, run, gate, setActionHandler }),
    [activity, failed, busy, confirmed, run, gate, setActionHandler],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useTx(): TxApi {
  return useContext(Context);
}
