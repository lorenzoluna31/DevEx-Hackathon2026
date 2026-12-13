import { describe, expect, it } from "vitest";

import { demeterUrl } from "@off-chain/network.js";

import { NETWORK } from "@/config/network";

// The Content-Security-Policy of the production build (OS-39) is written in
// vite.config.ts. Its connect-src has to let the app reach the provider that
// `lib/provider.ts` builds, and nothing else beyond its own origin.

const viteConfig = Object.values(
  import.meta.glob<string>("/vite.config.ts", { query: "?raw", import: "default", eager: true }),
)[0]!;

/** The host sources of connect-src, as written in vite.config.ts. */
const providerSources = [...viteConfig.matchAll(/"(https:\/\/[^"\s]+)"/g)].map(([, source]) => source!);

/** Whether a CSP host source (`https://host` or `https://*.domain`) allows `url`. */
function allows(source: string, url: string): boolean {
  const { protocol, host } = new URL(url);
  const [scheme, pattern] = source.split("://") as [string, string];
  if (`${scheme}:` !== protocol) return false;
  return pattern.startsWith("*.") ? host.endsWith(pattern.slice(1)) : host === pattern;
}

describe("the CSP of the production build", () => {
  it("lets the app reach Demeter, whose key is the first label of the host", () => {
    const url = demeterUrl(NETWORK, "dmtr_blockfrost1abcdefghij");
    expect(providerSources.some((source) => allows(source, url))).toBe(true);
  });

  it("lets the app reach Blockfrost for a preprod project id", () => {
    // MeshJS's BlockfrostProvider: https://cardano-${network}.blockfrost.io/api/v0
    const url = `https://cardano-${NETWORK}.blockfrost.io/api/v0/blocks/latest`;
    expect(providerSources.some((source) => allows(source, url))).toBe(true);
  });

  it("allows no other network, and no host of another one", () => {
    expect(providerSources).toHaveLength(2);
    for (const source of providerSources) {
      expect(source).toContain(NETWORK);
      expect(allows(source, "https://cardano-mainnet.blockfrost.io/api/v0")).toBe(false);
      expect(allows(source, "https://evil.example/")).toBe(false);
    }
  });

  it("names no provider host when the page reads through its own proxy", () => {
    // VITE_PROVIDER=proxy (the hosted app): connect-src is 'self' alone.
    expect(viteConfig).toMatch(/=== "proxy"\) return \[\];/);
  });

  it("sends the policy as an HTTP header as well, with frame-ancestors 'none'", () => {
    expect(viteConfig).toContain('fileName: "_headers"');
    expect(viteConfig).toContain("frame-ancestors 'none'");
  });

  it("keeps eval out: only WebAssembly may be compiled", () => {
    expect(viteConfig).toContain("'wasm-unsafe-eval'");
    expect(viteConfig).not.toMatch(/'unsafe-eval'/);
    expect(viteConfig).toContain("object-src 'none'");
  });
});
