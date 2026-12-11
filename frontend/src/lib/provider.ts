import { BlockfrostProvider, type IFetcher, type ISubmitter } from "@meshsdk/core";

import { demeterUrl } from "@off-chain/network.js";

import { NETWORK } from "@/config/network";

// How the app reads the chain and sends transactions to it. The provider is
// chosen in `.env` (`VITE_PROVIDER`, `VITE_PROVIDER_API_KEY`); nothing else in
// the app knows which one it is. Every provider here serves Blockfrost's REST
// API, which is what the off-chain library reads the chain's time through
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

/**
 * What the app reads the chain through, and submits to it through: a MeshJS
 * provider. A signed transaction goes to the provider, not to the wallet, so
 * that a refusal comes back in the node's own words whatever the wallet is.
 */
export type ChainReader = IFetcher & ISubmitter;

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

/** The provider described by `settings`. Nothing is requested yet. */
export function createProvider(settings: ProviderSettings): ChainReader {
  switch (settings.kind) {
    case "demeter":
      // The address the off-chain CLI reads through too. A URL, not a
      // project id, selects MeshJS's custom-endpoint mode.
      return new BlockfrostProvider(demeterUrl(NETWORK, settings.apiKey));
    case "blockfrost":
      return new BlockfrostProvider(settings.apiKey);
  }
}
