import { type MouseEvent, useSyncExternalStore } from "react";

import type { Route } from "@/types";

// Four pages do not need a routing library: the address bar is the state.

const PATHS: Record<Route, string> = {
  wallet: "/",
  merchant: "/merchant",
  security: "/security",
  playground: "/playground",
};

/** The path of a view. */
export function pathOf(route: Route): string {
  return PATHS[route];
}

/**
 * The view a path shows. Anything unknown is the wallet view, and so is the
 * playground wherever it does not exist.
 */
export function routeOf(pathname: string, withPlayground: boolean): Route {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === PATHS.merchant) return "merchant";
  if (path === PATHS.security) return "security";
  if (path === PATHS.playground && withPlayground) return "playground";
  return "wallet";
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

/** Go to a view, as a link would. */
export function navigate(route: Route): void {
  const path = pathOf(route);
  if (window.location.pathname === path) return;
  window.history.pushState(null, "", path);
  window.scrollTo(0, 0);
  for (const listener of listeners) listener();
}

/** The click of a link that changes the view without loading the page again. */
export function go(route: Route) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    // A click that asks for a new tab or window is left to the browser.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    navigate(route);
  };
}

/** The view the address bar names. */
export function useRoute(): Route {
  const pathname = useSyncExternalStore(subscribe, () => window.location.pathname);
  // The playground is a development page: `/playground` is the wallet view
  // in a production build.
  return routeOf(pathname, import.meta.env.DEV);
}
