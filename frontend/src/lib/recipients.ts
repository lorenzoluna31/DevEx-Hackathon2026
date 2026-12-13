import type { HistoryEntry } from "@/types";

/**
 * Whom the account sent money to lately: the address each payment went to,
 * the latest first, each once, and only those `usable` still accepts (a
 * wallet of the test network, never a OneSign account).
 */
export function recentRecipients(
  entries: readonly Pick<HistoryEntry, "kind" | "counterparty">[],
  usable: (address: string) => boolean,
  max = 6,
): string[] {
  const found: string[] = [];
  for (const entry of entries) {
    const address = entry.counterparty;
    if (entry.kind !== "payment" || address === null || found.includes(address) || !usable(address)) continue;
    found.push(address);
    if (found.length === max) break;
  }
  return found;
}
