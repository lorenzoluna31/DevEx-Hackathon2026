import { Wallet } from "lucide-react";
import { useState } from "react";

import { useFormat } from "@/hooks/useFormat";
import { useWallet } from "@/hooks/useWallet";
import { useT } from "@/i18n";
import { shorten } from "@/lib/format";
import { go, pathOf } from "@/lib/router";
import type { Route } from "@/types";
import { Button } from "@/ui/Button";
import { LogoMark } from "@/ui/Logo";
import { Dot } from "@/ui/Status";
import { FOCUS, MONO } from "@/ui/tokens";

import { LanguageToggle, NetworkStatus, ThemeToggle } from "./ShellControls";
import { WalletDialog } from "./WalletDialog";

/** "Connect wallet", or the wallet that is connected: its name, its address and its test ADA. */
function WalletButton() {
  const t = useT();
  const format = useFormat();
  const wallet = useWallet();
  const [open, setOpen] = useState(false);

  return (
    <>
      {wallet.status === "connected" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          className={`inline-flex h-11 max-w-full cursor-pointer items-center gap-2.5 rounded-control border border-line-strong bg-surface pl-3 pr-3.5 text-left transition-colors duration-[120ms] hover:bg-sunken ${FOCUS}`}
        >
          <Dot tone={wallet.wrongNetwork ? "bad" : "ok"} />
          <span className="flex min-w-0 flex-col">
            <span className="flex items-baseline gap-2 text-small font-semibold leading-4 text-ink">
              <span className="truncate">{wallet.wallet.name}</span>
              <span className={`hidden font-normal text-ink-3 sm:inline ${MONO}`}>
                {shorten(wallet.wallet.address, 9, 5)}
              </span>
            </span>
            <span className="text-caption tabular-nums leading-4 text-ink-3">
              {format.ada(wallet.wallet.lovelace)}
            </span>
          </span>
        </button>
      ) : (
        <Button
          icon={<Wallet />}
          loading={wallet.status === "connecting"}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          {t.header.connect}
        </Button>
      )}
      <WalletDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/**
 * The top of every view: its title, what it is for, and the wallet. On a
 * narrow screen it also carries what the sidebar holds on a wide one: the
 * mark, the state of the network and the language.
 */
export function Header({ route }: { route: Route }) {
  const t = useT();
  return (
    <header className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <a
          href={pathOf("wallet")}
          onClick={go("wallet")}
          aria-label={t.common.appName}
          className={`rounded-control lg:hidden ${FOCUS}`}
        >
          <LogoMark className="size-9" />
        </a>
        <div className="mr-auto min-w-0">
          <h1 className="truncate text-[1.375rem] font-semibold leading-7 tracking-[-0.012em] text-ink lg:text-title">
            {t.nav[route]}
          </h1>
          <p className="hidden text-small text-ink-3 md:block">{t.views[route]}</p>
        </div>
        <WalletButton />
      </div>
      <div className="flex items-center justify-between gap-3 lg:hidden">
        <NetworkStatus />
        <span className="flex items-center gap-1">
          <ThemeToggle />
          <LanguageToggle />
        </span>
      </div>
    </header>
  );
}
