import { LoaderCircle, LogOut, RefreshCw, Wallet } from "lucide-react";
import { useEffect, useState } from "react";

import { explorerAddressUrl } from "@/config/network";
import { useChain } from "@/hooks/useChain";
import { useFormat } from "@/hooks/useFormat";
import { useWallet } from "@/hooks/useWallet";
import { useT } from "@/i18n";
import { humanizeError } from "@/lib/errors";
import type { InstalledWallet } from "@/types";
import { LiveDot } from "@/ui/Badge";
import { Button } from "@/ui/Button";
import { CopyButton } from "@/ui/CopyButton";
import { Notice } from "@/ui/Notice";
import { GLASS_INSET, META, MONO } from "@/ui/tokens";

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
            variant="glass"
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
          <p className="flex items-center gap-2 font-semibold text-[#0F172A]">
            <LiveDot />
            {name}
          </p>
          {wallet.wrongNetwork && <Notice kind="error">{t.wallet.wrongNetwork}</Notice>}
          <div className={`flex items-center gap-2 p-3 pl-4 ${GLASS_INSET}`}>
            <a
              href={explorerAddressUrl(address)}
              target="_blank"
              rel="noreferrer"
              className={`min-w-0 flex-1 break-all text-slate-600 underline decoration-slate-300 underline-offset-2 hover:decoration-slate-500 ${MONO}`}
            >
              {address}
            </a>
            <CopyButton text={address} label={t.wallet.copyAddress} />
          </div>
          <dl className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1">
            <dt className={META}>{t.wallet.balance}</dt>
            <dd className="text-right text-lg font-bold tabular-nums text-[#0F172A]">
              {format.ada(lovelace)}
            </dd>
            <dt className={META}>{t.wallet.tusdm}</dt>
            <dd className="text-right text-lg font-bold tabular-nums text-[#0F172A]">
              {format.balance(tusdm, 6)} tUSDM
            </dd>
          </dl>
        </div>
      </Modal>
    );
  }

  const connecting = wallet.status === "connecting" ? wallet.name : null;
  return (
    <Modal open={open} onClose={onClose} title={t.wallet.title}>
      <div className="flex flex-col gap-4">
        <p className="text-sm leading-6 text-slate-600">{t.wallet.intro}</p>

        {wallet.installed.length === 0 ? (
          <Notice>{t.wallet.none}</Notice>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {wallet.installed.map((found) => (
              <li key={found.id}>
                <Button
                  variant="glass"
                  size="lg"
                  block
                  className="justify-start"
                  disabled={connecting !== null}
                  loading={connecting === found.name}
                  icon={<Wallet />}
                  onClick={() => connect(found)}
                >
                  {found.name}
                </Button>
              </li>
            ))}
          </ul>
        )}

        {connecting !== null && (
          <p role="status" className="flex items-center gap-2 text-sm text-slate-600">
            <LoaderCircle aria-hidden className="size-4 animate-spin" />
            {t.wallet.connecting(connecting)}
          </p>
        )}
        {error !== null && <Notice kind="error">{error}</Notice>}

        <div>
          <Button variant="glass" size="sm" icon={<RefreshCw />} onClick={rescan}>
            {t.wallet.rescan}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
