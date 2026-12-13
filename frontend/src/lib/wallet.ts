import { type Asset, BrowserWallet, deserializeAddress, type Signer } from "@meshsdk/core";

import { TTEST, TUSDM } from "@/config/network";
import type { ConnectedWallet, InstalledWallet } from "@/types";

// The person's own wallet, through CIP-30 (MeshJS `BrowserWallet`): Lace,
// Eternl, Nami or any other extension that injects itself in the page.
//
// The app reads its address, its balance and its network, and asks it for one
// thing more: a signature for each transaction, `signTx(cbor, true)`. The
// keys never leave the wallet, and the app never asks it to submit: a signed
// transaction goes to the provider (`lib/tx.ts`).

/** The wallet extensions this browser has, by name. */
export function installedWallets(): InstalledWallet[] {
  try {
    return BrowserWallet.getInstalledWallets()
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/** The payment key hash of an address, or null when a script holds it. */
export function paymentKeyHashOf(address: string): string | null {
  try {
    return deserializeAddress(address).pubKeyHash || null;
  } catch {
    return null;
  }
}

/**
 * What the app asks of a wallet, and nothing more: its addresses, balance and
 * network, and a signature for each transaction. An extension answers it
 * (MeshJS `BrowserWallet`), or the test wallet of this browser
 * (`lib/testWallet.ts`). The app asks no wallet for its UTxOs or collateral:
 * the payer's UTxOs are read on the chain, by address (`lib/tx.ts`).
 */
export type WalletApi = {
  getChangeAddress(): Promise<string>;
  getUsedAddresses(): Promise<string[]>;
  getUnusedAddresses(): Promise<string[]>;
  getBalance(): Promise<Asset[]>;
  getNetworkId(): Promise<number>;
  /**
   * What the transaction builder asks for signatures: an extension's CIP-30
   * api, asked `signTx(cbor, true)`, or the test wallet's signer.
   */
  walletInstance: Signer;
};

/** A wallet the person let this page use. */
export type WalletSession = {
  id: string;
  name: string;
  /** An extension, or the test wallet kept in this browser. */
  kind: "extension" | "test";
  api: WalletApi;
};

/**
 * Ask a wallet for access. The extension shows its own prompt, and the person
 * answers there.
 *
 * @throws whatever the wallet answers when the person declines
 */
export async function enableWallet(wallet: InstalledWallet): Promise<WalletSession> {
  return { ...wallet, kind: "extension", api: await BrowserWallet.enable(wallet.id) };
}

/** What the wallet says about itself now: address, balance and network. */
export async function readWallet(session: WalletSession): Promise<ConnectedWallet> {
  const [address, used, unused, balance, networkId] = await Promise.all([
    session.api.getChangeAddress(),
    session.api.getUsedAddresses().catch(() => [] as string[]),
    session.api.getUnusedAddresses().catch(() => [] as string[]),
    session.api.getBalance(),
    session.api.getNetworkId(),
  ]);
  const keyHashes = [
    ...new Set(
      [address, ...used, ...unused]
        .map(paymentKeyHashOf)
        .filter((hash): hash is string => hash !== null),
    ),
  ];
  const held = (unit: string) =>
    balance
      .filter((asset) => asset.unit === unit)
      .reduce((sum, asset) => sum + BigInt(asset.quantity), 0n);
  return {
    id: session.id,
    name: session.name,
    address,
    keyHash: paymentKeyHashOf(address),
    keyHashes,
    lovelace: held("lovelace"),
    tusdm: held(TUSDM.unit),
    ttest: held(TTEST.unit),
    networkId,
  };
}

/**
 * The addresses whose UTxOs pay for the wallet's transactions: its change
 * address first, then the others it has used, a handful at most. A wallet
 * with one address, as Lace has by default, gives that one.
 */
export async function payingAddresses(session: WalletSession, limit = 5): Promise<string[]> {
  const change = await session.api.getChangeAddress();
  let used: string[] = [];
  try {
    used = await session.api.getUsedAddresses();
  } catch {
    // The change address alone will do.
  }
  return [...new Set([change, ...used])].slice(0, limit);
}
