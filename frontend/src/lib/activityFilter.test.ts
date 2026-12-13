import { describe, expect, it } from "vitest";

import { MERCHANT_B, sampleHistory, T0 } from "@/dev/fixtures";

import { filterEntries, folded, wayOf } from "./activityFilter";

// The filters of the activity sheet, on the movements already read.

describe("the activity filters", () => {
  const history = sampleHistory(T0);
  const nameOf = (entry: (typeof history)[number]) =>
    entry.puller === MERCHANT_B ? "Demo API Pro" : entry.puller === null ? entry.kind : "Demo Analytics";

  it("tells money in from money out, and leaves out what moved no dollars", () => {
    expect(history.filter((entry) => entry.kind === "deposit").every((entry) => wayOf(entry) === "in")).toBe(true);
    expect(history.filter((entry) => entry.kind === "charge").every((entry) => wayOf(entry) === "out")).toBe(true);
    expect(history.filter((entry) => entry.kind === "created").every((entry) => wayOf(entry) === null)).toBe(true);
  });

  it("keeps everything with no filter, and splits the rest by way", () => {
    expect(filterEntries(history, { way: "all", query: "" }, nameOf)).toHaveLength(history.length);
    const ins = filterEntries(history, { way: "in", query: "" }, nameOf);
    const outs = filterEntries(history, { way: "out", query: "" }, nameOf);
    expect(ins.length).toBeGreaterThan(0);
    expect(outs.length).toBeGreaterThan(0);
    expect(ins.some((entry) => outs.includes(entry))).toBe(false);
  });

  it("finds a merchant by part of its name, in any case and without accents", () => {
    const found = filterEntries(history, { way: "all", query: "  api PRO " }, nameOf);
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((entry) => entry.puller === MERCHANT_B)).toBe(true);
    expect(filterEntries(history, { way: "all", query: "nadie" }, nameOf)).toEqual([]);
    expect(folded("Música Plus")).toBe("musica plus");
  });
});
