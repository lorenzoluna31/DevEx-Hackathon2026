import { describe, expect, it } from "vitest";

// The sample data must never reach a real view: every amount the app shows
// outside the playground comes from the chain. This reads the sources and
// checks who imports what.

const sources = import.meta.glob<string>("../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

// Files of this directory are listed as "./…"; everything else as "../…".
const outsideDev = Object.entries(sources).filter(
  ([path]) => path.startsWith("../") && !/\.test\.tsx?$/.test(path),
);

describe("the sample data", () => {
  it("is read by this test from the app's sources", () => {
    expect(outsideDev.length).toBeGreaterThan(30);
    expect(outsideDev.map(([path]) => path)).toContain("../components/pages/HomePage.tsx");
  });

  it("is imported by no view, hook or library of the app", () => {
    const importers = outsideDev
      .filter(([, source]) => /dev\/fixtures/.test(source))
      .map(([path]) => path);
    expect(importers).toEqual([]);
  });

  it("reaches the app through the playground alone, and only in a development build", () => {
    const importers = outsideDev
      .filter(([, source]) => /dev\/Playground/.test(source))
      .map(([path]) => path);
    expect(importers).toEqual(["../App.tsx"]);
    // The import is the branch of a condition that a production build
    // replaces with `false`, which leaves the page and its data out.
    expect(sources["../App.tsx"]).toMatch(
      /import\.meta\.env\.DEV\s*\?\s*lazy\(\(\) => import\("@\/dev\/Playground"\)\)\s*:\s*null/,
    );
  });
});
