import { type LucideIcon, ShieldCheck, Store, Wallet } from "lucide-react";

import { useT } from "@/i18n";
import { go, pathOf } from "@/lib/router";
import type { Route } from "@/types";
import { Logo } from "@/ui/Logo";
import { FOCUS, RAIL } from "@/ui/tokens";

import { LanguageToggle, NetworkStatus, ThemeToggle } from "./ShellControls";

// The three views of the app. The playground is a page of the development
// build that is reached by its address alone: it is no part of the product,
// so nothing here leads to it.
const ITEMS: { route: Route; icon: LucideIcon }[] = [
  { route: "wallet", icon: Wallet },
  { route: "merchant", icon: Store },
  { route: "security", icon: ShieldCheck },
];

/** A view in the sidebar of a wide screen: its icon and its name on one line. */
function RailLink({ route, icon: Icon, active }: { route: Route; icon: LucideIcon; active: boolean }) {
  const t = useT();
  return (
    <a
      href={pathOf(route)}
      onClick={go(route)}
      aria-current={active ? "page" : undefined}
      className={`flex h-11 items-center gap-3 rounded-control px-3 text-body transition-colors duration-[120ms] ${
        active
          ? "bg-brand-soft font-semibold text-brand-ink"
          : "font-medium text-ink-2 hover:bg-sunken hover:text-ink"
      } ${FOCUS}`}
    >
      <Icon aria-hidden className="size-5 shrink-0" strokeWidth={active ? 2.25 : 2} />
      {t.nav[route]}
    </a>
  );
}

/** The same view in the bar of a narrow screen: a target a thumb can hit. */
function TabLink({ route, icon: Icon, active }: { route: Route; icon: LucideIcon; active: boolean }) {
  const t = useT();
  return (
    <a
      href={pathOf(route)}
      onClick={go(route)}
      aria-current={active ? "page" : undefined}
      className={`relative flex h-16 flex-col items-center justify-center gap-1 text-caption ${
        active ? "font-semibold text-brand-ink" : "font-medium text-ink-3"
      } ${FOCUS} focus-visible:-outline-offset-2`}
    >
      {/* The view that is open is marked on the bar's edge, not by colour alone. */}
      {active && <span aria-hidden className="absolute inset-x-6 top-0 h-0.5 rounded-b-full bg-brand-ink" />}
      <Icon aria-hidden className="size-[1.375rem]" strokeWidth={active ? 2.25 : 2} />
      {t.nav[route]}
    </a>
  );
}

/**
 * The way around the app. On a wide screen, a sidebar: the mark, the three
 * views, and at its foot what the app is connected to and its language. On a
 * narrow one, a bar along the bottom with the three views, each a full tab.
 */
export function Sidebar({ route }: { route: Route }) {
  const t = useT();
  return (
    <>
      <aside
        className={`fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r px-3 pb-4 pt-5 lg:flex ${RAIL}`}
      >
        <a
          href={pathOf("wallet")}
          onClick={go("wallet")}
          aria-label={t.common.appName}
          className={`mx-2 self-start rounded-control ${FOCUS}`}
        >
          <Logo />
        </a>
        <nav aria-label={t.nav.label} className="mt-8 flex flex-col gap-1">
          {ITEMS.map((item) => (
            <RailLink key={item.route} {...item} active={item.route === route} />
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-4 border-t border-line px-2 pt-4">
          <NetworkStatus withBlock />
          <div className="flex items-center justify-between">
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </div>
      </aside>

      <nav
        aria-label={t.nav.label}
        className={`fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t pb-[env(safe-area-inset-bottom)] lg:hidden ${RAIL}`}
      >
        {ITEMS.map((item) => (
          <TabLink key={item.route} {...item} active={item.route === route} />
        ))}
      </nav>
    </>
  );
}
