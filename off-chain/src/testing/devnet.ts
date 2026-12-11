import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { MeshWallet, output, TxBuilder, YaciProvider } from "@meshsdk/core";

import { hasBundledBlueprint } from "../blueprint.js";
import { resolveNetwork } from "../node.js";

// What the tests that run against a real local devnet (Yaci DevKit) share:
// how they are gated, and throwaway wallets funded by the devnet's faucet.
//
// Such a test runs ONLY when a devnet is available and the on-chain blueprint
// has been built:
//
//   • INDEXER_URL — written to ../.env by `just -f devnet/Justfile dev`, or
//     exported by the devnet component's ephemeral `just test`.
//   • a bundled blueprint — produced by the on-chain `just build`.
//
// Otherwise it skips, so `just test` stays green with no devnet.
//
// Test support only: not exported from the package root.

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

export const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
export const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();

/** Whether the devnet tests can run: a devnet is up and a blueprint is bundled. */
export const canRunOnDevnet = indexerUrl !== "" && hasBundledBlueprint();

/**
 * When CARDANO_INIT_REQUIRE_DEVNET is set (by the end-to-end CI smoke test), a
 * skip is a failure — but only once a devnet is actually live (INDEXER_URL
 * set). This is that failure's reason, or `null` when there is none.
 */
export const missingForDevnet: string | null =
  (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "" &&
  indexerUrl !== "" &&
  !hasBundledBlueprint()
    ? "Devnet is live but no bundled blueprint — build the on-chain component first."
    : null;

/** The devnet's provider, with its faucet. */
export function devnetProvider(): YaciProvider {
  return new YaciProvider(indexerUrl, adminUrl);
}

/** A builder on the devnet's own slot clock. */
export async function devnetBuilder(provider: YaciProvider): Promise<TxBuilder> {
  const network = await resolveNetwork(
    { network: "preview", provider: { kind: "yaci", url: indexerUrl, adminUrl } },
    provider,
  );
  return new TxBuilder({ network, provider });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Poll `fn` until `ok(result)` or we run out of tries. */
export async function poll<T>(
  fn: () => Promise<T>,
  ok: (v: T) => boolean,
  tries = 60,
  ms = 1000,
): Promise<T> {
  let last!: T;
  for (let i = 0; i < tries; i++) {
    last = await fn();
    if (ok(last)) return last;
    await wait(ms);
  }
  throw new Error("timed out waiting for the devnet to reach the expected state");
}

/**
 * A fresh throwaway wallet — no seed phrase needed — holding one UTxO per
 * entry of `fundAda`, from the faucet. Call it for one wallet at a time: the
 * faucet spends one UTxO of its own per top-up.
 *
 * NOTE: Yaci's topup amount is in ADA, not lovelace.
 */
export async function freshWallet(
  provider: YaciProvider,
  fundAda: string[],
): Promise<MeshWallet> {
  // brew() returns the mnemonic words; tolerate string or string[].
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  for (const ada of fundAda) await provider.addressTopup(address, ada);
  if (fundAda.length > 0) {
    await poll(
      () => provider.fetchAddressUTxOs(address),
      (utxos) => utxos.length >= fundAda.length,
    );
  }
  return wallet;
}

/**
 * Several fresh throwaway wallets at once: wallet `i` holds one UTxO per entry
 * of `fundAda[i]`, in ADA. The faucet is asked once, for a wallet that then
 * pays all the others in a single transaction, so a scenario with many actors
 * costs one top-up instead of one per UTxO.
 */
export async function freshWallets(
  provider: YaciProvider,
  builder: TxBuilder,
  fundAda: number[][],
): Promise<MeshWallet[]> {
  const wallets: MeshWallet[] = [];
  for (let i = 0; i < fundAda.length; i++) wallets.push(await freshWallet(provider, []));
  const addresses = await Promise.all(wallets.map((wallet) => wallet.getChangeAddress()));

  const total = fundAda.flat().reduce((sum, ada) => sum + ada, 0);
  if (total === 0) return wallets;
  // A little more than what is handed out, for the fee.
  const bank = await freshWallet(provider, [String(total + 5)]);
  const payment = await builder.build(
    fundAda.flatMap((utxos, i) =>
      utxos.map((ada) =>
        output({ address: addresses[i]!, value: { lovelace: BigInt(ada) * 1_000_000n } }),
      ),
    ),
    { payer: await bank.getChangeAddress() },
  );
  await payment.sign({ signers: [bank], partial: false });
  await payment.submit();
  await Promise.all(
    addresses.map((address, i) =>
      poll(
        () => provider.fetchAddressUTxOs(address),
        (utxos) => utxos.length >= fundAda[i]!.length,
      ),
    ),
  );
  return wallets;
}
