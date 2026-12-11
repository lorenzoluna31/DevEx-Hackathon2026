import { BlockfrostProvider, type IFetcher } from "@meshsdk/core";

import { NETWORK } from "@/config/network";

// How the app reads the chain. The provider is chosen in `.env`
// (`VITE_PROVIDER`, `VITE_PROVIDER_API_KEY`); nothing else in the app knows
// which one it is. Every provider here serves Blockfrost's REST API, which is
// what the off-chain library reads the chain's time through
// (`blocks/latest`) and what the history is read from.

/** The providers `VITE_PROVIDER` can name. */
export const PROVIDER_KINDS = ["demeter", "blockfrost"] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

export type ProviderSettings = {
  kind: ProviderKind;
  apiKey: string;
};

/** Why no provider can be made from the environment. */
export type ProviderProblem =
  | { problem: "unknownProvider"; value: string }
  | { problem: "missingKey"; kind: ProviderKind }
  | { problem: "wrongNetwork"; kind: ProviderKind };

/** What the app reads the chain through: a MeshJS fetcher. */
export type ChainReader = IFetcher;

type ProviderEnv = Pick<ImportMetaEnv, "VITE_PROVIDER" | "VITE_PROVIDER_API_KEY">;

/**
 * The provider the environment asks for. Without `VITE_PROVIDER` it is
 * Demeter, the provider the off-chain CLI uses.
 */
export function readProviderSettings(env: ProviderEnv): ProviderSettings | ProviderProblem {
  const value = (env.VITE_PROVIDER ?? "").trim().toLowerCase() || "demeter";
  const kind = PROVIDER_KINDS.find((known) => known === value);
  if (kind === undefined) return { problem: "unknownProvider", value };

  const apiKey = (env.VITE_PROVIDER_API_KEY ?? "").trim();
  if (apiKey === "") return { problem: "missingKey", kind };
  // A Blockfrost project id names its network in its first letters.
  if (kind === "blockfrost" && !apiKey.startsWith(NETWORK)) {
    return { problem: "wrongNetwork", kind };
  }
  return { kind, apiKey };
}

/**
 * Demeter's Blockfrost-compatible API, authenticated by the key in the
 * hostname. The same address the off-chain CLI builds (`demeterUrl` in
 * `off-chain/src/node.ts`, a Node-only module the browser cannot import).
 */
export function demeterUrl(apiKey: string): string {
  return `https://${apiKey}.cardano-${NETWORK}.blockfrost-m1.demeter.run/api/v0`;
}

/** The provider described by `settings`. Nothing is requested yet. */
export function createProvider(settings: ProviderSettings): ChainReader {
  switch (settings.kind) {
    case "demeter":
      // A URL, not a project id, selects MeshJS's custom-endpoint mode.
      return new BlockfrostProvider(demeterUrl(settings.apiKey));
    case "blockfrost":
      return new BlockfrostProvider(settings.apiKey);
  }
}
