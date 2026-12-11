import { CircleAlert, CircleCheck, ExternalLink, Info, X } from "lucide-react";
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
import { useT } from "@/i18n";
import { shorten } from "@/lib/format";
import { MONO, TOAST } from "@/ui/tokens";

// Short notices, bottom right, on dark glass. One says what just happened; a
// toast about a transaction also carries its hash and the way to the explorer.

export type ToastInput = {
  kind?: "success" | "error" | "info";
  title: string;
  /** One more sentence, when the title is not enough. */
  detail?: string;
  /** The transaction the toast is about: it adds the line to the explorer. */
  txHash?: string;
};

type Toast = ToastInput & { id: number };

type ToastApi = {
  /** Show a toast. It leaves by itself; an error stays a little longer. */
  push(toast: ToastInput): void;
};

const Context = createContext<ToastApi>({ push: () => {} });

const LIFETIME_MS = { success: 5_000, info: 5_000, error: 9_000 } as const;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const push = useCallback((toast: ToastInput) => {
    const id = nextId.current++;
    // A handful at most: older ones give way.
    setToasts((current) => [...current.slice(-3), { ...toast, id }]);
  }, []);
  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const api = useMemo(() => ({ push }), [push]);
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

function ToastCard({ toast, onDismiss }: { toast: Toast; onDismiss(id: number): void }) {
  const t = useT();
  const kind = toast.kind ?? "info";
  const [held, setHeld] = useState(false);

  // The clock stops while the toast is hovered or holds the focus.
  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(() => onDismiss(toast.id), LIFETIME_MS[kind]);
    return () => window.clearTimeout(timer);
  }, [held, kind, onDismiss, toast.id]);

  const hold = { onMouseEnter: () => setHeld(true), onFocus: () => setHeld(true) };
  const release = { onMouseLeave: () => setHeld(false), onBlur: () => setHeld(false) };

  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      {...hold}
      {...release}
      className={`pointer-events-auto flex w-full max-w-sm items-start gap-3 p-3.5 pr-2.5 motion-safe:animate-toast-in ${TOAST}`}
    >
      <span className="mt-0.5 shrink-0">
        {kind === "success" && <CircleCheck aria-hidden className="size-5 text-[#F472B6]" />}
        {kind === "info" && <Info aria-hidden className="size-5 text-sky-300" />}
        {kind === "error" && (
          <span className="flex size-5 items-center justify-center rounded-full bg-[#DC2626]">
            <CircleAlert aria-hidden className="size-4 text-white" />
          </span>
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-5">{toast.title}</p>
        {toast.detail !== undefined && (
          <p className="mt-0.5 text-[0.8125rem] leading-5 text-slate-300">{toast.detail}</p>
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
