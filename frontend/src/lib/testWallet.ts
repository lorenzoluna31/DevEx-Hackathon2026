import {
  type IFetcher,
  type ISubmitter,
  MeshWallet,
  mnemonicToEntropy,
  type RequiredKeys,
  TxPlanError,
} from "@meshsdk/core";

import { NETWORK } from "@/config/network";

import { consentToSign } from "./consent";
import type { WalletApi } from "./wallet";

// A wallet kept in this browser, for whoever has no wallet extension (Safari,
// a phone, any browser with none installed): on a test network only.
//
// It is a MeshJS `MeshWallet` of 24 words that the page generates and keeps
// in its own `localStorage`, and it answers the app through the same calls as
// an extension (`WalletApi`), so every flow is the extension's flow. The words
// stay in this module and in `localStorage`: they are never sent anywhere,
// never logged and never put in an error (lib/testWallet.test.ts).
//
// It reads the chain and could submit through the app's own provider; the app
// submits through the builder, as it does for an extension. It signs only
// what the person confirmed with "Slide to confirm" (lib/consent.ts).

/** Whether a network is a test network, where a wallet in the page may exist. */
export function isTestNetwork(network: string): boolean {
  return network === "preprod" || network === "preview";
}

/** Whether this build offers the test wallet: on a test network only. */
export const TEST_WALLET_ENABLED: boolean = isTestNetwork(NETWORK);

/** The test wallet's id among the wallets the app can connect. */
export const TEST_WALLET_ID = "onesign-test-wallet";

/** Where this browser keeps the test wallet's words. */
export const TEST_WALLET_STORAGE_KEY = "onesign.testWallet.v1";

/** How many words the wallet has: 256 bits of entropy. */
const WORDS = 24;

/** This origin's `localStorage`, or null where the browser refuses it. */
function localStore(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The words this browser keeps, or null when it keeps none. */
function storedWords(storage: Storage | null): string[] | null {
  let text: string | null = null;
  try {
    text = storage?.getItem(TEST_WALLET_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
  const words = (text ?? "").trim().split(/\s+/).filter(Boolean);
  return words.length === WORDS ? words : null;
}

/** Whether this browser keeps a test wallet. */
export function hasTestWallet(storage: Storage | null = localStore()): boolean {
  return TEST_WALLET_ENABLED && storedWords(storage) !== null;
}

/** The 24 words, to show the person who asked for them; null when there is no test wallet. */
export function testWalletWords(storage: Storage | null = localStore()): string[] | null {
  return TEST_WALLET_ENABLED ? storedWords(storage) : null;
}

/** Forget the test wallet of this browser: without its words, it cannot sign again. */
export function deleteTestWallet(storage: Storage | null = localStore()): void {
  try {
    storage?.removeItem(TEST_WALLET_STORAGE_KEY);
  } catch {
    // Nothing kept, nothing to delete.
  }
}

function bytesOfHex(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  return bytes;
}

/**
 * The root key of a wallet of these words, as Cardano wallets derive it
 * (CIP-3, Icarus): PBKDF2-HMAC-SHA512 of the words' entropy with an empty
 * password, 4096 rounds, 96 bytes, clamped. MeshJS derives it with Node's
 * `pbkdf2Sync`, which a page does not have; Web Crypto does the same work.
 * HMAC pads its key with zeros to the block size, so 128 zero bytes are the
 * empty password, in a form every browser imports.
 */
export async function rootKeyOf(words: readonly string[]): Promise<Uint8Array> {
  const entropy = bytesOfHex(mnemonicToEntropy(words.join(" ")));
  const subtle = globalThis.crypto.subtle;
  const password = await subtle.importKey("raw", new Uint8Array(128), "PBKDF2", false, ["deriveBits"]);
  const bits = await subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-512", salt: entropy, iterations: 4096 },
    password,
    96 * 8,
  );
  const key = new Uint8Array(bits);
  key[0] = key[0]! & 0b1111_1000;
  key[31] = (key[31]! & 0b0001_1111) | 0b0100_0000;
  return key;
}

/**
 * The calls of `WalletApi` over a `MeshWallet`. Its signer gives the builder
 * the witnesses of the keys the transaction asks for, and no other, after
 * `consent`; when that says no, it declines, as a person who presses Cancel
 * in an extension (`SIGN_DECLINED`).
 */
export function testWalletApi(wallet: MeshWallet, consent: () => Promise<boolean> = consentToSign): WalletApi {
  return {
    getChangeAddress: () => wallet.getChangeAddress(),
    getUsedAddresses: () => wallet.getUsedAddresses(),
    getUnusedAddresses: () => wallet.getUnusedAddresses(),
    getBalance: () => wallet.getBalance(),
    getNetworkId: () => wallet.getNetworkId(),
    walletInstance: {
      async signTxWitnesses(tx: string, keyHashes?: RequiredKeys): Promise<string> {
        if (!(await consent())) throw new TxPlanError("SIGN_DECLINED", "Not confirmed with Slide to confirm");
        return wallet.signTxWitnesses(tx, keyHashes);
      },
    },
  };
}

export type OpenTestWalletOptions = {
  /** Make one when this browser keeps none. Without it, a missing wallet is an error. */
  create?: boolean;
  /** Where the words are kept: this origin's `localStorage`. */
  storage?: Storage | null;
  /** What each signature waits for: lib/consent.ts. */
  consent?: () => Promise<boolean>;
};

/**
 * The test wallet of this browser, made the first time. It reads the chain
 * through `provider`, the app's own.
 *
 * @throws on a network that is not a test network, and when there is no
 *   wallet to open and `create` is not set
 */
export async function openTestWallet(
  provider: IFetcher & ISubmitter,
  { create = false, storage = localStore(), consent = consentToSign }: OpenTestWalletOptions = {},
): Promise<WalletApi> {
  if (!TEST_WALLET_ENABLED) throw new Error("The test wallet exists on a test network only");
  let words = storedWords(storage);
  if (words === null) {
    if (!create) throw new Error("This browser keeps no test wallet");
    if (storage === null) throw new Error("This browser does not let the page keep a test wallet");
    words = MeshWallet.brew(false, 256) as string[];
    storage.setItem(TEST_WALLET_STORAGE_KEY, words.join(" "));
  }
  const wallet = new MeshWallet({
    // A test network's id: the wallet's addresses are addr_test1….
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "bip32Bytes", bip32Bytes: await rootKeyOf(words) },
  });
  await wallet.init();
  return testWalletApi(wallet, consent);
}
