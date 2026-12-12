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

export default defineConfig({
  plugins: [
    bundledBlueprint(),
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
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
