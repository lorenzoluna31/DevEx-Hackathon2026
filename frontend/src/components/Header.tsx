import { Wallet } from "lucide-react";
import { useState } from "react";

import { type ChainStatus, useChain } from "@/hooks/useChain";
import { useFormat } from "@/hooks/useFormat";
import { useWallet } from "@/hooks/useWallet";
import { LOCALES, useI18n, useT } from "@/i18n";
import { shorten } from "@/lib/format";
import type { Route } from "@/types";
import { LiveDot } from "@/ui/Badge";
import { Button } from "@/ui/Button";
import {
  BADGE_ALERT,
  BADGE_NEUTRAL,
  BADGE_PINK,
  BTN_GLASS,
  GLASS_INSET,
  MONO,
} from "@/ui/tokens";

import { WalletDialog } from "./WalletDialog";

/** Whether preprod answers: "Preprod · Live", with its pulsing dot, when it does. */
function NetworkPill() {
  const t = useT();
  const format = useFormat();
  const { status, tip } = useChain();

  const look: Record<ChainStatus, string> = {
    live: BADGE_PINK,
    connecting: BADGE_NEUTRAL,
    unconfigured: BADGE_NEUTRAL,
    // Not reaching the chain is a real failure: dark, with the red edge.
    offline: BADGE_ALERT,
  };
  return (
    <span
      role="status"
      title={tip === null ? undefined : t.header.block(format.integer(tip.height))}
      className={`inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-[0.8125rem] font-semibold ${look[status]}`}
    >
      {status === "live" ? (
        <LiveDot pulse />
      ) : (
        <span
          aria-hidden
          className={`size-2 rounded-full ${
            status === "offline" ? "bg-[#DC2626]" : "bg-slate-400 motion-safe:animate-pulse"
          }`}
        />
      )}
      {t.header.network[status]}
    </span>
  );
}

/** Spanish or English. The one in use is marked in pink. */
function LanguageToggle() {
  const { locale, setLocale, t } = useI18n();
  return (
    <div role="radiogroup" aria-label={t.header.language} className={`flex h-9 p-1 ${GLASS_INSET} rounded-full!`}>
      {LOCALES.map((option) => {
        const chosen = option === locale;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={chosen}
            onClick={() => setLocale(option)}
            className={`cursor-pointer rounded-full px-2.5 text-xs font-bold uppercase transition-colors ${
              chosen
                ? "border border-[#FBCFE8] bg-[#FCE7F3] text-[#BE185D] shadow-[0_2px_6px_-2px_rgba(236,72,153,0.45)]"
                : "border border-transparent text-slate-600 hover:text-[#0F172A]"
            }`}
          >
            {option}
          </button>
        );
      })}
    </div>
  );
}

/** "Connect wallet", or the wallet that is connected: its address and its test ADA. */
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
          className={`inline-flex h-11 cursor-pointer items-center gap-2.5 rounded-2xl border pl-3.5 pr-4 text-left transition-[filter] hover:brightness-[1.03] ${BTN_GLASS}`}
        >
          {wallet.wrongNetwork ? (
            <span aria-hidden className="size-2 rounded-full bg-[#DC2626]" />
          ) : (
            <LiveDot />
          )}
          <span className="flex flex-col leading-tight">
            <span className={`${MONO} text-[#0F172A]`}>{shorten(wallet.wallet.address, 10, 5)}</span>
            <span className="text-xs font-semibold tabular-nums text-slate-600">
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

/** The top of every view: its title, the state of the network, and the wallet. */
export function Header({ route }: { route: Route }) {
  const t = useT();
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <h1 className="mr-auto text-[1.75rem] font-extrabold leading-none tracking-[-0.03em] text-[#0F172A] sm:text-[2.125rem]">
        {t.nav[route]}
      </h1>
      <div className="flex flex-wrap items-center gap-2.5">
        <LanguageToggle />
        <NetworkPill />
        <WalletButton />
      </div>
    </header>
  );
}
