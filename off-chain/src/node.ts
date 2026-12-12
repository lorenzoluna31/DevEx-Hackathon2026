import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { config as loadDotenv, parse as parseDotenv } from "dotenv";
import {
  BlockfrostProvider,
  customNetwork,
  MeshWallet,
  type NetworkInput,
  TxBuilder,
  YaciProvider,
} from "@meshsdk/core";

import type { AccountParams } from "./account.js";
import { demeterUrl, type Network, NETWORK_IDS } from "./network.js";
import type { Payer } from "./tx/common.js";

// Node-only helpers: reading configuration from the environment, wiring up a
// provider, a transaction builder and mnemonic wallets, and keeping the
// account parameters in a file. Importing this in a browser bundle would pull
// in `node:fs` (via dotenv); a frontend imports the package root, builds its
// own `TxBuilder` and signs with the user's CIP-30 wallet.
//
// What a browser needs too lives in modules without Node, and is passed on
// from here so that the CLI and the tests keep one place to import from: the
// address of the provider (./network.ts) and the waits (./wait.ts).
export { demeterUrl, type Network } from "./network.js";
export { waitForTx, waitUntil } from "./wait.js";

// How this project reaches the chain. The choice is driven entirely by the
// shared ../.env, which is the cardano-init interface contract's connection
// seam — this code never names the tool that wrote it:
//
//   • INDEXER_URL set → a local devnet is up (e.g. Yaci DevKit). Use a
//     YaciProvider against its Blockfrost-compatible API; no API key is
//     needed, and the devnet's faucet (YACI_ADMIN_URL) can fund wallets.
//   • INDEXER_URL absent → Demeter's Blockfrost-compatible API, which needs
//     DEMETER_API_KEY.
export type ChainProvider = BlockfrostProvider | YaciProvider;

export type ProviderConfig =
  | { kind: "yaci"; url: string; adminUrl?: string }
  | { kind: "blockfrost"; url: string };

/**
 * Who signs in the development CLI, and the variable of `off-chain/.env` that
 * holds each one's mnemonic. `team` is the key of the tUSDM policy.
 */
export const MNEMONIC_VARIABLES = {
  user: "MNEMONIC_USER",
  merchantB: "MNEMONIC_MERCHANT_B",
  merchantC: "MNEMONIC_MERCHANT_C",
  team: "MNEMONIC_TEAM",
} as const;
export type Role = keyof typeof MNEMONIC_VARIABLES;

export type OneSignEnv = {
  network: Network;
  networkId: 0 | 1;
  provider: ProviderConfig;
  /** The mnemonics that are set, by role. */
  mnemonics: Partial<Record<Role, string[]>>;
};

export type EnvResult =
  | { ok: true; env: OneSignEnv }
  | { ok: false; missing: string[] };

/**
 * Load configuration from the environment. Reads the given dotenv files (the
 * shared `../.env` for CARDANO_NETWORK + the infrastructure connection details,
 * and the gitignored `.env` for secrets) without overriding anything already
 * set in `process.env`.
 *
 * Connecting to a local devnet (INDEXER_URL set) needs nothing else.
 * Connecting to Demeter (INDEXER_URL absent) requires DEMETER_API_KEY.
 * CARDANO_NETWORK is optional (preview | preprod | mainnet; default preview).
 * The mnemonics are optional here: each command asks for the ones it signs
 * with (`mnemonicOf`).
 */
const SECRET_ENV_VARS = new Set<string>([
  "DEMETER_API_KEY",
  ...Object.values(MNEMONIC_VARIABLES),
]);

export function loadEnv(
  envFiles: readonly string[] = ["../.env", ".env.local", ".env"],
  options?: { trackedFiles?: readonly string[] },
): EnvResult {
  const tracked = new Set(
    (options?.trackedFiles ?? ["../.env"]).map((p) => resolve(p)),
  );
  for (const path of envFiles) {
    if (!existsSync(path)) continue;
    if (tracked.has(resolve(path))) {
      const parsed = parseDotenv(readFileSync(path, "utf-8"));
      const leaked = Object.entries(parsed)
        .filter(([key, val]) => SECRET_ENV_VARS.has(key) && val.trim() !== "")
        .map(([key]) => key);
      if (leaked.length > 0) {
        return {
          ok: false,
          missing: [
            `Refusing secrets in tracked ${path} (${leaked.join(", ")}). Move them to off-chain/.env.`,
          ],
        };
      }
      for (const [key, val] of Object.entries(parsed)) {
        if (!SECRET_ENV_VARS.has(key) && process.env[key] === undefined) {
          process.env[key] = val;
        }
      }
      continue;
    }
    loadDotenv({ path, override: false });
  }

  const network = (process.env.CARDANO_NETWORK ?? "preview") as Network;
  const indexerUrl = (process.env.INDEXER_URL ?? "").trim();

  const missing: string[] = [];
  if (!Object.hasOwn(NETWORK_IDS, network)) {
    missing.push("CARDANO_NETWORK (one of preview|preprod|mainnet)");
  } else if (network === "mainnet" && process.env.ONESIGN_ALLOW_MAINNET !== "1") {
    missing.push(
      "CARDANO_NETWORK=mainnet is disabled in the development CLI (set ONESIGN_ALLOW_MAINNET=1 to override)",
    );
  }

  // The connection seam: a local devnet (INDEXER_URL) wins over Demeter.
  let provider: ProviderConfig;
  if (indexerUrl) {
    const adminUrl = (process.env.YACI_ADMIN_URL ?? "").trim();
    provider = { kind: "yaci", url: indexerUrl, adminUrl: adminUrl || undefined };
  } else {
    const apiKey = (process.env.DEMETER_API_KEY ?? "").trim();
    if (!apiKey) missing.push("DEMETER_API_KEY (or start a local devnet: INDEXER_URL)");
    provider = {
      kind: "blockfrost",
      url: demeterUrl(Object.hasOwn(NETWORK_IDS, network) ? network : "preview", apiKey),
    };
  }
  if (missing.length > 0) return { ok: false, missing };

  const mnemonics: Partial<Record<Role, string[]>> = {};
  for (const [role, variable] of Object.entries(MNEMONIC_VARIABLES)) {
    const words = (process.env[variable] ?? "").trim();
    if (words) mnemonics[role as Role] = words.split(/\s+/);
  }
  return {
    ok: true,
    env: { network, networkId: NETWORK_IDS[network], provider, mnemonics },
  };
}

/** The mnemonic of a role, or an error naming the variable to set. */
export function mnemonicOf(env: OneSignEnv, role: Role): string[] {
  const words = env.mnemonics[role];
  if (words === undefined) {
    throw new Error(
      `${MNEMONIC_VARIABLES[role]} is not set. Add it to off-chain/.env (see .env.example).`,
    );
  }
  return words;
}

/** Construct the chain provider described by the resolved environment. */
export function createProvider(config: ProviderConfig): ChainProvider {
  if (config.kind === "yaci") {
    // Two-arg form wires up the faucet/topup admin API when available.
    return config.adminUrl
      ? new YaciProvider(config.url, config.adminUrl)
      : new YaciProvider(config.url);
  }
  // A URL (not a project id) selects Mesh's custom-endpoint mode.
  return new BlockfrostProvider(config.url);
}

/**
 * The network to build for. A public network is known by name. A local
 * devnet is described as a `customNetwork` with its own slot clock (it
 * restarts with a new genesis): its slot length and epoch length from the
 * indexer's `/genesis` when it serves one (else 1 s slots), and its start from
 * the latest block's time and slot.
 */
export async function resolveNetwork(
  env: Pick<OneSignEnv, "network" | "provider">,
  provider: ChainProvider,
): Promise<NetworkInput> {
  if (env.provider.kind !== "yaci") return env.network;

  let slotLengthMs = 1000;
  let epochLength = 432000;
  let magic: number | undefined;
  try {
    const genesis = await provider.get("genesis");
    if (Number(genesis?.slot_length) > 0) slotLengthMs = Number(genesis.slot_length) * 1000;
    if (Number(genesis?.epoch_length) > 0) epochLength = Number(genesis.epoch_length);
    if (Number.isSafeInteger(genesis?.network_magic)) magic = genesis.network_magic;
  } catch {
    // No genesis endpoint (Yaci Store): keep the devnet default of 1 s slots.
  }
  const block = await provider.get("blocks/latest");
  const slot = Number(block?.slot);
  const time = Number(block?.time);
  if (!Number.isFinite(slot) || !Number.isFinite(time)) {
    throw new Error("The devnet returned no latest block to derive its slot timing");
  }
  return customNetwork({
    name: "devnet",
    magic,
    systemStart: time * 1000 - slot * slotLengthMs,
    slotLengthMs,
    epochLength,
  });
}

/**
 * Wire up the provider and the transaction builder for the environment's
 * network. The builder is what every OneSign function takes: it holds the
 * network's slot clock and reads protocol parameters through the provider.
 */
export async function connect(env: OneSignEnv): Promise<{
  provider: ChainProvider;
  builder: TxBuilder;
}> {
  const provider = createProvider(env.provider);
  const network = await resolveNetwork(env, provider);
  return { provider, builder: new TxBuilder({ network, provider }) };
}

/** A mnemonic-backed wallet on the provider, initialized and ready to sign. */
export async function createWallet(
  provider: ChainProvider,
  networkId: 0 | 1,
  words: string[],
): Promise<MeshWallet> {
  const wallet = new MeshWallet({
    networkId,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  return wallet;
}

/**
 * A wallet as the payer of a build: its address and its UTxOs, read through
 * the builder's provider past its cache, so a UTxO spent a moment ago is not
 * offered again.
 */
export async function payerOf(builder: TxBuilder, wallet: MeshWallet): Promise<Payer> {
  return builder.readPayer(await wallet.getChangeAddress());
}

/**
 * On a local Yaci devnet, fund an address from the built-in faucet so a fresh
 * wallet has something to spend. No-op on Demeter (use a pre-funded wallet
 * there). Requires YACI_ADMIN_URL to have been published to ../.env by the
 * devnet's `just dev`.
 *
 * `ada` is the amount in **ADA** (Yaci's topup unit), not lovelace.
 */
export async function topupOnDevnet(
  provider: ChainProvider,
  address: string,
  ada: string,
): Promise<boolean> {
  if (provider instanceof YaciProvider) {
    await provider.addressTopup(address, ada);
    return true;
  }
  return false;
}

/**
 * Where the development CLI keeps the account it created. The file holds
 * public chain data only (two seed UTxOs, a key hash and three numbers). It
 * belongs to one network: a reset devnet needs a fresh `just account-create`.
 */
export const ACCOUNT_FILE = "account.json";

export function loadAccount(path = ACCOUNT_FILE): AccountParams | null {
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf-8")) as AccountParams;
}

export function saveAccount(account: AccountParams, path = ACCOUNT_FILE): void {
  writeFileSync(path, `${JSON.stringify(account, null, 2)}\n`);
}
