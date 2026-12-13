import { Droplets, UserRound, Wallet } from "lucide-react";
import type { ReactNode } from "react";

import { CountUpMoney } from "@/components/CountUpMoney";
import { LanguageToggle, NetworkStatus, ThemeToggle } from "@/components/ShellControls";
import { WrongNetwork } from "@/components/WalletDialog";
import { FAUCET_ENABLED } from "@/config/network";
import { useChain } from "@/hooks/useChain";
import { useMyAccount } from "@/hooks/useMyAccount";
import { useTx } from "@/hooks/useTx";
import { useWallet } from "@/hooks/useWallet";
import { useT } from "@/i18n";
import { faucet } from "@/lib/actions";
import { TTEST_TOKEN } from "@/lib/onesign";
import { go } from "@/lib/router";
import type { Route } from "@/types";
import { Button, IconButton } from "@/ui/Button";
import { Bone } from "@/ui/Card";
import { Logo } from "@/ui/Logo";
import { Notice } from "@/ui/Notice";
import { FOCUS } from "@/ui/tokens";

import { useDialogs } from "./Dialogs";
import { MobileNav } from "./MobileNav";
import "./nav.css";
import { Sidebar } from "./Sidebar";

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
    <div className="app-band border-b border-warn-line bg-warn-soft">
      <div className="mx-auto flex w-full max-w-[1100px] flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-2 sm:px-6">
        <p className="text-small font-semibold text-warn">{t.testnet.banner}</p>
        <FaucetButton variant="ghost" size="sm" />
      </div>
    </div>
  );
}

function WalletButton() {
  const t = useT();
  const wallet = useWallet();
  const dialogs = useDialogs();
  // The wallet of the last visit coming back: its place, not a button.
  if (wallet.restoring && wallet.status !== "connected") return <Bone className="h-9 w-36 rounded-full" />;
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
        <CountUpMoney id="top.balance" quantity={dollars} token={TTEST_TOKEN} />
      </span>
    </button>
  );
}

function TopBar() {
  const t = useT();
  const dialogs = useDialogs();
  const { record } = useMyAccount();
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/85 backdrop-blur-md lg:static lg:border-b-0 lg:bg-transparent lg:backdrop-blur-none">
      <div className="mx-auto flex h-16 w-full max-w-[1100px] items-center gap-3 px-4 sm:px-6">
        {/* On a desktop the mark is at the top of the sidebar. */}
        <a href="/" onClick={go("home")} className={`rounded-md lg:hidden ${FOCUS}`} aria-label={t.nav.home}>
          <Logo />
        </a>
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
    <div className="app">
      <a
        href="#main"
        className={`sr-only z-50 rounded-control bg-surface px-3 py-2 text-small font-semibold text-ink focus:not-sr-only focus:fixed focus:left-3 focus:top-3 ${FOCUS}`}
      >
        {t.nav.skip}
      </a>
      <div className="app-frame" aria-hidden />
      <Sidebar route={route} />
      <div className="app-panel">
        <TestnetBand />
        <TopBar />
        <main
          id="main"
          className="mx-auto w-full max-w-[1100px] px-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))] pt-5 sm:px-6 lg:pb-16 lg:pt-2"
        >
          <Problems />
          {/* A page of its own for each route, which comes in with its own
              motion when the route changes (nav.css). */}
          <div key={route} className="page-enter">
            {children}
          </div>
        </main>
      </div>
      <MobileNav route={route} />
    </div>
  );
}
