import { describe, expect, it } from "vitest";

import { COUNT_MS, countAt, easeOutQuart } from "./countUp";
import { SPLASH_MAX_MS, SPLASH_MIN_MS, splashWait } from "./reveal";

describe("a figure that counts up from zero", () => {
  it("starts at zero and ends exactly at its value", () => {
    expect(countAt(1234.56, 0)).toBe(0);
    expect(countAt(1234.56, 1)).toBe(1234.56);
    expect(countAt(40_000_000, 1)).toBe(40_000_000);
  });

  it("never goes back and never passes its value", () => {
    let last = 0;
    for (let step = 0; step <= 100; step += 1) {
      const value = countAt(60, step / 100);
      expect(value).toBeGreaterThanOrEqual(last);
      expect(value).toBeLessThanOrEqual(60);
      last = value;
    }
  });

  it("is fast at first and slows into place", () => {
    expect(easeOutQuart(0)).toBe(0);
    expect(easeOutQuart(1)).toBe(1);
    expect(easeOutQuart(0.25)).toBeGreaterThan(0.6);
    expect(1 - easeOutQuart(0.9)).toBeLessThan(0.001);
  });

  it("holds before its start and after its end", () => {
    expect(countAt(60, -0.5)).toBe(0);
    expect(countAt(60, 1.5)).toBe(60);
  });

  it("takes about a second", () => {
    expect(COUNT_MS).toBeGreaterThanOrEqual(800);
    expect(COUNT_MS).toBeLessThanOrEqual(1400);
  });
});

describe("the splash", () => {
  it("stays until its mark has come in, from the start of the page", () => {
    expect(splashWait(0, false)).toBe(SPLASH_MIN_MS);
    expect(splashWait(250, false)).toBe(SPLASH_MIN_MS - 250);
  });

  it("goes at once when the app took longer than that to load", () => {
    expect(splashWait(SPLASH_MIN_MS + 1, false)).toBe(0);
    expect(splashWait(5_000, false)).toBe(0);
  });

  it("does not wait for whoever asks for less motion", () => {
    expect(splashWait(0, true)).toBe(0);
  });

  it("is short, and never holds the app long for a slow wallet", () => {
    expect(SPLASH_MIN_MS).toBeLessThanOrEqual(800);
    expect(SPLASH_MAX_MS).toBeGreaterThan(SPLASH_MIN_MS);
    expect(SPLASH_MAX_MS).toBeLessThanOrEqual(2500);
  });
});
