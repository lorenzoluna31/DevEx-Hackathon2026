import { useSyncExternalStore } from "react";

// Light or dark. The choice is kept in the browser; until one is made the
// app follows the system. The theme is an attribute of the document, which
// the stylesheet reads: `index.html` sets it before the first paint.

export type Theme = "light" | "dark";

const STORAGE_KEY = "onesign.theme";
const listeners = new Set<() => void>();

const systemTheme = (): Theme =>
  window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";

function storedTheme(): Theme | null {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === "light" || stored === "dark" ? stored : null;
  } catch {
    // Storage can be refused (private mode, a sandboxed frame).
    return null;
  }
}

const currentTheme = (): Theme => storedTheme() ?? systemTheme();

function apply(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // A system that changes its theme is followed while no choice was made.
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const follow = () => {
    apply(currentTheme());
    listener();
  };
  system.addEventListener("change", follow);
  return () => {
    listeners.delete(listener);
    system.removeEventListener("change", follow);
  };
}

/** Choose a theme, and keep the choice. */
export function setTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // The choice then lasts for this visit only.
  }
  apply(theme);
  for (const listener of listeners) listener();
}

/** The theme in use. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, () => {
    const theme = (document.documentElement.dataset.theme as Theme | undefined) ?? currentTheme();
    return theme === "dark" ? "dark" : "light";
  });
}
