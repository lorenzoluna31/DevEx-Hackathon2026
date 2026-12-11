import { type Utxo, utxosAfter } from "@meshsdk/core";

import type { AccountState } from "@off-chain/state.js";
import type { UnsignedTx } from "@off-chain/tx/common.js";

// What this page has seen land: the transactions it sent and then found in a
// block, for a few minutes after each.
//
// A provider is not one database. One request can be answered by a replica
// that has the latest block, and the next by one that is a block behind: the
// page then sees its own transaction confirmed and, a second later, is handed
// the UTxOs of before it. Built on those, the next transaction spends an
// output that is gone, and the node refuses it (`BadInputsUTxO`).
//
// So a read is checked against what the page knows for certain. An output a
// confirmed transaction of this page spent is spent, whatever a read says: a
// payer's list is brought up to date with those transactions, and an account
// read from before one of them is read again.

type Landed = { built: UnsignedTx["built"]; at: number };

/** How long a confirmed transaction is remembered: far longer than a replica lags. */
export const LANDED_FOR_MS = 5 * 60_000;

const landed: Landed[] = [];

const refOf = (output: { txHash: string; outputIndex: number }) =>
  `${output.txHash}#${output.outputIndex}`;

function recent(now: number): Landed[] {
  while (landed[0] !== undefined && now - landed[0].at > LANDED_FOR_MS) landed.shift();
  return landed;
}

/** Remember a transaction of this page that was found in a block. */
export function noteLanded(tx: UnsignedTx, now = Date.now()): void {
  recent(now).push({ built: tx.built, at: now });
}

/** Forget everything: for tests, which share the module between cases. */
export function forgetLanded(): void {
  landed.length = 0;
}

/** Whether a transaction this page saw confirmed spent `output`. */
export function spentHere(output: { txHash: string; outputIndex: number }, now = Date.now()): boolean {
  const ref = refOf(output);
  return recent(now).some(({ built }) => built.inputs.some((input) => refOf(input) === ref));
}

/**
 * A payer's UTxOs as a provider listed them, brought up to date with the
 * transactions this page saw confirmed: without what they spent, and with
 * what they left at the payer's `addresses`. A list that is already up to
 * date comes back as it is.
 */
export function afterLanded(
  utxos: readonly Utxo[],
  addresses: readonly string[],
  now = Date.now(),
): Utxo[] {
  const transactions = recent(now).map(({ built }) => built);
  if (transactions.length === 0) return [...utxos];
  return utxosAfter(utxos, transactions, (output) => addresses.includes(output.address));
}

/** Whether an account was read from before a transaction this page saw confirmed. */
export function isStale(
  state: Pick<AccountState, "walletUtxo" | "settingsUtxo">,
  now = Date.now(),
): boolean {
  return spentHere(state.walletUtxo.input, now) || spentHere(state.settingsUtxo.input, now);
}

/** A provider that keeps answering from before a transaction it confirmed. */
export class ProviderBehindError extends Error {
  constructor() {
    super("The provider keeps answering from before a transaction it showed as confirmed");
    this.name = "ProviderBehindError";
  }
}

export type FreshOptions = {
  /** How many times to read, at most. */
  attempts?: number;
  /** The pause between two reads, in ms. */
  pollMs?: number;
  signal?: AbortSignal;
};

/**
 * Read an account until the answer is not from before a transaction this
 * page saw confirmed.
 *
 * @throws ProviderBehindError when every read was stale
 */
export async function freshState<S extends Pick<AccountState, "walletUtxo" | "settingsUtxo">>(
  read: () => Promise<S>,
  { attempts = 20, pollMs = 3_000, signal }: FreshOptions = {},
): Promise<S> {
  for (let attempt = 1; ; attempt++) {
    const state = await read();
    if (!isStale(state)) return state;
    if (attempt >= attempts || signal?.aborted) throw new ProviderBehindError();
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}
