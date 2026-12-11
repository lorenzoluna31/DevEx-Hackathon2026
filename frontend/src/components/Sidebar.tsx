import { FlaskConical, type LucideIcon, ShieldCheck, Store, Wallet } from "lucide-react";
import type { MouseEvent } from "react";

import { useT } from "@/i18n";
import { navigate, pathOf } from "@/lib/router";
import type { Route } from "@/types";
import { BTN_BLUE_3D, DOT_PINK, GLASS_CAPSULE, GLASS_RAIL } from "@/ui/tokens";

const ITEMS: { route: Route; icon: LucideIcon }[] = [
  { route: "wallet", icon: Wallet },
  { route: "merchant", icon: Store },
  { route: "security", icon: ShieldCheck },
];
// The playground is a page of the development build only.
if (import.meta.env.DEV) ITEMS.push({ route: "playground", icon: FlaskConical });

/** A link that changes the view without loading the page again. */
function go(route: Route) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    // A click that asks for a new tab or window is left to the browser.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    navigate(route);
  };
}

/** The mark: a "1" over one stroke of a pen, with the dot of what is live. */
function Logo() {
  const t = useT();
  return (
    <a
      href={pathOf("wallet")}
      onClick={go("wallet")}
      aria-label={t.common.appName}
      className={`relative flex size-12 items-center justify-center rounded-2xl border ${BTN_BLUE_3D}`}
    >
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        className="size-7"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M9.6 7.4 12.6 5v9.6" />
        <path d="M5 18.6c2.3-2.2 3.7 1.5 6 -.2 1.9-1.4 3 .9 8-1.1" />
      </svg>
      <span aria-hidden className={`absolute -right-1 -top-1 size-3 border-2 border-white ${DOT_PINK}`} />
    </a>
  );
}

function NavLink({
  route,
  icon: Icon,
  active,
  layout,
}: {
  route: Route;
  icon: LucideIcon;
  active: boolean;
  layout: "rail" | "bar";
}) {
  const t = useT();
  return (
    <a
      href={pathOf(route)}
      onClick={go(route)}
      aria-current={active ? "page" : undefined}
      className={`group relative flex flex-col items-center gap-1 rounded-2xl text-[0.6875rem] font-semibold leading-4 ${
        layout === "rail" ? "px-1 py-1.5" : "min-w-16 flex-1 px-2 py-1"
      }`}
    >
      {active && (
        // The bar of the page that is open: on the edge of the rail, or on
        // top of the bottom bar.
        <span
          aria-hidden
          className={`absolute rounded-full bg-[#0033AD] shadow-[0_0_14px_2px_rgba(0,51,173,0.55)] ${
            layout === "rail" ? "-left-3 top-2 h-10 w-1" : "-top-1.5 left-1/2 h-1 w-9 -translate-x-1/2"
          }`}
        />
      )}
      <span
        className={`flex size-11 items-center justify-center rounded-2xl transition-colors ${
          active
            ? `${GLASS_CAPSULE} text-[#0033AD]`
            : "text-slate-500 group-hover:bg-white/60 group-hover:text-[#0F172A]"
        }`}
      >
        <Icon aria-hidden className="size-5" strokeWidth={active ? 2.4 : 2} />
      </span>
      <span className={active ? "text-[#0F172A]" : "text-slate-600"}>{t.nav[route]}</span>
    </a>
  );
}

/**
 * The way around the app: a narrow rail of glass on the left of a wide
 * screen, a bar along the bottom of a narrow one.
 */
export function Sidebar({ route }: { route: Route }) {
  const t = useT();
  return (
    <>
      <aside
        className={`fixed inset-y-4 left-4 z-30 hidden w-[5.75rem] flex-col items-center rounded-[1.75rem] px-3 py-5 lg:flex ${GLASS_RAIL}`}
      >
        <Logo />
        <nav aria-label={t.nav.label} className="mt-8 flex w-full flex-col gap-2">
          {ITEMS.map((item) => (
            <NavLink key={item.route} {...item} active={item.route === route} layout="rail" />
          ))}
        </nav>
      </aside>

      <nav
        aria-label={t.nav.label}
        className={`fixed inset-x-3 bottom-3 z-30 flex justify-around rounded-[1.5rem] px-2 pb-1 pt-2 lg:hidden ${GLASS_RAIL}`}
      >
        {ITEMS.map((item) => (
          <NavLink key={item.route} {...item} active={item.route === route} layout="bar" />
        ))}
      </nav>
    </>
  );
}
