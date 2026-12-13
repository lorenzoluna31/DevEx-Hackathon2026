import { type MouseEvent, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

import type { Route } from "@/types";

// A handful of pages do not need a routing library: the address bar is the
// state. A page's query (`?plan=…`, `?customer=…`) travels with it.

const PATHS: Record<Route, string> = {
  home: "/",
  subscriptions: "/subscriptions",
  activity: "/activity",
  business: "/business",
  subscribe: "/subscribe",
  start: "/start",
  playground: "/playground",
};

/** Paths of earlier versions, and where they lead now. */
const LEGACY: Record<string, Route> = {
  "/merchant": "business",
  "/security": "home",
  "/wallet": "home",
};

/** The path of a page. */
export function pathOf(route: Route): string {
  return PATHS[route];
}

/**
 * The page a path shows. Anything unknown is the home page, and so is the
 * playground wherever it does not exist.
 */
export function routeOf(pathname: string, withPlayground: boolean): Route {
  const path = pathname.replace(/\/+$/, "") || "/";
  const legacy = LEGACY[path];
  if (legacy !== undefined) return legacy;
  for (const [route, routePath] of Object.entries(PATHS) as [Route, string][]) {
    if (routePath !== "/" && path === routePath) {
      return route === "playground" && !withPlayground ? "home" : route;
    }
  }
  return "home";
}

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

function notify(): void {
  for (const listener of listeners) listener();
}

/** The order of the tabs: a page further on slides in from the right. */
const TAB_ORDER: Partial<Record<Route, number>> = { home: 0, subscriptions: 1, activity: 2, business: 3 };

/**
 * How a change of page moves (`nav.css`): the next tab slides in from the
 * right and an earlier one from the left; anything else fades in; `shared` is
 * an element that goes from one page to the other (a wallet card that becomes
 * its subscription), with the rest fading in.
 */
export function wayOf(from: Route, to: Route, shared: boolean): "forward" | "back" | "fade" | "shared" {
  if (shared) return "shared";
  const a = TAB_ORDER[from];
  const b = TAB_ORDER[to];
  if (a === undefined || b === undefined || a === b) return "fade";
  return b > a ? "forward" : "back";
}

type ViewTransitionDocument = Document & {
  startViewTransition?(update: () => void): { finished: Promise<void> };
};

/** The latest change of page: the mark of an earlier one is no longer its own. */
let latest = 0;

/**
 * Change the page, with motion where it is welcome. Only the page that comes
 * in moves, in its place under the navigation, as `html[data-nav-way]` tells
 * `nav.css`; the mark goes once the page has come in. A wallet card that flies
 * to its subscription is the one view transition, where there are.
 */
function moving(update: () => void, way: ReturnType<typeof wayOf>): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    update();
    return;
  }
  const root = document.documentElement;
  const mine = ++latest;
  root.dataset.navWay = way;
  const unmark = () => {
    if (mine === latest) delete root.dataset.navWay;
  };
  const doc = document as ViewTransitionDocument;
  if (way === "shared" && doc.startViewTransition !== undefined) {
    void doc.startViewTransition(() => flushSync(update)).finished.finally(unmark);
    return;
  }
  update();
  // The page comes in within 250 ms of its first frame: its end, or two
  // seconds at most, takes the mark away.
  const ended = (event: AnimationEvent) => {
    if (event.target instanceof Element && event.target.classList.contains("page-enter")) done();
  };
  const done = () => {
    document.removeEventListener("animationend", ended);
    window.clearTimeout(timer);
    unmark();
  };
  document.addEventListener("animationend", ended);
  const timer = window.setTimeout(done, 2_000);
}

/**
 * Go to a page, as a link would, with a query when one is given. `shared`
 * when an element of this page carries `view-transition-name: subscription`
 * to its place on the next one.
 */
export function navigate(route: Route, query: Record<string, string> = {}, options: { shared?: boolean } = {}): void {
  const search = new URLSearchParams(query).toString();
  const target = pathOf(route) + (search.length > 0 ? `?${search}` : "");
  if (window.location.pathname + window.location.search === target) return;
  const from = routeOf(window.location.pathname, import.meta.env.DEV);
  moving(() => {
    window.history.pushState(null, "", target);
    window.scrollTo(0, 0);
    notify();
  }, wayOf(from, route, options.shared === true));
}

/** Take a key out of the query, leaving the page where it is. */
export function dropQuery(key: string): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(key)) return;
  url.searchParams.delete(key);
  window.history.replaceState(null, "", url.pathname + url.search);
  notify();
}

/** The click of a link that changes the page without loading it again. */
export function go(route: Route, query?: Record<string, string>) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    // A click that asks for a new tab or window is left to the browser.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    navigate(route, query);
  };
}

/** The page the address bar names. */
export function useRoute(): Route {
  const pathname = useSyncExternalStore(subscribe, () => window.location.pathname);
  // The playground is a development page: `/playground` is the home page in
  // a production build.
  return routeOf(pathname, import.meta.env.DEV);
}

/** A value of the address bar's query. */
export function useQuery(key: string): string | null {
  const search = useSyncExternalStore(subscribe, () => window.location.search);
  return new URLSearchParams(search).get(key);
}
