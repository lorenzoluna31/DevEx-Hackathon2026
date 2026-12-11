import {
  type BuiltOutput,
  DEFAULT_PROTOCOL_PARAMETERS,
  DEFAULT_V1_COST_MODEL_LIST,
  DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,
  MeshWallet,
  outputOf,
  toMeshUtxo,
  TxBuilder,
  type Utxo,
  type UTxO,
  utxosAfter,
} from "@meshsdk/core";

import type { Payer, UnsignedTx } from "../tx/common.js";

// A chain that exists only in memory, for tests that build whole flows without
// a network: a builder that reads nothing, and the bookkeeping of who holds
// which UTxO after each transaction. The builder still runs every script of a
// transaction with its local evaluator, so a transaction the scripts reject
// fails to build here exactly as it does against a node.
//
// What it does not do is apply the ledger's own rules: it checks no signature,
// no validity interval against a clock, and no double spend.
//
// Test support only: not exported from the package root.

/**
 * A builder for preprod that needs no provider: fixed protocol parameters and
 * cost models, and the local script evaluator.
 */
export function offlineBuilder(): TxBuilder {
  return new TxBuilder({
    network: "preprod",
    params: DEFAULT_PROTOCOL_PARAMETERS,
    costModels: [
      DEFAULT_V1_COST_MODEL_LIST,
      DEFAULT_V2_COST_MODEL_LIST,
      DEFAULT_V3_COST_MODEL_LIST,
    ],
  });
}

/** A time on a slot start of preprod: 10 December 2026, 12:00 UTC. */
export const T0 = Date.UTC(2026, 11, 10, 12, 0, 0);

/** Someone with a key and UTxOs: a wallet that never touches a network. */
export type Actor = {
  wallet: MeshWallet;
  address: string;
  utxos: Utxo[];
};

let funded = 0;

/**
 * A fresh actor holding one UTxO of `ada` ADA per entry. The UTxOs come from
 * nowhere: this chain has no genesis to spend from.
 */
export async function newActor(ada: number[] = [1_000, 1_000]): Promise<Actor> {
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  const wallet = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words } });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  funded += 1;
  const txHash = funded.toString(16).padStart(64, "f");
  return {
    wallet,
    address,
    utxos: ada.map((amount, outputIndex) => ({
      txHash,
      outputIndex,
      address,
      value: { lovelace: BigInt(amount) * 1_000_000n },
    })),
  };
}

/** The actor as the payer of a build. */
export function payerOf(actor: Actor): Payer {
  return { changeAddress: actor.address, utxos: actor.utxos };
}

/**
 * Apply a transaction to the actors: each loses the UTxOs it spends and gains
 * every output at its address.
 */
export function settle(tx: UnsignedTx, ...actors: Actor[]): void {
  for (const actor of actors) {
    actor.utxos = utxosAfter(
      actor.utxos,
      tx.built,
      (output: BuiltOutput) => output.address === actor.address,
    );
  }
}

/** How much of `unit` the actor holds. */
export function holding(actor: Actor, unit: string): bigint {
  return actor.utxos.reduce((sum, utxo) => sum + (utxo.value[unit] ?? 0n), 0n);
}

/** The output a transaction made with `label`, as a provider would return it. */
export function madeUtxo(tx: UnsignedTx, label: string): UTxO {
  return toMeshUtxo(outputOf(tx.built, label));
}
