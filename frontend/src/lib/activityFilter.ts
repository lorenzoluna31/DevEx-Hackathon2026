import type { HistoryEntry } from "@/types";

// The filters of the activity sheet: by the way the money went, and by a
// merchant's name. They work on the movements already read, nothing more.

export type MoneyWay = "all" | "in" | "out";

/** Whether a movement brought dollars in, took them out, or moved none. */
export function wayOf(entry: HistoryEntry): "in" | "out" | null {
  const dollars = entry.deltas
    .filter((delta) => delta.token.kind === "usdm" || delta.token.kind === "test")
    .reduce((sum, delta) => sum + delta.quantity, 0n);
  return dollars > 0n ? "in" : dollars < 0n ? "out" : null;
}

/** Lower case, without accents: "Música" is found by "musica". */
export function folded(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase();
}

/**
 * The movements that go the way asked and whose merchant's name (or, for the
 * ones without a merchant, whose title) has the words searched.
 */
export function filterEntries(
  entries: readonly HistoryEntry[],
  filter: { way: MoneyWay; query: string },
  nameOf: (entry: HistoryEntry) => string,
): HistoryEntry[] {
  const query = folded(filter.query.trim());
  return entries.filter(
    (entry) =>
      (filter.way === "all" || wayOf(entry) === filter.way) &&
      (query === "" || folded(nameOf(entry)).includes(query)),
  );
}
