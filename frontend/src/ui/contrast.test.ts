import { describe, expect, it } from "vitest";

import { COLOR, COLOR_DARK } from "./tokens";

// The stylesheet as it is written. Vitest hands a test an empty file for any
// CSS import, so it is read from the disk; the module is named in two parts
// so that the app's types, which know nothing of Node, are not asked for it.
const { readFileSync } = (await import(/* @vite-ignore */ `node:${"fs"}`)) as {
  readFileSync(path: URL, encoding: "utf-8"): string;
};
const styles = readFileSync(new URL("../index.css", import.meta.url), "utf-8");

// The contrast of the palette, computed as WCAG 2.2 defines it. AA asks for
// 4.5:1 for text, 3:1 for large text (24 px, or 18.66 px bold) and 3:1 for
// what is not text and has to be seen: icons, the edge of a field, the marks
// of the strip of periods.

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

/** A colour laid over another at some opacity: white at 80% on the brand's blue. */
function over(foreground: string, background: string, alpha: number): string {
  const mix = (offset: number) =>
    Math.round(
      Number.parseInt(foreground.slice(offset, offset + 2), 16) * alpha +
        Number.parseInt(background.slice(offset, offset + 2), 16) * (1 - alpha),
    )
      .toString(16)
      .padStart(2, "0");
  return `#${mix(1)}${mix(3)}${mix(5)}`;
}

const AA_TEXT = 4.5;
const AA_GRAPHIC = 3;

/** Where text sits: the page, a panel, a well inside a panel. */
const GROUNDS = [COLOR.canvas, COLOR.surface, COLOR.sunken] as const;

describe("the contrast function", () => {
  it("gives the two ends of the scale", () => {
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrast("#FFFFFF", "#FFFFFF")).toBe(1);
  });

  it("lays one colour over another", () => {
    expect(over("#FFFFFF", "#000000", 1)).toBe("#ffffff");
    expect(over("#FFFFFF", "#000000", 0)).toBe("#000000");
  });
});

describe("the palette", () => {
  /** The colours a block of the stylesheet declares, by the name `tokens.ts` gives them. */
  const declaredIn = (block: string) =>
    new Map(
      [...block.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-f]{6})\b/gi)].map(
        ([, name, value]) => [name as string, (value as string).toUpperCase()] as const,
      ),
    );
  const kebab = (name: string) => name.replace(/[A-Z0-9]/g, (letter) => `-${letter.toLowerCase()}`);
  const [light = "", dark = ""] = styles.split('[data-theme="dark"]');

  it("is the one the stylesheet declares, in the light theme and in the dark one", () => {
    // `tokens.ts` repeats the values of `index.css` for what cannot take a
    // class: the two must not drift apart.
    for (const [palette, block] of [
      [COLOR, light],
      [COLOR_DARK, dark.slice(0, dark.indexOf("@layer base"))],
    ] as const) {
      const declared = declaredIn(block);
      const named = Object.entries(palette).filter(([name]) => name !== "white");
      for (const [name, value] of named) expect(declared.get(kebab(name)), name).toBe(value);
      expect(declared.size).toBe(named.length);
    }
  });

  it("keeps one brand colour: Cardano's blue", () => {
    expect(COLOR.brand).toBe("#0033AD");
  });
});

describe("text on the light surfaces", () => {
  it("is read in its three strengths, on the page, on a panel and in a well", () => {
    for (const ground of GROUNDS) {
      for (const ink of [COLOR.ink, COLOR.ink2, COLOR.ink3]) {
        expect(contrast(ink, ground), `${ink} on ${ground}`).toBeGreaterThanOrEqual(AA_TEXT);
      }
    }
    expect(contrast(COLOR.ink, COLOR.surface)).toBeGreaterThanOrEqual(7);
  });

  it("is read in the brand's blue: a link, a ghost button, the view that is open", () => {
    for (const ground of [...GROUNDS, COLOR.brandSoft]) {
      expect(contrast(COLOR.brand, ground), ground).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it("is read in each colour of a state, on white and on that state's own tint", () => {
    const states = [
      [COLOR.ok, COLOR.okSoft],
      [COLOR.warn, COLOR.warnSoft],
      [COLOR.bad, COLOR.badSoft],
    ] as const;
    for (const [colour, tint] of states) {
      for (const ground of [...GROUNDS, tint]) {
        expect(contrast(colour, ground), `${colour} on ${ground}`).toBeGreaterThanOrEqual(AA_TEXT);
      }
    }
  });

  it("is read in the second strength on every tint: the body of a notice", () => {
    for (const tint of [COLOR.brandSoft, COLOR.okSoft, COLOR.warnSoft, COLOR.badSoft]) {
      expect(contrast(COLOR.ink2, tint), tint).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });
});

describe("text on the solid colours", () => {
  it("is white on the brand's blue along its whole gradient, and on what takes away", () => {
    for (const ground of [
      COLOR.brand,
      COLOR.brandStrong,
      COLOR.brandDeep,
      COLOR.bad,
      COLOR.badStrong,
    ]) {
      expect(contrast(COLOR.white, ground), ground).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it("stays readable when it is quieter: the labels of the account panel", () => {
    // White at 80%, the faintest text the panel and a toast carry.
    for (const ground of [COLOR.brand, COLOR.brandDeep, COLOR.ink]) {
      expect(contrast(over(COLOR.white, ground, 0.8), ground), ground).toBeGreaterThanOrEqual(
        AA_TEXT,
      );
    }
  });

  it("is read on a toast: white, and the light shade of each colour", () => {
    expect(contrast(COLOR.white, COLOR.toast)).toBeGreaterThanOrEqual(7);
    for (const colour of [COLOR.brandOnDark, COLOR.okOnDark, COLOR.warnOnDark, COLOR.badOnDark]) {
      expect(contrast(colour, COLOR.toast), colour).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it("marks a state on the account panel: the dot of what is live", () => {
    for (const colour of [COLOR.okOnDark, COLOR.warnOnDark, COLOR.badOnDark]) {
      expect(contrast(colour, COLOR.brand), colour).toBeGreaterThanOrEqual(AA_GRAPHIC);
    }
  });
});

describe("what is not text", () => {
  it("shows the edge of a field against the panel and the page", () => {
    expect(contrast(COLOR.lineControl, COLOR.surface)).toBeGreaterThanOrEqual(AA_GRAPHIC);
    expect(contrast(COLOR.lineControl, COLOR.canvas)).toBeGreaterThanOrEqual(AA_GRAPHIC);
  });

  it("shows the focus ring wherever it lands", () => {
    for (const ground of GROUNDS) {
      expect(contrast(COLOR.brand, ground), ground).toBeGreaterThanOrEqual(AA_GRAPHIC);
    }
    expect(contrast(COLOR.white, COLOR.brand)).toBeGreaterThanOrEqual(AA_GRAPHIC);
  });

  it("tells the periods of the strip apart from the panel: charged, lost, open", () => {
    // Charged and open are drawn in the brand's blue; lost, hatched in the
    // colour of a field's edge.
    expect(contrast(COLOR.brand, COLOR.surface)).toBeGreaterThanOrEqual(AA_GRAPHIC);
    expect(contrast(COLOR.lineControl, COLOR.surface)).toBeGreaterThanOrEqual(AA_GRAPHIC);
  });

  it("shows the dot of each state", () => {
    for (const colour of [COLOR.ok, COLOR.warn, COLOR.bad, COLOR.ink3]) {
      expect(contrast(colour, COLOR.surface), colour).toBeGreaterThanOrEqual(AA_GRAPHIC);
    }
  });
});

describe("the dark theme", () => {
  const D = { ...COLOR, ...COLOR_DARK };
  const grounds = [D.canvas, D.surface, D.sunken] as const;

  it("reads text in its three strengths, the brand and every state on its surfaces", () => {
    for (const ground of grounds) {
      for (const colour of [D.ink, D.ink2, D.ink3, D.brandInk, D.ok, D.warn, D.bad]) {
        expect(contrast(colour, ground), `${colour} on ${ground}`).toBeGreaterThanOrEqual(AA_TEXT);
      }
    }
  });

  it("reads each colour, and the body of a notice, on its own tint", () => {
    const tints = [
      [D.brandInk, D.brandSoft],
      [D.ok, D.okSoft],
      [D.warn, D.warnSoft],
      [D.bad, D.badSoft],
    ] as const;
    for (const [colour, tint] of tints) {
      expect(contrast(colour, tint), tint).toBeGreaterThanOrEqual(AA_TEXT);
      expect(contrast(D.ink2, tint), tint).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it("keeps Cardano's blue under white: the account and the main action", () => {
    expect(D.brand).toBe("#0033AD");
    for (const ground of [D.brand, D.brandStrong, D.brandDeep, D.badSolid, D.toast]) {
      expect(contrast(COLOR.white, ground), ground).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it("shows what is not text: the edge of a field, the focus ring, the marks", () => {
    for (const ground of grounds) {
      for (const colour of [D.lineControl, D.brandInk, D.ok, D.warn, D.bad, D.ink3]) {
        expect(contrast(colour, ground), `${colour} on ${ground}`).toBeGreaterThanOrEqual(
          AA_GRAPHIC,
        );
      }
    }
  });
});

describe("the slide to confirm and the success screens (confirm.css)", () => {
  const confirm = readFileSync(new URL("./confirm.css", import.meta.url), "utf-8");
  /** The colours of the gradient a rule of confirm.css paints, by its selector. */
  const stops = (selector: string) => {
    const at = confirm.indexOf(`${selector} {`);
    const rule = confirm.slice(at, confirm.indexOf("}", at));
    return [...rule.matchAll(/#[0-9a-f]{6}\b/gi)].map(([hex]) => hex);
  };

  it("reads the words of a held slider in white, on every colour of its fill", () => {
    const fills = [...stops(".slide-fill"), ...stops('.slide[data-tone="danger"] .slide-fill')];
    expect(fills).toHaveLength(4);
    for (const ground of fills) {
      expect(contrast(COLOR.white, ground), ground).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it("reads the title, the body and the hint of a success screen, on every colour of both tones", () => {
    const grounds = [...stops('.success-burst[data-tone="ok"]'), ...stops('.success-burst[data-tone="brand"]')];
    expect(grounds).toHaveLength(6);
    // The title in white; the body and the hint in white a little see-through.
    const alphas = [".success-body", ".success-hint"].map((selector) => {
      const at = confirm.indexOf(`${selector} {`);
      const rule = confirm.slice(at, confirm.indexOf("}", at));
      return Number(/rgb\(255 255 255 \/ ([0-9.]+)\)/.exec(rule)?.[1]);
    });
    expect(alphas.every((alpha) => alpha > 0 && alpha <= 1)).toBe(true);
    for (const ground of grounds) {
      for (const alpha of [1, ...alphas]) {
        const ink = over(COLOR.white, ground, alpha);
        expect(contrast(ink, ground), `${ink} on ${ground}`).toBeGreaterThanOrEqual(AA_TEXT);
      }
    }
  });
});

describe("the home's activity sheet in the dark theme (sheet.css)", () => {
  it("repeats the light theme's palette, whose contrast is checked above", () => {
    const sheet = readFileSync(new URL("../components/home/sheet.css", import.meta.url), "utf-8");
    const declared = [...sheet.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-f]{6})\b/gi)];
    expect(declared.length).toBeGreaterThan(10);
    const camel = (name: string) => name.replace(/-([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
    for (const [, name = "", value = ""] of declared) {
      expect(value.toUpperCase(), name).toBe(COLOR[camel(name) as keyof typeof COLOR]);
    }
  });
});
