import { type MouseEvent, useSyncExternalStore } from "react";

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

/** Go to a page, as a link would, with a query when one is given. */
export function navigate(route: Route, query: Record<string, string> = {}): void {
  const search = new URLSearchParams(query).toString();
  const target = pathOf(route) + (search.length > 0 ? `?${search}` : "");
  if (window.location.pathname + window.location.search === target) return;
  window.history.pushState(null, "", target);
  window.scrollTo(0, 0);
  notify();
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
