import { Activity, Droplets, Home, Repeat, Store, UserRound, Wallet } from "lucide-react";
import type { ReactNode } from "react";

import { LanguageToggle, NetworkStatus, ThemeToggle } from "@/components/ShellControls";
import { WrongNetwork } from "@/components/WalletDialog";
import { FAUCET_ENABLED } from "@/config/network";
import { useChain } from "@/hooks/useChain";
import { useFormat } from "@/hooks/useFormat";
import { useMyAccount } from "@/hooks/useMyAccount";
import { useTx } from "@/hooks/useTx";
import { useWallet } from "@/hooks/useWallet";
import { useT } from "@/i18n";
import { faucet } from "@/lib/actions";
import { TTEST_TOKEN } from "@/lib/onesign";
import { go } from "@/lib/router";
import type { Route } from "@/types";
import { Button, IconButton } from "@/ui/Button";
import { Logo } from "@/ui/Logo";
import { Notice } from "@/ui/Notice";
import { FOCUS } from "@/ui/tokens";

import { useDialogs } from "./Dialogs";

const TABS = [
  { route: "home", Icon: Home },
  { route: "subscriptions", Icon: Repeat },
  { route: "activity", Icon: Activity },
  { route: "business", Icon: Store },
] as const satisfies readonly { route: Route; Icon: unknown }[];

/** The page a tab stands for: the link page belongs to the subscriptions. */
function tabOf(route: Route): Route {
  if (route === "subscribe") return "subscriptions";
  if (route === "start") return "home";
  return route;
}

/** "Conseguir saldo de prueba": $100 of tTEST to the connected wallet. */
export function FaucetButton({ size = "sm", variant = "secondary" }: { size?: "sm" | "md" | "lg"; variant?: "secondary" | "primary" | "ghost" }) {
  const t = useT();
  const tx = useTx();
  const wallet = useWallet();
  const dialogs = useDialogs();
  if (!FAUCET_ENABLED) return null;
  const run = async () => {
    if (wallet.status !== "connected") {
      dialogs.open("wallet");
      return;
    }
    await tx.run(
      { key: "faucet", title: t.testnet.faucetRunning, success: t.testnet.faucetDone },
      async (session) => {
        const minted = await faucet(session);
        await wallet.refresh();
        return minted;
      },
    );
  };
  return (
    <Button
      variant={variant}
      size={size}
      icon={<Droplets />}
      loading={tx.activity?.key === "faucet"}
      disabled={tx.busy && tx.activity?.key !== "faucet"}
      onClick={run}
    >
      {t.testnet.faucet}
    </Button>
  );
}

/** The band every page has: this is a test network, and how to get test money. */
function TestnetBand() {
  const t = useT();
  return (
    <div className="border-b border-warn-line bg-warn-soft">
      <div className="mx-auto flex w-full max-w-[1100px] flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-2 sm:px-6">
        <p className="text-small font-semibold text-warn">{t.testnet.banner}</p>
        <FaucetButton variant="ghost" size="sm" />
      </div>
    </div>
  );
}

function WalletButton() {
  const t = useT();
  const format = useFormat();
  const wallet = useWallet();
  const dialogs = useDialogs();
  if (wallet.status !== "connected") {
    return (
      <Button variant="primary" size="sm" icon={<Wallet />} onClick={() => dialogs.open("wallet")}>
        <span className="sm:hidden">{t.header.connectShort}</span>
        <span className="hidden sm:inline">{t.header.connect}</span>
      </Button>
    );
  }
  const dollars = wallet.wallet.tusdm + wallet.wallet.ttest;
  return (
    <button
      type="button"
      onClick={() => dialogs.open("wallet")}
      aria-label={t.header.menu}
      className={`flex h-9 items-center gap-2 rounded-full border border-line bg-surface pl-2 pr-3 text-small font-semibold text-ink transition-colors duration-150 hover:border-line-strong pointer-coarse:h-11 ${FOCUS}`}
    >
      <span
        aria-hidden
        className={`size-2 rounded-full ${wallet.wrongNetwork ? "bg-bad" : "bg-ok"}`}
      />
      <span className="max-w-24 truncate">{wallet.wallet.name}</span>
      <span className="hidden tabular-nums text-ink-3 sm:inline">
        {format.money(dollars, TTEST_TOKEN)}
      </span>
    </button>
  );
}

function TopBar({ route }: { route: Route }) {
  const t = useT();
  const dialogs = useDialogs();
  const { record } = useMyAccount();
  const active = tabOf(route);
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-[1100px] items-center gap-3 px-4 sm:px-6">
        <a href="/" onClick={go("home")} className={`rounded-md ${FOCUS}`} aria-label={t.nav.home}>
          <Logo />
        </a>
        <nav aria-label={t.nav.label} className="ml-6 hidden items-center gap-1 lg:flex">
          {TABS.map(({ route: tab }) => (
            <a
              key={tab}
              href={tab === "home" ? "/" : `/${tab}`}
              onClick={go(tab)}
              aria-current={active === tab ? "page" : undefined}
              className={`whitespace-nowrap rounded-full px-3.5 py-2 text-small font-semibold transition-colors duration-150 ${FOCUS} ${
                active === tab ? "bg-brand-soft text-brand-ink" : "text-ink-2 hover:bg-sunken hover:text-ink"
              }`}
            >
              {t.nav[tab]}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <div className="hidden 2xl:block">
            <NetworkStatus />
          </div>
          <div className="hidden sm:block">
            <LanguageToggle />
          </div>
          <ThemeToggle />
          {record !== null && (
            <IconButton label={t.account.title} onClick={() => dialogs.open("account")}>
              <UserRound />
            </IconButton>
          )}
          <WalletButton />
        </div>
      </div>
    </header>
  );
}

function BottomTabs({ route }: { route: Route }) {
  const t = useT();
  const active = tabOf(route);
  return (
    <nav
      aria-label={t.nav.label}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
    >
      <ul className="mx-auto grid max-w-md grid-cols-4">
        {TABS.map(({ route: tab, Icon }) => {
          const current = active === tab;
          return (
            <li key={tab}>
              <a
                href={tab === "home" ? "/" : `/${tab}`}
                onClick={go(tab)}
                aria-current={current ? "page" : undefined}
                className={`flex h-16 flex-col items-center justify-center gap-1 text-caption font-semibold transition-colors duration-150 ${FOCUS} ${
                  current ? "text-brand-ink" : "text-ink-3 hover:text-ink"
                }`}
              >
                <span
                  className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-150 ${current ? "bg-brand-soft" : ""}`}
                >
                  <Icon aria-hidden className="size-5" />
                </span>
                {t.nav[tab]}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** What stands between the person and the chain, said once above every page. */
function Problems() {
  const t = useT();
  const { wrongNetwork } = useWallet();
  const { status } = useChain();
  if (!wrongNetwork && status !== "offline") return null;
  return (
    <div className="mb-5 flex flex-col gap-3">
      {wrongNetwork && <WrongNetwork />}
      {status === "offline" && (
        <Notice kind="warning" title={t.header.network.offline}>
          {t.errors.providerUnreachable}
        </Notice>
      )}
    </div>
  );
}

export function Shell({ route, children }: { route: Route; children: ReactNode }) {
  const t = useT();
  return (
    <div className="min-h-dvh bg-canvas">
      <a
        href="#main"
        className={`sr-only z-50 rounded-control bg-surface px-3 py-2 text-small font-semibold text-ink focus:not-sr-only focus:fixed focus:left-3 focus:top-3 ${FOCUS}`}
      >
        {t.nav.skip}
      </a>
      <TestnetBand />
      <TopBar route={route} />
      <main id="main" className="mx-auto w-full max-w-[1100px] px-4 pb-32 pt-5 sm:px-6 lg:pb-16 lg:pt-8">
        <Problems />
        {children}
      </main>
      <BottomTabs route={route} />
    </div>
  );
}
