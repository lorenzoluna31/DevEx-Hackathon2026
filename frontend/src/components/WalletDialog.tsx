import { ChevronRight, ExternalLink, FlaskConical, LoaderCircle, LogOut, RefreshCw, Wallet } from "lucide-react";
import { useEffect, useState } from "react";

import { explorerAddressUrl } from "@/config/network";
import { useChain } from "@/hooks/useChain";
import { useFormat } from "@/hooks/useFormat";
import { useWallet } from "@/hooks/useWallet";
import { useT } from "@/i18n";
import { humanizeError } from "@/lib/errors";
import { TADA, TTEST_TOKEN, tusdmToken } from "@/lib/onesign";
import { TEST_WALLET_ID } from "@/lib/testWallet";
import type { ConnectedWallet, InstalledWallet } from "@/types";
import { Button } from "@/ui/Button";
import { CopyButton } from "@/ui/CopyButton";
import { Notice } from "@/ui/Notice";
import { Status } from "@/ui/Status";
import { CAPTION, FOCUS, LINK, MONO, PROSE, WELL } from "@/ui/tokens";

import { Modal } from "./Modal";
import { TestWalletManage } from "./TestWallet";
import { useToasts } from "./Toasts";

const INSTALL = [
  { name: "Lace", href: "https://www.lace.io/", label: "lace" },
  { name: "Eternl", href: "https://eternl.io/", label: "eternl" },
] as const;

const ROW = `flex h-14 w-full items-center gap-3 rounded-control border border-line-strong bg-surface px-4 text-left text-body font-semibold text-ink transition-colors duration-150 enabled:cursor-pointer enabled:hover:border-brand-ink enabled:hover:bg-brand-soft disabled:cursor-not-allowed disabled:text-off-ink ${FOCUS}`;

/**
 * The wallets found in this browser, to connect one; or, when there is none,
 * where to get one. On a test network, the test wallet of this browser too:
 * the main button when there is no extension, the last option when there is.
 * Used by the dialog and by the first step of onboarding.
 */
export function WalletChooser({ onConnected }: { onConnected?(wallet: ConnectedWallet): void }) {
  const t = useT();
  const toasts = useToasts();
  const wallet = useWallet();
  const { skew } = useChain();
  const [error, setError] = useState<string | null>(null);
  const { rescan } = wallet;

  // Extensions can appear after the page loaded: look when this shows.
  useEffect(() => {
    rescan();
  }, [rescan]);

  const connect = async (chosen: InstalledWallet) => {
    setError(null);
    try {
      const connected = await wallet.connect(chosen);
      toasts.push({ kind: "success", title: t.wallet.connected(connected.name) });
      onConnected?.(connected);
    } catch (failure) {
      setError(humanizeError(failure, t, Date.now() + skew).message);
    }
  };

  const connecting = wallet.status === "connecting" ? wallet.name : null;
  const testWallet = wallet.testWalletEnabled ? { id: TEST_WALLET_ID, name: t.testWallet.name } : null;
  const testConnecting = connecting !== null && connecting === t.testWallet.name;
  return (
    <div className="flex flex-col gap-4">
      {wallet.installed.length === 0 ? (
        <div className="flex flex-col gap-3">
          <Notice kind="info" title={t.wallet.none}>
            {t.wallet.noneHelp}
          </Notice>
          {testWallet !== null && (
            <div className="flex flex-col gap-2">
              <Button
                variant="primary"
                size="lg"
                block
                icon={<FlaskConical />}
                loading={testConnecting}
                disabled={connecting !== null}
                onClick={() => connect(testWallet)}
              >
                {t.testWallet.use}
              </Button>
              <p className="text-small text-ink-2">{t.testWallet.useHelp}</p>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            {INSTALL.map((option) => (
              <a
                key={option.name}
                href={option.href}
                target="_blank"
                rel="noreferrer"
                className={`flex h-12 items-center justify-center gap-2 rounded-control border border-line-strong bg-surface text-body font-semibold text-ink transition-colors duration-150 hover:border-brand-ink hover:bg-brand-soft ${FOCUS}`}
              >
                {option.label === "lace" ? t.wallet.lace : t.wallet.eternl}
                <ExternalLink aria-hidden className="size-4 text-ink-3" />
              </a>
            ))}
          </div>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {wallet.installed.map((found) => (
            <li key={found.id}>
              <button
                type="button"
                disabled={connecting !== null}
                aria-busy={connecting === found.name || undefined}
                onClick={() => connect(found)}
                className={ROW}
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
          {testWallet !== null && (
            <li className="mt-2 flex flex-col gap-2 border-t border-line pt-3">
              <p className="text-small font-medium text-ink-2">{t.testWallet.another}</p>
              <button
                type="button"
                disabled={connecting !== null}
                aria-busy={testConnecting || undefined}
                onClick={() => connect(testWallet)}
                className={ROW}
              >
                {testConnecting ? (
                  <LoaderCircle
                    aria-hidden
                    className="size-5 shrink-0 animate-spin text-brand-ink motion-reduce:animate-none"
                  />
                ) : (
                  <FlaskConical aria-hidden className="size-5 shrink-0 text-ink-3" />
                )}
                <span className="min-w-0 flex-1 truncate">{t.testWallet.use}</span>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-3" />
              </button>
            </li>
          )}
        </ul>
      )}

      {connecting !== null && !testConnecting && (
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
  );
}

/** What to do when the wallet is on another network. */
export function WrongNetwork() {
  const t = useT();
  return (
    <Notice kind="error" title={t.wallet.wrongNetwork}>
      {t.wallet.wrongNetworkHow}
    </Notice>
  );
}

/**
 * The person's wallet: the list of extensions to connect one, or the wallet
 * that is connected, with what it holds and the way out.
 */
export function WalletDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const t = useT();
  const format = useFormat();
  const toasts = useToasts();
  const wallet = useWallet();

  if (wallet.status === "connected") {
    const { address, lovelace, tusdm, ttest, name } = wallet.wallet;
    const rows = [
      { label: t.money.ada, value: format.money(lovelace, TADA) },
      { label: t.money.testDollars, value: format.money(tusdm, tusdmToken()) },
      { label: t.money.testFaucet, value: format.money(ttest, TTEST_TOKEN) },
    ];
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={t.header.menu}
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
          {wallet.wrongNetwork && <WrongNetwork />}
          {wallet.testWalletConnected && <p className="-mt-2 text-small text-ink-2">{t.testWallet.privateWindow}</p>}
          <dl className={`grid grid-cols-1 divide-y divide-line ${WELL}`}>
            {rows.map((row) => (
              <div key={row.label} className="flex items-baseline justify-between gap-3 px-4 py-2.5">
                <dt className={CAPTION}>{row.label}</dt>
                <dd className="text-body font-semibold tabular-nums text-ink">{row.value}</dd>
              </div>
            ))}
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
          {wallet.testWalletConnected && (
            <TestWalletManage
              onDeleted={() => {
                toasts.push({ kind: "info", title: t.testWallet.deleted });
                onClose();
              }}
            />
          )}
        </div>
      </Modal>
    );
  }

  return (
    <Modal open={open} onClose={onClose} title={t.wallet.title}>
      <div className="flex flex-col gap-4">
        <p className={PROSE}>{t.wallet.intro}</p>
        <WalletChooser onConnected={onClose} />
      </div>
    </Modal>
  );
}
