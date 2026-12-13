import { describe, expect, it } from "vitest";

import { CARD_PALETTE, cardColorFor, cardColorIndex, hashSeed, stackColors } from "./walletColors";

// WCAG 2.2 relative luminance and contrast ratio.
function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** White laid over a colour at some opacity: the card's gloss. */
function glossed(background: string, alpha: number): string {
  const mix = (offset: number) =>
    Math.round(255 * alpha + Number.parseInt(background.slice(offset, offset + 2), 16) * (1 - alpha))
      .toString(16)
      .padStart(2, "0");
  return `#${mix(1)}${mix(3)}${mix(5)}`;
}

describe("the colours of the wallet's cards", () => {
  it("are picked deterministically from the seed", () => {
    expect(hashSeed("demo-api-pro")).toBe(hashSeed("demo-api-pro"));
    expect(cardColorFor("demo-api-pro")).toBe(cardColorFor("demo-api-pro"));
    expect(hashSeed("")).toBe(0x811c9dc5);
    for (const seed of ["a", "b", "permission-1", "Música Plus", "🎧"]) {
      const index = cardColorIndex(seed);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(CARD_PALETTE.length);
      expect(cardColorFor(seed)).toBe(CARD_PALETTE[index]);
    }
  });

  it("use every entry of the palette for some seed", () => {
    const used = new Set(Array.from({ length: 200 }, (_, i) => cardColorIndex(`seed-${i}`)));
    expect(used.size).toBe(CARD_PALETTE.length);
  });

  it("never give two neighbouring cards the same colour", () => {
    // Find two seeds that hash to the same entry, then stack them.
    const first = "seed-0";
    const twin = Array.from({ length: 500 }, (_, i) => `twin-${i}`).find(
      (seed) => cardColorIndex(seed) === cardColorIndex(first),
    ) as string;
    const colors = stackColors([first, twin, first]);
    expect(colors[0]).toBe(cardColorFor(first));
    expect(colors[1]).not.toBe(colors[0]);
    expect(colors[2]).not.toBe(colors[1]);
    expect(stackColors([first, twin])).toEqual(stackColors([first, twin]));
  });

  it("keep their text at 4.5:1 or more on both ends of every gradient", () => {
    for (const color of CARD_PALETTE) {
      const top = contrast(color.ink, glossed(color.from, color.gloss));
      const plainTop = contrast(color.ink, color.from);
      const bottom = contrast(color.ink, color.to);
      expect(Math.min(top, plainTop, bottom), color.name).toBeGreaterThanOrEqual(4.5);
    }
  });
});
