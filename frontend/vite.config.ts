import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { normalizePath, type Plugin } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import { defineConfig } from "vitest/config";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const frontendRoot = here(".");
const offChainSrc = here("../off-chain/src");
const blueprintPath = here("../blueprint/plutus.json");
// The record of the account deployed on preprod: the demo account of the app.
const deployments = here("../deployments");

/**
 * Serves the module `off-chain/src/blueprint.ts` imports as
 * "./blueprint.generated.js" straight from `../blueprint/plutus.json`, the
 * on-chain → off-chain contract of this repository. Without a blueprint (the
 * on-chain component was not built) the module holds `null`, and the app says
 * so instead of failing to start.
 */
function bundledBlueprint(): Plugin {
  const virtualId = "\0onesign:bundled-blueprint";
  return {
    name: "onesign:bundled-blueprint",
    enforce: "pre",
    resolveId(source, importer) {
      if (
        importer !== undefined &&
        // Vite hands importers with forward slashes, also on Windows.
        normalizePath(importer).startsWith(normalizePath(offChainSrc)) &&
        /(^|\/)blueprint\.generated(\.js|\.ts)?$/.test(source)
      ) {
        return virtualId;
      }
      return null;
    },
    load(id) {
      if (id !== virtualId) return null;
      const present = existsSync(blueprintPath);
      // Watching a missing file makes Vite try to resolve it as an import and fail.
      if (present) this.addWatchFile(normalizePath(blueprintPath));
      const blueprint = present
        ? JSON.stringify(JSON.parse(readFileSync(blueprintPath, "utf-8")))
        : "null";
      return `export const bundledBlueprint = ${blueprint};\n`;
    },
  };
}

/**
 * The hosts the page itself reads the chain from, by `VITE_PROVIDER`
 * (`src/lib/provider.ts`). With `proxy` there is none: the page reads its own
 * origin's `/api/chain`, and the server holds the key.
 */
function providerSources(provider: string | undefined): string[] {
  if ((provider ?? "").trim().toLowerCase() === "proxy") return [];
  return [
    // Demeter's Blockfrost-compatible API for preprod: the key is the first
    // label of the host (`demeterUrl` in off-chain/src/network.ts).
    "https://*.cardano-preprod.blockfrost-m1.demeter.run",
    // Blockfrost for a preprod project id (MeshJS's BlockfrostProvider).
    "https://cardano-preprod.blockfrost.io",
  ];
}

/**
 * The Content-Security-Policy of the production build. The page talks to its
 * own origin and to the provider of `src/lib/provider.ts`, nothing else.
 * `inlineScripts` and `inlineStyles` are the hash sources of the inline
 * `<script>` and `<style>` elements of the built index.html.
 */
function contentSecurityPolicy(inlineScripts: string[], inlineStyles: string[], providers: string[]): string {
  return [
    "default-src 'self'",
    // 'wasm-unsafe-eval': the Cardano libraries under MeshJS compile
    // WebAssembly (the serialization library). It allows WebAssembly.compile
    // and instantiate only, not eval() or new Function().
    ["script-src 'self' 'wasm-unsafe-eval'", ...inlineScripts].join(" "),
    ["connect-src 'self'", ...providers].join(" "),
    "img-src 'self' data:",
    ["style-src 'self'", ...inlineStyles].join(" "),
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // frame-ancestors is ignored in a <meta> policy: the HTTP header of
    // `_headers` (below) carries it.
  ].join("; ");
}

/**
 * The `_headers` file of the build, which Cloudflare Pages (and Netlify) read:
 * the same policy as an HTTP header, with `frame-ancestors 'none'`, which only
 * a header can carry (no page may frame the app), and the usual hardening.
 */
function headersFile(policy: string): string {
  return [
    "/*",
    `  Content-Security-Policy: ${policy}; frame-ancestors 'none'`,
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin-when-cross-origin",
    "  Permissions-Policy: camera=(), microphone=(), geolocation=()",
    "",
  ].join("\n");
}

/** The CSP hash sources of the bodies of the inline `<tag>` elements of `html`. */
function inlineHashes(html: string, tag: "script" | "style"): string[] {
  const element = new RegExp(`<${tag}(\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "gi");
  const hashes = new Set<string>();
  for (const [, attrs = "", body = ""] of html.matchAll(element)) {
    if (/\ssrc\s*=/i.test(attrs) || body === "") continue;
    hashes.add(`'sha256-${createHash("sha256").update(body, "utf8").digest("base64")}'`);
  }
  return [...hashes];
}

/**
 * Writes the policy into the built index.html, as its first element, and into
 * the `_headers` file of the build. Inline scripts and styles of the page (the
 * theme script of index.html) are allowed by their hash, so editing one
 * updates the policy. The dev server has none: its client and React's refresh
 * preamble are inline.
 */
function contentSecurityPolicyMeta(): Plugin {
  let providers: string[] = [];
  let policy: string | null = null;
  return {
    name: "onesign:content-security-policy",
    apply: "build",
    configResolved(config) {
      // What the build reads of VITE_PROVIDER: the environment, then .env files.
      providers = providerSources(config.env.VITE_PROVIDER as string | undefined);
    },
    transformIndexHtml: {
      order: "post",
      handler: (html) => {
        policy = contentSecurityPolicy(inlineHashes(html, "script"), inlineHashes(html, "style"), providers);
        return [
          {
            tag: "meta",
            attrs: { "http-equiv": "Content-Security-Policy", content: policy },
            injectTo: "head-prepend",
          },
        ];
      },
    },
    generateBundle: {
      order: "post",
      handler() {
        if (policy !== null) this.emitFile({ type: "asset", fileName: "_headers", source: headersFile(policy) });
      },
    },
  };
}

export default defineConfig({
  plugins: [
    bundledBlueprint(),
    contentSecurityPolicyMeta(),
    // MeshJS and the Cardano libraries under it import Node built-ins
    // (crypto, stream, events) and expect the Buffer and process globals.
    // The unit tests run in Node, which has the real ones.
    !process.env.VITEST &&
      nodePolyfills({
        include: ["buffer", "events", "process", "stream", "util"],
        globals: { Buffer: true, global: true, process: true },
      }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      "@off-chain": offChainSrc,
      "@": here("./src"),
      // Node built-ins the browser build either has no use for or shims via Web Crypto.
      ...(process.env.VITEST
        ? {}
        : {
            vm: here("./src/shims/empty.ts"),
            crypto: here("./src/shims/crypto.ts"),
          }),
    },
    // The off-chain sources live outside this package: their imports of the
    // Cardano libraries must resolve to the single copy installed here.
    dedupe: ["@meshsdk/core", "@contracts-library/meshjs", "react", "react-dom"],
  },
  server: {
    fs: { allow: [frontendRoot, offChainSrc, deployments] },
  },
  test: {
    environment: "node",
    // server/: the Pages Function behind VITE_PROVIDER=proxy, which never runs in the page.
    include: ["src/**/*.test.{ts,tsx}", "server/**/*.test.ts"],
  },
});
