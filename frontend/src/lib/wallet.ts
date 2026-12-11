import { BrowserWallet, deserializeAddress } from "@meshsdk/core";

import type { ConnectedWallet, InstalledWallet } from "@/types";

// The person's own wallet, through CIP-30 (MeshJS `BrowserWallet`): Lace,
// Eternl, Nami or any other extension that injects itself in the page.
//
// This phase only reads from it: its address, its balance and its network.
// Nothing here asks the wallet to sign or to submit.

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

/** A wallet the person let this page read. */
export type WalletSession = {
  id: string;
  name: string;
  api: BrowserWallet;
};

/**
 * Ask a wallet for access. The extension shows its own prompt, and the person
 * answers there.
 *
 * @throws whatever the wallet answers when the person declines
 */
export async function enableWallet(wallet: InstalledWallet): Promise<WalletSession> {
  return { ...wallet, api: await BrowserWallet.enable(wallet.id) };
}

/** What the wallet says about itself now: address, balance and network. */
export async function readWallet(session: WalletSession): Promise<ConnectedWallet> {
  const [address, lovelace, networkId] = await Promise.all([
    session.api.getChangeAddress(),
    session.api.getLovelace(),
    session.api.getNetworkId(),
  ]);
  return {
    id: session.id,
    name: session.name,
    address,
    keyHash: paymentKeyHashOf(address),
    lovelace: BigInt(lovelace),
    networkId,
  };
}
