import { Activity, Home, Repeat, Store } from "lucide-react";

import type { Route } from "@/types";

/** The four sections of the app, in the order the navigation shows them. */
export const TABS = [
  { route: "home", Icon: Home },
  { route: "subscriptions", Icon: Repeat },
  { route: "activity", Icon: Activity },
  { route: "business", Icon: Store },
] as const satisfies readonly { route: Route; Icon: unknown }[];

export type Tab = (typeof TABS)[number]["route"];

/** The section a page belongs to: a plan's link page is one of the subscriptions. */
export function tabOf(route: Route): Tab | null {
  if (route === "subscribe") return "subscriptions";
  if (route === "start") return "home";
  return TABS.some((tab) => tab.route === route) ? (route as Tab) : null;
}

/** The address of a section. */
export function hrefOf(tab: Tab): string {
  return tab === "home" ? "/" : `/${tab}`;
}
