import type { CSSProperties } from "react";

import { useT } from "@/i18n";
import { go } from "@/lib/router";
import type { Route } from "@/types";

import { hrefOf, TABS, tabOf } from "./tabs";

// The navigation of a phone: a dark glass pill that floats at the bottom of
// the screen, clear of its edge and of the home indicator. The section you
// are in is a white pill inside it, which slides to the next one.

export function MobileNav({ route }: { route: Route }) {
  const t = useT();
  const active = tabOf(route);
  const index = TABS.findIndex((tab) => tab.route === active);
  return (
    <nav aria-label={t.nav.label} className="mnav">
      <ul className="mnav-list" style={{ "--active": Math.max(index, 0) } as CSSProperties}>
        {index >= 0 && <li className="mnav-active" aria-hidden />}
        {TABS.map(({ route: tab, Icon }) => (
          <li key={tab}>
            <a
              href={hrefOf(tab)}
              onClick={go(tab)}
              aria-current={active === tab ? "page" : undefined}
              aria-label={t.nav[tab]}
              className="mnav-item"
            >
              <Icon aria-hidden strokeWidth={2.1} />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
