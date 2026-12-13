import { describe, expect, it } from "vitest";

import { en } from "./en";
import { es } from "./es";

// The app speaks to someone who has never used crypto: no word of the
// protocol reaches the screen outside "Technical details" (`technical`) and
// the developer's setup screen (`setup`). This test reads every message in
// both languages, the fixed ones and the words inside the ones that are
// functions, and fails on any of the words below.

const FORBIDDEN: { word: string; pattern: RegExp }[] = [
  ["Smart Wallet", /smart\s*wallet/i],
  ["permiso", /\bpermisos?\b/i],
  ["permission", /\bpermissions?\b/i],
  ["puller", /\bpuller\b/i],
  ["payee", /\bpayee\b/i],
  ["período", /\bper[ií]odos?\b/i],
  ["period", /\bperiods?\b/i],
  ["datum", /\bdatums?\b/i],
  ["UTxO", /\butxos?\b/i],
  ["min-ADA", /\bmin[-\s]?ada\b/i],
  ["colateral", /\bcolateral\b/i],
  ["collateral", /\bcollateral\b/i],
  ["hash", /\bhash(es)?\b/i],
  ["policy", /\bpolic(y|ies)\b/i],
  ["redeemer", /\bredeemers?\b/i],
  ["validador", /\bvalidador(es)?\b/i],
  ["validator", /\bvalidators?\b/i],
  ["script", /\bscripts?\b/i],
  ["lovelace", /\blovelace\b/i],
  ["Settings", /\bSettings\b/],
  ["miembro", /\bmiembros?\b/i],
  ["member", /\bmembers?\b/i],
].map(([word, pattern]) => ({ word: word as string, pattern: pattern as RegExp }));

/** Groups whose words may be technical: the details disclosure and the developer's setup. */
const TECHNICAL_GROUPS = new Set(["technical", "setup"]);

/** The literal text inside a message function: its quoted strings and the fixed parts of its templates. */
function wordsOfFunction(fn: (...args: never[]) => unknown): string[] {
  const source = fn.toString();
  const pieces: string[] = [];
  for (const match of source.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)) {
    const text = match[1] ?? match[2] ?? match[3] ?? "";
    pieces.push(text.replace(/\$\{[^}]*\}/g, " "));
  }
  return pieces;
}

/** Every piece of visible text of a locale, with the path it came from. */
function visibleTexts(messages: unknown): { path: string; text: string }[] {
  const found: { path: string; text: string }[] = [];
  const walk = (value: unknown, path: string) => {
    if (typeof value === "string") found.push({ path, text: value });
    else if (typeof value === "function") {
      for (const text of wordsOfFunction(value as () => unknown)) found.push({ path, text });
    } else if (Array.isArray(value)) value.forEach((each, index) => walk(each, `${path}[${index}]`));
    else if (value !== null && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        if (path === "" && TECHNICAL_GROUPS.has(key)) continue;
        walk(child, path === "" ? key : `${path}.${key}`);
      }
    }
  };
  walk(messages, "");
  return found;
}

describe("the copy", () => {
  for (const [locale, messages] of [
    ["es", es],
    ["en", en],
  ] as const) {
    it(`has no technical word outside the details, in ${locale}`, () => {
      const texts = visibleTexts(messages);
      expect(texts.length).toBeGreaterThan(300);
      const offenders = texts.flatMap(({ path, text }) =>
        FORBIDDEN.filter(({ pattern }) => pattern.test(text)).map(({ word }) => `${path}: "${word}" in "${text}"`),
      );
      expect(offenders).toEqual([]);
    });
  }

  it("catches a forbidden word, in a fixed message and inside a function", () => {
    const planted = {
      plain: "Revocá el permiso",
      fn: (name: string) => `El período de ${name}`,
      technical: { fine: "Smart Wallet (hash)" },
    };
    const texts = visibleTexts(planted);
    const hits = texts.filter(({ text }) => FORBIDDEN.some(({ pattern }) => pattern.test(text)));
    expect(hits.map(({ path }) => path)).toEqual(["plain", "fn"]);
  });
});
