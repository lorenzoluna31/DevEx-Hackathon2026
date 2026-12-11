import { describe, expect, it } from "vitest";

import { COLOR } from "./tokens";

// The contrast of the palette, computed as WCAG 2.1 defines it. AA asks for
// 4.5:1 for text, 3:1 for large text (24 px, or 18.66 px bold) and 3:1 for
// what is not text: icons, borders, the marks of a chart.

const SLATE_100 = "#F1F5F9";
const SLATE_300 = "#CBD5E1";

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

const AA_TEXT = 4.5;
const AA_LARGE = 3;
const AA_GRAPHIC = 3;

describe("the contrast function", () => {
  it("gives the two ends of the scale", () => {
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrast("#FFFFFF", "#FFFFFF")).toBe(1);
  });
});

describe("pink", () => {
  it("carries white text at the large size only", () => {
    const ratio = contrast(COLOR.white, COLOR.pink);
    // The Deposit button: 19 px bold on #EC4899.
    expect(ratio).toBeGreaterThanOrEqual(AA_LARGE);
    // And the reason the pink button has no small size.
    expect(ratio).toBeLessThan(AA_TEXT);
  });

  it("darkens under the label of the pink button", () => {
    // The gradient ends in the dark pink, where white reads at any size.
    expect(contrast(COLOR.white, COLOR.pinkText)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it("is read as text in its dark shade, on its soft background and on white", () => {
    // Badges, the "Preprod · Live" pill, the language toggle.
    expect(contrast(COLOR.pinkText, COLOR.pinkSoft)).toBeGreaterThanOrEqual(AA_TEXT);
    // The number of the stepper's current step.
    expect(contrast(COLOR.pinkText, COLOR.white)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it("is told from the surface as a mark: a dot, a ring, the chart's limit line", () => {
    expect(contrast(COLOR.pink, COLOR.white)).toBeGreaterThanOrEqual(AA_GRAPHIC);
  });

  it("is read as a link on a toast's dark glass, in its light shade", () => {
    expect(contrast(COLOR.pinkGlow, COLOR.ink)).toBeGreaterThanOrEqual(AA_TEXT);
    expect(contrast(COLOR.pinkLight, COLOR.ink)).toBeGreaterThanOrEqual(AA_GRAPHIC);
  });
});

describe("blue and dark", () => {
  it("carry white text at any size, along the whole of their gradients", () => {
    for (const background of [COLOR.blueLight, COLOR.blue, COLOR.blueDeep, COLOR.indigo, COLOR.ink]) {
      expect(contrast(COLOR.white, background), background).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it("are read as text on white", () => {
    expect(contrast(COLOR.ink, COLOR.white)).toBeGreaterThanOrEqual(7);
    expect(contrast(COLOR.blue, COLOR.white)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it("mark the chart's main series against the surface", () => {
    expect(contrast(COLOR.blueLight, COLOR.white)).toBeGreaterThanOrEqual(AA_GRAPHIC);
  });
});

describe("metadata", () => {
  it("is read on a card in slate 500, and in a well in slate 600", () => {
    expect(contrast(COLOR.slate500, COLOR.white)).toBeGreaterThanOrEqual(AA_TEXT);
    expect(contrast(COLOR.slate600, SLATE_100)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it("is read on dark glass in slate 300", () => {
    expect(contrast(SLATE_300, COLOR.ink)).toBeGreaterThanOrEqual(AA_TEXT);
  });
});

describe("red", () => {
  it("marks what was revoked or refused: an edge and an icon on the dark", () => {
    expect(contrast(COLOR.red, COLOR.ink)).toBeGreaterThanOrEqual(AA_GRAPHIC);
  });

  it("carries white text when it is solid: a real error", () => {
    expect(contrast(COLOR.white, COLOR.red)).toBeGreaterThanOrEqual(AA_TEXT);
  });
});
