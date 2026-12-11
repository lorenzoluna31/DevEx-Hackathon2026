import { ChevronRight, LoaderCircle, LogOut, RefreshCw, Wallet } from "lucide-react";
import { useEffect, useState } from "react";

import { explorerAddressUrl } from "@/config/network";
import { useChain } from "@/hooks/useChain";
import { useFormat } from "@/hooks/useFormat";
import { useWallet } from "@/hooks/useWallet";
import { useT } from "@/i18n";
import { humanizeError } from "@/lib/errors";
import type { InstalledWallet } from "@/types";
import { Button } from "@/ui/Button";
import { CopyButton } from "@/ui/CopyButton";
import { Notice } from "@/ui/Notice";
import { Status } from "@/ui/Status";
import { CAPTION, FOCUS, LINK, MONO, PROSE, WELL } from "@/ui/tokens";

import { Modal } from "./Modal";
import { useToasts } from "./Toasts";

/**
 * The person's wallet: the list of extensions to connect one, or the wallet
 * that is connected, with its address, its balance and the way out.
 */
export function WalletDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const t = useT();
  const format = useFormat();
  const toasts = useToasts();
  const wallet = useWallet();
  const { skew } = useChain();
  const [error, setError] = useState<string | null>(null);
  const { rescan } = wallet;

  // Extensions can appear after the page loaded: look when the dialog opens.
  useEffect(() => {
    if (!open) return;
    setError(null);
    rescan();
  }, [open, rescan]);

  const connect = async (chosen: InstalledWallet) => {
    setError(null);
    try {
      const connected = await wallet.connect(chosen);
      toasts.push({ kind: "success", title: t.wallet.connected(connected.name) });
      onClose();
    } catch (failure) {
      setError(humanizeError(failure, t, Date.now() + skew).message);
    }
  };

  if (wallet.status === "connected") {
    const { address, lovelace, tusdm, name } = wallet.wallet;
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={t.wallet.menu}
        footer={
          <Button
            variant="secondary"
            icon={<LogOut />}
            onClick={() => {
              wallet.disconnect();
              toasts.push({ kind: "info", title: t.wallet.disconnected });
              onClose();
            }}
          >
            {t.wallet.disconnect}
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          <Status tone={wallet.wrongNetwork ? "bad" : "ok"} className="text-body!">
            {name}
          </Status>
          {wallet.wrongNetwork && <Notice kind="error">{t.wallet.wrongNetwork}</Notice>}
          <dl className={`grid grid-cols-2 divide-x divide-line ${WELL}`}>
            <div className="px-4 py-3">
              <dt className={CAPTION}>{t.wallet.balance}</dt>
              <dd className="mt-0.5 text-heading tabular-nums text-ink">{format.ada(lovelace)}</dd>
            </div>
            <div className="px-4 py-3">
              <dt className={CAPTION}>{t.wallet.tusdm}</dt>
              <dd className="mt-0.5 text-heading tabular-nums text-ink">
                {format.balance(tusdm, 6)} tUSDM
              </dd>
            </div>
          </dl>
          <div className="flex items-start gap-1">
            <a
              href={explorerAddressUrl(address)}
              target="_blank"
              rel="noreferrer"
              className={`min-w-0 flex-1 break-all py-2 ${LINK} font-normal! ${MONO}`}
            >
              {address}
            </a>
            <CopyButton text={address} label={t.wallet.copyAddress} />
          </div>
        </div>
      </Modal>
    );
  }

  const connecting = wallet.status === "connecting" ? wallet.name : null;
  return (
    <Modal open={open} onClose={onClose} title={t.wallet.title}>
      <div className="flex flex-col gap-4">
        <p className={PROSE}>{t.wallet.intro}</p>

        {wallet.installed.length === 0 ? (
          <Notice kind="warning">{t.wallet.none}</Notice>
        ) : (
          <ul className="flex flex-col gap-2">
            {wallet.installed.map((found) => (
              <li key={found.id}>
                {/* A row to press: the wallet's name, and nothing else in its text. */}
                <button
                  type="button"
                  disabled={connecting !== null}
                  aria-busy={connecting === found.name || undefined}
                  onClick={() => connect(found)}
                  className={`flex h-14 w-full items-center gap-3 rounded-control border border-line-strong bg-surface px-4 text-left text-body font-semibold text-ink transition-colors duration-[120ms] enabled:cursor-pointer enabled:hover:border-brand-ink enabled:hover:bg-brand-soft disabled:cursor-not-allowed disabled:text-off-ink ${FOCUS}`}
                >
                  {connecting === found.name ? (
                    <LoaderCircle
                      aria-hidden
                      className="size-5 shrink-0 animate-spin text-brand-ink motion-reduce:animate-none"
                    />
                  ) : (
                    <Wallet aria-hidden className="size-5 shrink-0 text-ink-3" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{found.name}</span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-3" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {connecting !== null && (
          <p role="status" className="text-small font-medium text-ink-2">
            {t.wallet.connecting(connecting)}
          </p>
        )}
        {error !== null && <Notice kind="error">{error}</Notice>}

        <div>
          <Button variant="ghost" size="sm" icon={<RefreshCw />} onClick={rescan} className="-ml-3">
            {t.wallet.rescan}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
