import {
  CircleAlert,
  CircleCheck,
  ExternalLink,
  Info,
  LoaderCircle,
  ShieldX,
  X,
} from "lucide-react";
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

import { explorerTxUrl } from "@/config/network";
import { useTick } from "@/hooks/useNow";
import { useT } from "@/i18n";
import { formatCountdown, shorten } from "@/lib/format";
import { MONO, TOAST } from "@/ui/tokens";

// Short notices, bottom right, on dark glass. One says what just happened; a
// toast about a transaction also carries its hash and the way to the
// explorer, and one that follows a transaction on its way stays, and changes
// as the transaction moves on, until it is confirmed or fails.

export type ToastKind =
  | "success"
  | "error"
  | "info"
  /** Something on its way: it stays until it is updated or dismissed. */
  | "pending"
  /** A transaction the node turned down, as it should: an attack that failed. */
  | "refused";

export type ToastInput = {
  kind?: ToastKind;
  title: string;
  /** One more sentence, when the title is not enough. */
  detail?: string;
  /** The transaction the toast is about: it adds the line to the explorer. */
  txHash?: string;
  /** The words of a node or a provider, kept folded under the detail. */
  technical?: string;
  /** When what is pending began (POSIX ms, local clock): the toast counts from it. */
  since?: number;
};

type Toast = ToastInput & { id: number };

export type ToastApi = {
  /** Show a toast and return its id. It leaves by itself, unless it is pending. */
  push(toast: ToastInput): number;
  /** Change a toast that is on screen: what was pending succeeded, or failed. */
  update(id: number, toast: ToastInput): void;
  dismiss(id: number): void;
};

const Context = createContext<ToastApi>({ push: () => 0, update: () => {}, dismiss: () => {} });

/** How long each kind stays; a pending one stays until it is changed. */
const LIFETIME_MS: Record<ToastKind, number | null> = {
  success: 7_000,
  info: 5_000,
  error: 12_000,
  refused: 20_000,
  pending: null,
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const push = useCallback((toast: ToastInput) => {
    const id = nextId.current++;
    // A handful at most: older ones give way, except what is still pending.
    setToasts((current) => {
      const kept = current.filter(
        (each, index) => each.kind === "pending" || index >= current.length - 3,
      );
      return [...kept, { ...toast, id }];
    });
    return id;
  }, []);
  const update = useCallback((id: number, toast: ToastInput) => {
    setToasts((current) =>
      current.some((each) => each.id === id)
        ? current.map((each) => (each.id === id ? { ...toast, id } : each))
        : // Dismissed while it was pending: what it came to is still said.
          [...current, { ...toast, id }],
    );
  }, []);
  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const api = useMemo(() => ({ push, update, dismiss }), [push, update, dismiss]);
  const t = useT();
  return (
    <Context.Provider value={api}>
      {children}
      <div
        role="region"
        aria-label={t.toasts.region}
        className="pointer-events-none fixed inset-x-4 bottom-24 z-50 flex flex-col items-end gap-2.5 lg:inset-x-auto lg:bottom-6 lg:right-6"
      >
        {toasts.map((toast) => (
          <ToastCard key={toast.id} toast={toast} onDismiss={dismiss} />
        ))}
      </div>
    </Context.Provider>
  );
}

/** How long something has been pending, as a clock that runs. */
function Elapsed({ since }: { since: number }) {
  const tick = useTick();
  return <span className="tabular-nums">{formatCountdown(Math.max(0, tick - since))}</span>;
}

function ToastCard({ toast, onDismiss }: { toast: Toast; onDismiss(id: number): void }) {
  const t = useT();
  const kind = toast.kind ?? "info";
  const [held, setHeld] = useState(false);
  const [unfolded, setUnfolded] = useState(false);
  const lifetime = LIFETIME_MS[kind];

  // The clock stops while the toast is hovered, holds the focus, or has its
  // detail unfolded: someone is reading it.
  useEffect(() => {
    if (held || unfolded || lifetime === null) return;
    const timer = window.setTimeout(() => onDismiss(toast.id), lifetime);
    return () => window.clearTimeout(timer);
  }, [held, unfolded, lifetime, onDismiss, toast.id, toast.title, toast.detail]);

  const hold = { onMouseEnter: () => setHeld(true), onFocus: () => setHeld(true) };
  const release = { onMouseLeave: () => setHeld(false), onBlur: () => setHeld(false) };

  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      data-kind={kind}
      {...hold}
      {...release}
      className={`pointer-events-auto flex w-full max-w-sm items-start gap-3 p-3.5 pr-2.5 motion-safe:animate-toast-in ${TOAST} ${
        kind === "refused" ? "border-[#DC2626]!" : ""
      }`}
    >
      <span className="mt-0.5 shrink-0">
        {kind === "success" && <CircleCheck aria-hidden className="size-5 text-[#F472B6]" />}
        {kind === "info" && <Info aria-hidden className="size-5 text-sky-300" />}
        {kind === "pending" && (
          <LoaderCircle aria-hidden className="size-5 animate-spin text-[#F9A8D4]" />
        )}
        {kind === "refused" && <ShieldX aria-hidden className="size-5 text-[#DC2626]" />}
        {kind === "error" && (
          <span className="flex size-5 items-center justify-center rounded-full bg-[#DC2626]">
            <CircleAlert aria-hidden className="size-4 text-white" />
          </span>
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-5">{toast.title}</p>
        {toast.detail !== undefined && (
          <p className="mt-0.5 text-[0.8125rem] leading-5 text-slate-300">
            {toast.detail}
            {kind === "pending" && toast.since !== undefined && (
              <>
                {" "}
                <Elapsed since={toast.since} />
              </>
            )}
          </p>
        )}
        {toast.txHash !== undefined && (
          <a
            href={explorerTxUrl(toast.txHash)}
            target="_blank"
            rel="noreferrer"
            className="mt-1.5 inline-flex items-center gap-1.5 text-[0.8125rem] font-semibold text-[#F9A8D4] underline decoration-[#F9A8D4]/40 underline-offset-2 hover:decoration-[#F9A8D4] focus-visible:outline-[#F9A8D4]"
          >
            {t.common.viewInExplorer}
            <span className={`${MONO} font-normal text-slate-300`}>{shorten(toast.txHash, 8, 6)}</span>
            <ExternalLink aria-hidden className="size-3.5" />
          </a>
        )}
        {toast.technical !== undefined && toast.technical !== "" && (
          <details
            className="mt-2 text-[0.8125rem]"
            onToggle={(event) => setUnfolded(event.currentTarget.open)}
          >
            <summary className="cursor-pointer font-semibold text-slate-300 hover:text-white focus-visible:outline-[#F9A8D4]">
              {t.toasts.technical}
            </summary>
            <p className={`mt-1.5 max-h-40 overflow-y-auto break-all text-slate-300 ${MONO}`}>
              {toast.technical}
            </p>
          </details>
        )}
      </div>
      <button
        type="button"
        aria-label={t.toasts.dismiss}
        onClick={() => onDismiss(toast.id)}
        className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-[#F9A8D4]"
      >
        <X aria-hidden className="size-4" />
      </button>
    </div>
  );
}

export function useToasts(): ToastApi {
  return useContext(Context);
}
