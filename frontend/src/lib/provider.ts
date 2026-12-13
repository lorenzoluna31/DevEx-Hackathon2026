import { BlockfrostProvider, type IFetcher, type ISubmitter } from "@meshsdk/core";

import { demeterUrl } from "@off-chain/network.js";

import { NETWORK } from "@/config/network";

// How the app reads the chain and sends transactions to it. The provider is
// chosen in `.env` (`VITE_PROVIDER`, `VITE_PROVIDER_API_KEY`); nothing else in
// the app knows which one it is. Every provider here serves Blockfrost's REST
// API, which is what the off-chain library reads the chain's time through
// (`blocks/latest`) and what the history is read from.

/**
 * The providers `VITE_PROVIDER` can name. `proxy` is the hosted app's: the
 * page's own server forwards `/api/chain/*` to Demeter with a key the bundle
 * does not carry (server/chainProxy.ts, functions/api/chain/[[path]].ts).
 */
export const PROVIDER_KINDS = ["demeter", "blockfrost", "proxy"] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

/** The providers the page reaches itself, with a key of `.env`. */
export type KeyedProviderKind = Exclude<ProviderKind, "proxy">;

export type ProviderSettings = { kind: KeyedProviderKind; apiKey: string } | { kind: "proxy" };

/** Why no provider can be made from the environment. */
export type ProviderProblem =
  | { problem: "unknownProvider"; value: string }
  | { problem: "missingKey"; kind: KeyedProviderKind }
  | { problem: "wrongNetwork"; kind: KeyedProviderKind };

/**
 * What the app reads the chain through, and submits to it through: a MeshJS
 * provider. A signed transaction goes to the provider, not to the wallet, so
 * that a refusal comes back in the node's own words whatever the wallet is.
 */
export type ChainReader = IFetcher & ISubmitter;

type ProviderEnv = Pick<ImportMetaEnv, "VITE_PROVIDER" | "VITE_PROVIDER_API_KEY">;

/**
 * The provider the environment asks for. Without `VITE_PROVIDER` it is
 * Demeter, the provider the off-chain CLI uses. `proxy` takes no key: the
 * server holds it.
 */
export function readProviderSettings(env: ProviderEnv): ProviderSettings | ProviderProblem {
  const value = (env.VITE_PROVIDER ?? "").trim().toLowerCase() || "demeter";
  const kind = PROVIDER_KINDS.find((known) => known === value);
  if (kind === undefined) return { problem: "unknownProvider", value };
  if (kind === "proxy") return { kind };

  const apiKey = (env.VITE_PROVIDER_API_KEY ?? "").trim();
  if (apiKey === "") return { problem: "missingKey", kind };
  // A Blockfrost project id names its network in its first letters.
  if (kind === "blockfrost" && !apiKey.startsWith(NETWORK)) {
    return { problem: "wrongNetwork", kind };
  }
  return { kind, apiKey };
}

/**
 * The provider described by `settings`. Nothing is requested yet.
 *
 * @param origin The page's origin, where `proxy` is served.
 */
export function createProvider(
  settings: ProviderSettings,
  origin: string = globalThis.location?.origin ?? "",
): ChainReader {
  switch (settings.kind) {
    case "demeter":
      // The address the off-chain CLI reads through too. A URL, not a
      // project id, selects MeshJS's custom-endpoint mode.
      return new BlockfrostProvider(demeterUrl(NETWORK, settings.apiKey));
    case "blockfrost":
      return new BlockfrostProvider(settings.apiKey);
    case "proxy":
      // The same custom-endpoint mode, on the page's own origin: the request
      // carries no key, the server adds it.
      return new BlockfrostProvider(`${origin}/api/chain`);
  }
}
