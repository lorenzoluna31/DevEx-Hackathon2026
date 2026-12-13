import { describe, expect, it } from "vitest";

import { readProviderSettings } from "./provider";

// OS-05: Vite writes into the bundle what the code reads of `import.meta.env`.
// A static member access (`import.meta.env.VITE_PROVIDER`) inlines that one
// value; the object itself (`import.meta.env`) inlines every VITE_* variable
// of the build environment. The provider is built from two variables only.

/** The sources of the app and of the off-chain modules it imports, tests left out. */
const sources = Object.entries(
  import.meta.glob<string>(["/src/**/*.{ts,tsx}", "../../../off-chain/src/**/*.ts"], {
    query: "?raw",
    import: "default",
    eager: true,
  }),
).filter(([path]) => !/\.test\.tsx?$/.test(path));

describe("the variables the bundle carries", () => {
  it("reads the provider from VITE_PROVIDER and VITE_PROVIDER_API_KEY, and nothing else", () => {
    const env = {
      VITE_PROVIDER: "blockfrost",
      VITE_PROVIDER_API_KEY: "preprodKey",
      VITE_AUDIT_UNRELATED: "unrelated",
      VITE_PROVIDER_URL: "https://evil.example",
    };
    const settings = readProviderSettings(env);
    expect(settings).toEqual({ kind: "blockfrost", apiKey: "preprodKey" });
    expect(Object.keys(settings).sort()).toEqual(["apiKey", "kind"]);
    expect(JSON.stringify(settings)).not.toContain("unrelated");
  });

  it("finds the sources it scans", () => {
    const paths = sources.map(([path]) => path);
    expect(paths.some((path) => path.endsWith("/src/hooks/useChain.tsx"))).toBe(true);
    expect(paths.some((path) => path.endsWith("/off-chain/src/network.ts"))).toBe(true);
  });

  it("never hands the whole of import.meta.env to anything", () => {
    for (const [path, text] of sources) {
      expect(text, path).not.toMatch(/import\.meta\.env(?!\.[A-Za-z_$])/);
    }
  });

  it("reads no VITE_* variable but the provider's two", () => {
    const read = new Set<string>();
    for (const [, text] of sources) {
      for (const [, name] of text.matchAll(/import\.meta\.env\.(VITE_[A-Za-z0-9_]+)/g)) {
        read.add(name!);
      }
    }
    expect([...read].sort()).toEqual(["VITE_PROVIDER", "VITE_PROVIDER_API_KEY"]);
  });
});
