import { useCallback, useSyncExternalStore } from "react";

// Whether the balance is hidden behind dots. The choice is kept in the
// browser, so it survives a reload, and every component that reads it sees
// the same value: a toggle in one place hides the balance everywhere, in
// other tabs of the app too.

const STORAGE_KEY = "onesign.balance.hidden";
const listeners = new Set<() => void>();
/** The value as last read or written; null until the first read. */
let cached: boolean | null = null;

function read(): boolean {
  if (cached !== null) return cached;
  try {
    cached = window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    // Storage can be refused (private mode, a sandboxed frame).
    cached = false;
  }
  return cached;
}

function write(hidden: boolean): void {
  cached = hidden;
  try {
    if (hidden) window.localStorage.setItem(STORAGE_KEY, "1");
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // The choice then lasts for this visit only.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab changed it.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    cached = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Whether the balance is hidden, and the function that flips it. */
export function useHiddenBalance(): [hidden: boolean, toggle: () => void] {
  const hidden = useSyncExternalStore(subscribe, read, () => false);
  const toggle = useCallback(() => write(!read()), []);
  return [hidden, toggle];
}
