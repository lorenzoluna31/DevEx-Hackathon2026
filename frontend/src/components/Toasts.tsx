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
import { IconButton } from "@/ui/Button";
import { Disclosure } from "@/ui/Disclosure";
import { FOCUS_ON_DARK, MONO, TOAST } from "@/ui/tokens";

// Short notices, bottom right, white on ink. One says what just happened; a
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
  /** What to do about it, as a button: the toast leaves when it is pressed. */
  action?: { label: string; run(): void };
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
        className="pointer-events-none fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-end gap-2.5 lg:inset-x-auto lg:bottom-6 lg:right-6 lg:w-[26rem]"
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
      className={`pointer-events-auto flex w-full max-w-[26rem] items-start gap-3 py-3 pl-4 pr-2 motion-safe:animate-toast-in ${TOAST}`}
    >
      <span className="mt-0.5 shrink-0">
        {kind === "success" && <CircleCheck aria-hidden className="size-5 text-ok-on-dark" />}
        {kind === "info" && <Info aria-hidden className="size-5 text-brand-on-dark" />}
        {kind === "pending" && (
          <LoaderCircle
            aria-hidden
            className="size-5 animate-spin text-brand-on-dark motion-reduce:animate-none"
          />
        )}
        {kind === "refused" && <ShieldX aria-hidden className="size-5 text-bad-on-dark" />}
        {kind === "error" && <CircleAlert aria-hidden className="size-5 text-bad-on-dark" />}
      </span>
      <div className="min-w-0 flex-1 py-0.5">
        <p className="text-body font-semibold leading-5">{toast.title}</p>
        {toast.detail !== undefined && (
          <p className="mt-1 text-small text-white/80">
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
            className={`mt-1.5 inline-flex items-center gap-1.5 rounded-sm text-small font-medium text-brand-on-dark underline decoration-brand-on-dark/40 underline-offset-[3px] hover:decoration-brand-on-dark ${FOCUS_ON_DARK}`}
          >
            {t.common.viewInExplorer}
            <span className={`${MONO} text-white/80`}>{shorten(toast.txHash, 8, 6)}</span>
            <ExternalLink aria-hidden className="size-3.5" />
          </a>
        )}
        {toast.action !== undefined && (
          <button
            type="button"
            onClick={() => {
              onDismiss(toast.id);
              toast.action?.run();
            }}
            className={`mt-2 inline-flex h-8 items-center rounded-full bg-white px-3.5 text-small font-semibold text-toast transition-opacity duration-150 hover:opacity-90 pointer-coarse:h-11 ${FOCUS_ON_DARK}`}
          >
            {toast.action.label}
          </button>
        )}
        {toast.technical !== undefined && toast.technical !== "" && (
          <div className="mt-1">
            <Disclosure summary={t.toasts.technical} onDark onToggle={setUnfolded}>
              <p className={`max-h-40 overflow-y-auto break-all text-white/80 ${MONO}`}>
                {toast.technical}
              </p>
            </Disclosure>
          </div>
        )}
      </div>
      <IconButton label={t.toasts.dismiss} onDark onClick={() => onDismiss(toast.id)}>
        <X />
      </IconButton>
    </div>
  );
}

export function useToasts(): ToastApi {
  return useContext(Context);
}
