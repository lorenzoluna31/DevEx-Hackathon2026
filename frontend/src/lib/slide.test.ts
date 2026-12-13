import { describe, expect, it } from "vitest";

import { CONFIRM_AT, release, slideKey, slideShare } from "./slide";

// The slider that stands before every signature of Enviar, Suscribirme and
// Cancelar suscripción.

describe("the slide to confirm", () => {
  it("confirms from the keyboard, with Enter or Space", () => {
    expect(slideKey("Enter", 0)).toEqual({ confirm: true });
    expect(slideKey(" ", 0)).toEqual({ confirm: true });
    expect(slideKey("End", 0)).toEqual({ confirm: true });
  });

  it("does not confirm when the knob is let go early, and does past the mark", () => {
    expect(release(0)).toBe("back");
    expect(release(0.5)).toBe("back");
    expect(release(CONFIRM_AT - 0.01)).toBe("back");
    expect(release(CONFIRM_AT)).toBe("confirm");
    expect(release(1)).toBe("confirm");
  });

  it("moves a step with each arrow, and the last step confirms", () => {
    expect(slideKey("ArrowRight", 0)).toEqual({ share: 0.25 });
    expect(slideKey("ArrowLeft", 0.25)).toEqual({ share: 0 });
    expect(slideKey("ArrowLeft", 0)).toEqual({ share: 0 });
    expect(slideKey("ArrowRight", 0.75)).toEqual({ confirm: true });
    expect(slideKey("Home", 0.75)).toEqual({ share: 0 });
    expect(slideKey("Tab", 0.5)).toBeNull();
  });

  it("keeps the knob on its track", () => {
    expect(slideShare(-40, 200)).toBe(0);
    expect(slideShare(100, 200)).toBe(0.5);
    expect(slideShare(260, 200)).toBe(1);
    expect(slideShare(50, 0)).toBe(0);
    expect(slideShare(Number.NaN, 200)).toBe(0);
  });
});
