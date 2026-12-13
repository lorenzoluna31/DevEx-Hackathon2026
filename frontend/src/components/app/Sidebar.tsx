import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";

import { useT } from "@/i18n";
import { go } from "@/lib/router";
import { SIDEBAR_CLOSED, type SidebarEvent, type SidebarState, sidebarStep } from "@/lib/sidebar";
import type { Route } from "@/types";
import { LogoMark } from "@/ui/Logo";

import { hrefOf, TABS, tabOf } from "./tabs";

// The navigation of a desktop: a column of frosted glass that floats at the
// left of the page, over the brand's gradient. Collapsed it shows the logo
// and one icon per section; it opens over the content (which never moves:
// its margin is always the collapsed width) when the mouse rests on it, when
// the keyboard's focus is inside, or after a tap on the logo. The rules of
// when are in `lib/sidebar.ts`; the look is in `nav.css`.
//
// The section you are in is a solid pill in the colour of the content panel,
// joined to it by two inverted corners, like the tab of a folder; it slides
// to the next section when you change.

function useSidebar(): [SidebarState, (event: SidebarEvent) => void] {
  const [state, setState] = useState<SidebarState>(SIDEBAR_CLOSED);
  const current = useRef(state);
  const timer = useRef<number | null>(null);

  const dispatch = useCallback((event: SidebarEvent) => {
    const { state: next, effect } = sidebarStep(current.current, event);
    current.current = next;
    setState(next);
    if (effect === undefined) return;
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    if (effect.timer !== null) {
      const fired: SidebarEvent = { type: effect.timer === "open" ? "openTimer" : "closeTimer" };
      timer.current = window.setTimeout(() => {
        timer.current = null;
        dispatch(fired);
      }, effect.ms);
    }
  }, []);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );
  return [state, dispatch];
}

export function Sidebar({ route }: { route: Route }) {
  const t = useT();
  const active = tabOf(route);
  const index = TABS.findIndex((tab) => tab.route === active);
  const [state, dispatch] = useSidebar();
  const ref = useRef<HTMLElement>(null);

  // Escape closes it whatever opened it; a tap outside closes what a tap opened.
  useEffect(() => {
    if (!state.open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") dispatch({ type: "escape" });
    };
    const onPointer = (event: PointerEvent) => {
      if (ref.current !== null && !ref.current.contains(event.target as Node)) dispatch({ type: "outside" });
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [state.open, dispatch]);

  return (
    <nav
      ref={ref}
      aria-label={t.nav.label}
      className="sb"
      data-open={state.open}
      onPointerEnter={(event) => event.pointerType === "mouse" && dispatch({ type: "pointerEnter" })}
      onPointerLeave={(event) => event.pointerType === "mouse" && dispatch({ type: "pointerLeave" })}
      // Only the keyboard's focus opens it: a click focuses a link too, and
      // that should not keep the sidebar open once the mouse has gone.
      onFocus={(event) => {
        if ((event.target as HTMLElement).matches(":focus-visible")) dispatch({ type: "focusIn" });
      }}
      onBlur={(event) => {
        const to = event.relatedTarget as Node | null;
        if (to === null || ref.current === null || !ref.current.contains(to)) dispatch({ type: "focusOut" });
      }}
    >
      <div className="sb-head">
        <button
          type="button"
          className="sb-logo"
          aria-label={t.nav.menu}
          aria-expanded={state.open}
          onClick={() => dispatch({ type: "toggle" })}
        >
          <LogoMark className="size-6" />
        </button>
        <span className="sb-brand" aria-hidden>
          {t.common.appName}
        </span>
      </div>
      <ul className="sb-list" style={{ "--active": Math.max(index, 0) } as CSSProperties}>
        {index >= 0 && <li className="sb-active" aria-hidden />}
        {TABS.map(({ route: tab, Icon }, i) => {
          const current = active === tab;
          return (
            <li key={tab}>
              <a
                href={hrefOf(tab)}
                onClick={(event) => {
                  go(tab)(event);
                  dispatch({ type: "navigate" });
                }}
                aria-current={current ? "page" : undefined}
                aria-label={t.nav[tab]}
                className="sb-item"
                style={{ "--i": i } as CSSProperties}
              >
                <span className="sb-icon">
                  <Icon aria-hidden strokeWidth={2} />
                </span>
                <span className="sb-label" aria-hidden>
                  {t.nav[tab]}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
