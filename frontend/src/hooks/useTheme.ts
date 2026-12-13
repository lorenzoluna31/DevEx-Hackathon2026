import { useSyncExternalStore } from "react";

// Dark or light. The choice is kept in the browser; until one is made the
// app is dark. The theme is an attribute of the document, which
// the stylesheet reads: `index.html` sets it before the first paint.

export type Theme = "light" | "dark";

const STORAGE_KEY = "onesign.theme";
const listeners = new Set<() => void>();


function storedTheme(): Theme | null {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === "light" || stored === "dark" ? stored : null;
  } catch {
    // Storage can be refused (private mode, a sandboxed frame).
    return null;
  }
}

const currentTheme = (): Theme => storedTheme() ?? "dark";

function apply(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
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
