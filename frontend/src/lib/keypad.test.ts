import { describe, expect, it } from "vitest";

import { AMOUNT_MAX, pressKey } from "./keypad";

const typed = (keys: string[], separator: "," | "." = ",") =>
  keys.reduce((value, key) => pressKey(value, key as never, separator), "");

describe("the keypad of Enviar", () => {
  it("writes digits and one separator, in the language's own", () => {
    expect(typed(["1", "2", "sep", "5"])).toBe("12,5");
    expect(typed(["1", "2", "sep", "5"], ".")).toBe("12.5");
    expect(typed(["1", "sep", "sep", "5"])).toBe("1,5");
  });

  it("starts a fraction with a zero and drops a zero in front", () => {
    expect(typed(["sep", "5"])).toBe("0,5");
    expect(typed(["0", "0", "7"])).toBe("7");
  });

  it("writes cents, not more", () => {
    expect(typed(["3", "sep", "9", "9", "9"])).toBe("3,99");
  });

  it("deletes the last character", () => {
    expect(typed(["4", "sep", "2", "back", "back"])).toBe("4");
    expect(typed(["back"])).toBe("");
  });

  it("stops at its longest amount", () => {
    const long = typed(Array.from({ length: AMOUNT_MAX + 4 }, () => "9"));
    expect(long).toHaveLength(AMOUNT_MAX);
  });
});
