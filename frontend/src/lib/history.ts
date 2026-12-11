import type { AccountInstance } from "@off-chain/account.js";
import {
  type AssetId,
  decodeWalletDatum,
  type Permission,
  permissionsFromJson,
} from "@off-chain/codec.js";

import type { HistoryEntry, TokenAmount } from "@/types";

import { tokenOf } from "./onesign";
import type { ChainReader } from "./provider";

// The history of a wallet, read from the chain: every transaction that
// touched the wallet's address, and what each one did.
//
// Nothing is stored about a transaction beforehand. What it did is worked out
// from the wallet UTxO it spent and the one it made: the value that moved and
// the permission list before and after. The rules of `pull_permissions` make
// that enough: a charge is the only transaction that moves a `last_period`
// forward, and adding or revoking a permission is the only one that changes
// the length of the list (docs/design.md, section 3.3).
//
// The transactions are read through Blockfrost's REST API
// (`addresses/{address}/transactions`, `txs/{hash}/utxos`).

type RawAmount = { unit: string; quantity: string };

/** An input or an output of `txs/{hash}/utxos`, as Blockfrost returns it. */
export type RawTxEnd = {
  address: string;
  amount: RawAmount[];
  inline_datum?: string | null;
  /** Collateral, which a valid transaction neither spends nor makes. */
  collateral?: boolean;
  /** A reference input: read, not spent. */
  reference?: boolean;
};

export type RawTxUtxos = {
  hash: string;
  inputs: RawTxEnd[];
  outputs: RawTxEnd[];
};

/** A transaction of `addresses/{address}/transactions`. */
export type RawAddressTx = {
  tx_hash: string;
  /** Seconds since the epoch. */
  block_time: number;
};

/** What tells a wallet's UTxO apart: its address and its NFT. */
export type WalletIdentity = {
  address: string;
  /** The wallet NFT, as one unit. */
  unit: string;
  networkId: 0 | 1;
  /** The test token of the account's record, when it names one. */
  tusdm: AssetId | null;
};

export function walletIdentity(
  instance: AccountInstance,
  tusdm: AssetId | null = null,
): WalletIdentity {
  return {
    address: instance.wallet.address,
    unit: instance.wallet.unit,
    networkId: instance.networkId,
    tusdm,
  };
}

const holds = (end: RawTxEnd, unit: string) => end.amount.some((asset) => asset.unit === unit);

function valueOf(end: RawTxEnd | undefined): Map<string, bigint> {
  const value = new Map<string, bigint>();
  for (const { unit, quantity } of end?.amount ?? []) {
    value.set(unit, (value.get(unit) ?? 0n) + BigInt(quantity));
  }
  return value;
}

/** The permissions a wallet UTxO holds, or null when its datum is not read. */
function permissionsOf(end: RawTxEnd | undefined, networkId: 0 | 1): Permission[] | null {
  if (end === undefined || typeof end.inline_datum !== "string") return null;
  try {
    const [spender] = decodeWalletDatum(end.inline_datum).spenders;
    return spender === undefined ? null : permissionsFromJson(spender.json, networkId);
  } catch {
    return null;
  }
}

/**
 * What one transaction did to the wallet.
 *
 * @param time The time of its block, POSIX ms.
 */
export function classifyTx(tx: RawTxUtxos, time: number, wallet: WalletIdentity): HistoryEntry {
  const isWallet = (end: RawTxEnd) => end.address === wallet.address && holds(end, wallet.unit);
  const spent = tx.inputs.find((end) => !end.collateral && !end.reference && isWallet(end));
  const made = tx.outputs.find((end) => !end.collateral && isWallet(end));

  const before = valueOf(spent);
  const after = valueOf(made);
  const deltas: TokenAmount[] = [];
  for (const unit of new Set([...before.keys(), ...after.keys()])) {
    if (unit === wallet.unit) continue;
    const quantity = (after.get(unit) ?? 0n) - (before.get(unit) ?? 0n);
    if (quantity !== 0n) deltas.push({ token: tokenOf(unit, wallet.tusdm), quantity });
  }
  // Tokens before ADA: a charge or a deposit is about the token.
  deltas.sort((a, b) => Number(a.token.unit === "lovelace") - Number(b.token.unit === "lovelace"));

  const entry: HistoryEntry = {
    txHash: tx.hash,
    time,
    kind: "other",
    deltas,
    puller: null,
    counterparty: null,
    period: null,
  };
  if (made === undefined) return entry;
  if (spent === undefined) return { ...entry, kind: "created" };

  const listBefore = permissionsOf(spent, wallet.networkId);
  const listAfter = permissionsOf(made, wallet.networkId);
  if (listBefore !== null && listAfter !== null) {
    if (listAfter.length > listBefore.length) {
      const added = listAfter.find(
        (permission) => !listBefore.some((other) => other.puller === permission.puller),
      );
      return { ...entry, kind: "permissionAdded", puller: added?.puller ?? null };
    }
    if (listAfter.length < listBefore.length) {
      const revoked = listBefore.find(
        (permission) => !listAfter.some((other) => other.puller === permission.puller),
      );
      return { ...entry, kind: "permissionRevoked", puller: revoked?.puller ?? null };
    }
    const charged = listAfter.find(
      (permission, index) => permission.lastPeriod !== listBefore[index]?.lastPeriod,
    );
    if (charged !== undefined) {
      return {
        ...entry,
        kind: "charge",
        puller: charged.puller,
        counterparty: charged.payee,
        period: charged.lastPeriod,
      };
    }
  }

  if (deltas.some((delta) => delta.quantity < 0n)) {
    // The owner paid someone: where the token that left the wallet went, when
    // a single other address received it. The payer's own change is not a
    // payment, even when it holds the same token: an address the transaction
    // also spends from is left out.
    const lost = deltas.filter((delta) => delta.quantity < 0n).map((delta) => delta.token.unit);
    const payers = new Set(
      tx.inputs.filter((end) => !end.reference && end.address !== wallet.address).map((end) => end.address),
    );
    const receivers = new Set(
      tx.outputs
        .filter((end) => !end.collateral && end.address !== wallet.address)
        .filter((end) => !payers.has(end.address))
        .filter((end) => lost.some((unit) => unit !== "lovelace" && holds(end, unit)))
        .map((end) => end.address),
    );
    const [only] = receivers;
    return { ...entry, kind: "payment", counterparty: receivers.size === 1 ? (only ?? null) : null };
  }
  if (deltas.some((delta) => delta.quantity > 0n)) return { ...entry, kind: "deposit" };
  return entry;
}

export type History = {
  /** The latest transactions first. */
  entries: HistoryEntry[];
  /**
   * Whether these are all the transactions the wallet ever had. When false,
   * older ones exist beyond the ones that were read.
   */
  complete: boolean;
};

/** Transactions already read: a transaction on chain does not change. */
export type HistoryCache = Map<string, RawTxUtxos>;

/**
 * Read the latest transactions of a wallet and what each did.
 *
 * @param limit How many transactions to read, at most 100.
 * @param cache Transactions read earlier, which are not asked for again.
 */
export async function fetchHistory(
  reader: Pick<ChainReader, "get">,
  wallet: WalletIdentity,
  limit: number,
  cache: HistoryCache = new Map(),
): Promise<History> {
  let listed: RawAddressTx[];
  try {
    listed = await reader.get(
      `addresses/${wallet.address}/transactions?order=desc&count=${limit}`,
    );
  } catch (failure) {
    // An address the chain has never seen has no history.
    if (/"status":\s*404\b|"status_code":\s*404\b/.test(String(failure))) {
      return { entries: [], complete: true };
    }
    throw failure;
  }
  const entries = await Promise.all(
    listed.map(async ({ tx_hash, block_time }) => {
      let tx = cache.get(tx_hash);
      if (tx === undefined) {
        tx = (await reader.get(`txs/${tx_hash}/utxos`)) as RawTxUtxos;
        cache.set(tx_hash, tx);
      }
      return classifyTx(tx, block_time * 1000, wallet);
    }),
  );
  return { entries, complete: listed.length < limit };
}
