import type {
  ISubmitter,
  Signer,
  TxBuilder,
  UtxoInput,
} from "@meshsdk/core";

import type { UnsignedTx } from "./tx/common.js";

// Signing and submitting: the layer on top of the builders. A builder returns
// an unsigned transaction and never sees a key. Whoever holds the keys signs
// it here, and the same call serves both sides:
//
//   • in Node, a `MeshWallet` made from a mnemonic (see ./node.ts);
//   • in a browser, the CIP-30 API of the user's wallet, which is asked for a
//     partial signature (`signTx(tx, true)`) and returns its witnesses.
//
// This module has no Node-only dependencies.

/**
 * Something that signs: a Mesh wallet, a CIP-30 wallet API, or a signer of
 * transaction hashes (`keySigner` of MeshJS).
 */
export type TxSigner = Signer;

/**
 * Sign a transaction with every signer, each asked once, in order. Witnesses
 * are added to the ones the transaction already holds, so parties can sign
 * one after another.
 *
 * @returns The transaction in CBOR hex with every witness it needs, or
 *   `undefined` while a required key has not signed (see `missingSigners`).
 */
export async function signTx(
  tx: UnsignedTx,
  signers: TxSigner | readonly TxSigner[],
): Promise<string | undefined> {
  await tx.built.sign({ signers });
  return tx.built.signedTx;
}

/** The key hashes that still have to sign. */
export function missingSigners(tx: UnsignedTx): string[] {
  return tx.built.missing.map((key) => key.keyHash);
}

/**
 * Submit a fully signed transaction. Without a `submitter`, it goes through
 * the one the transaction's builder was made with, else its provider.
 * Submitting again sends the same bytes: it never pays twice.
 *
 * @returns The transaction hash.
 */
export async function submitTx(tx: UnsignedTx, submitter?: ISubmitter): Promise<string> {
  await tx.built.submit(submitter === undefined ? {} : { submitter });
  return tx.txHash;
}

/** Sign with every signer, then submit. */
export async function signAndSubmit(
  tx: UnsignedTx,
  signers: TxSigner | readonly TxSigner[],
  submitter?: ISubmitter,
): Promise<string> {
  await tx.built.sign({ signers, partial: false });
  return submitTx(tx, submitter);
}

/**
 * An unsigned transaction from its CBOR alone: one built elsewhere (a server,
 * another tab) and handed over as bytes, so that it can be signed and
 * submitted here. Nothing is built again: what gets signed is that body.
 *
 * @param knownUtxos The UTxOs the transaction spends. They must be the
 *   caller's own data: the list of who has to sign is only as true as they
 *   are. Left out, they are looked up through the builder's provider.
 */
export async function restoreTx(
  builder: TxBuilder,
  cbor: string,
  knownUtxos?: readonly UtxoInput[],
): Promise<UnsignedTx> {
  const built = await builder.fromCbor(
    cbor,
    knownUtxos === undefined ? {} : { knownUtxos },
  );
  return {
    cbor: built.tx,
    txHash: built.txHash,
    fee: built.fee,
    collateral: built.collateral?.total ?? 0n,
    size: built.tx.length / 2,
    exUnits: built.exUnits,
    requiredSigners: [...built.signers.keyHashes],
    built,
  };
}
