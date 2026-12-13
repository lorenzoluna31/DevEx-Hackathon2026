import { useSyncExternalStore } from "react";

import type { AccountParams } from "@off-chain/account.js";

import { NETWORK } from "@/config/network";
import type { AccountRecord } from "@/types";

import { parseAccountRecord } from "./onesign";

// The copy of an account a person keeps (OS-04). An account lives on chain,
// but this browser is what knows its six parameters: without them, no other
// browser can find it. The copy is those six public values, the same file the
// development CLI keeps as `account.json`. It holds no key and no secret.

const BACKED_UP_KEY = "onesign.backups.v1";

/** The text of a copy of the account. */
export function backupText(params: AccountParams): string {
  return `${JSON.stringify({ onesign: "account", network: NETWORK, ...params }, null, 2)}\n`;
}

/** The name the copy is saved under. */
export function backupFileName(address: string): string {
  return `onesign-account-${address.slice(-8)}.json`;
}

/** Hand the copy to the browser as a download, and remember it was saved. */
export function downloadBackup(record: AccountRecord): void {
  const blob = new Blob([backupText(record.params)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = backupFileName(record.address);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
  markBackedUp(record.address);
}

/**
 * An account from a copy. A copy written for another network is refused: the
 * CLI's own `account.json` names none, and is taken as it is.
 *
 * @throws AccountInputError (`parseAccountRecord`) when it is not a copy of an
 *   account of this network
 */
export function readBackup(text: string): AccountRecord {
  return parseAccountRecord(text);
}

function readBackedUp(): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(BACKED_UP_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((a): a is string => typeof a === "string") : [];
  } catch {
    return [];
  }
}

let backedUp = typeof window === "undefined" ? [] : readBackedUp();
const listeners = new Set<() => void>();

export function markBackedUp(address: string): void {
  if (backedUp.includes(address)) return;
  backedUp = [...backedUp, address];
  try {
    window.localStorage.setItem(BACKED_UP_KEY, JSON.stringify(backedUp));
  } catch {
    // Then the notice comes back on the next visit: harmless.
  }
  for (const listener of listeners) listener();
}

/** Whether a copy of the account at `address` was saved from this browser. */
export function useBackedUp(address: string | null): boolean {
  const list = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => backedUp,
  );
  return address !== null && list.includes(address);
}
