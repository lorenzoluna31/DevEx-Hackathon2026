import type { Utxo } from "@meshsdk/core";

import { OneSignError } from "@off-chain/errors.js";
import { type AccountState, chainTime, fetchAccountState } from "@off-chain/state.js";
import type { PullWindowOptions } from "@off-chain/time.js";
import {
  DEFAULT_MAX_COLLATERAL_LOVELACE,
  DEFAULT_MAX_FEE_LOVELACE,
  type Payer,
  type UnsignedTx,
} from "@off-chain/tx/common.js";
import {
  CONFIRMATION_TIMEOUT_MS,
  type WaitAddress,
  waitForTx,
  waitUntil,
} from "@off-chain/wait.js";

import type { AccountRecord } from "@/types";

import { afterLanded, freshState, noteLanded } from "./landed";
import { type Chain, instanceOf } from "./onesign";
import { payingAddresses, paymentKeyHashOf, type WalletSession } from "./wallet";

// Sending a transaction from the browser: the layer between the builders of
// the off-chain library, which return unsigned transactions, and the chain.
//
//   1. the payer is the connected wallet: its addresses, read on the chain;
//   2. the wallet signs, through CIP-30: `signTx(cbor, true)`; or the test
//      wallet of the page does, once the person slid to confirm
//      (lib/testWallet.ts, lib/consent.ts);
//   3. the provider submits, so that a refusal is in the node's own words;
//   4. the transaction is looked for until it is in a block and the provider
//      lists its outputs. Only then is anything on screen read again: no
//      balance is ever shown ahead of the chain.

/** Where a transaction stands on its way to the chain. */
export type TxPhase =
  /** The state is being read and the transaction built. */
  | "preparing"
  /** The chain's clock is waited for: a block has to open the period, or pass a delay. */
  | "waitingChain"
  /** The wallet was asked to sign: the person answers in the extension. */
  | "signing"
  /** The signed transaction is on its way to the node. */
  | "submitting"
  /** It was taken; it is looked for on chain. */
  | "confirming";

export type TxProgress = {
  phase: TxPhase;
  /** The transaction it is about, from the moment it is built. */
  txHash: string | null;
};

/** How often a submitted transaction is looked for, in ms. */
export const CONFIRM_POLL_MS = 3_000;

/**
 * How long after the end of a transaction's validity it is still looked for:
 * a provider's index can run a block or two behind its own tip.
 */
export const EXPIRY_GRACE_MS = 20_000;

/**
 * A transaction whose validity ended before it was in a block: it will never
 * be in one, and nothing it did happened.
 */
export class TxExpiredError extends Error {
  readonly txHash: string;
  readonly expiredAt: number;

  constructor(txHash: string, expiredAt: number) {
    super(`tx ${txHash} was not in a block before its validity ended`);
    this.name = "TxExpiredError";
    this.txHash = txHash;
    this.expiredAt = expiredAt;
  }
}

/** A flow that the person, or the page, stopped. */
export class TxAbortedError extends Error {
  constructor() {
    super("The operation was stopped");
    this.name = "TxAbortedError";
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

export type ConfirmOptions = {
  /** Addresses (optionally filtered by asset unit) that must list the transaction's outputs before it counts. */
  seenAt?: readonly WaitAddress[];
  /** The end of the transaction's validity, POSIX ms, when it has one. */
  expiresAt?: number;
  timeoutMs?: number;
  pollMs?: number;
  /** Stops the wait: the promise rejects with `TxAbortedError`. */
  signal?: AbortSignal;
};

type ConfirmReader = Pick<Chain["reader"], "fetchUTxOs" | "fetchAddressUTxOs" | "get">;

/**
 * Wait until a submitted transaction is in a block and each of `seenAt` lists
 * its outputs, so that the next read of an account or of a payer is not a
 * stale one.
 *
 * A transaction with an end of validity that the chain has passed without
 * including it is given up on at once, instead of after the whole wait.
 *
 * @throws TxNotConfirmedError when it is not seen within `timeoutMs` (five
 *   minutes): it may still land. TxExpiredError when it can no longer land.
 */
export async function confirmTx(
  reader: ConfirmReader,
  txHash: string,
  options: ConfirmOptions = {},
): Promise<void> {
  const { seenAt = [], expiresAt, signal } = options;
  const timeoutMs = options.timeoutMs ?? CONFIRMATION_TIMEOUT_MS;
  const pollMs = options.pollMs ?? CONFIRM_POLL_MS;

  // One signal stops the wait, whoever asks: the caller, or the watcher below.
  const stop = new AbortController();
  const aborted = () => stop.abort(new TxAbortedError());
  if (signal?.aborted) aborted();
  signal?.addEventListener("abort", aborted, { once: true });

  // The watcher: once the chain is past the end of validity, one last look.
  const watch = async () => {
    if (expiresAt === undefined) return;
    while (!stop.signal.aborted) {
      await sleep(pollMs * 2, stop.signal);
      if (stop.signal.aborted) return;
      const tip = await chainTime(reader as Chain["reader"]).catch(() => null);
      if (tip === null || tip < expiresAt + EXPIRY_GRACE_MS) continue;
      const landed = await reader.fetchUTxOs(txHash).then(
        (outputs) => outputs.length > 0,
        () => false,
      );
      if (!landed) stop.abort(new TxExpiredError(txHash, expiresAt));
      return;
    }
  };
  void watch();

  try {
    await waitForTx(reader, txHash, undefined, timeoutMs, pollMs, stop.signal);
    for (const address of seenAt) {
      await waitForTx(reader, txHash, address, timeoutMs, pollMs, stop.signal);
    }
  } finally {
    signal?.removeEventListener("abort", aborted);
    stop.abort();
  }
}

/** The end of validity a built transaction carries, POSIX ms, if it has one. */
export function expiryOf(tx: UnsignedTx): number | undefined {
  return tx.built.validity?.until;
}

/** One transaction of a session, as it is sent. */
export type SendOptions = {
  /**
   * Addresses (optionally filtered by asset unit) to wait for, besides being
   * in a block. Only the ones the transaction pays are waited for.
   */
  seenAt?: readonly WaitAddress[];
};

/**
 * What an operation works with: the chain, the connected wallet as the payer
 * and the signer, and the way to send what it builds.
 */
export type TxSession = {
  chain: Chain;
  /** The payment key hash of the wallet's change address. */
  keyHash: string;
  /** All unique payment key hashes of the connected wallet (change, used, unused). */
  keyHashes: readonly string[];
  /** The wallet's change address, bech32. */
  address: string;
  /**
   * The wallet as the payer of a build: its change address, and the UTxOs of
   * its addresses as the provider lists them now. They are read on the chain
   * and not from the wallet, whose own view can lag a block behind the
   * provider's, and brought up to date with what this page saw confirmed
   * (`lib/landed.ts`): a transaction is never built on an output that a
   * transaction of this page spent.
   */
  payer(): Promise<Payer>;
  /**
   * The state of an account, read now: never from before a transaction this
   * page saw confirmed.
   *
   * @throws ProviderBehindError when the provider keeps answering from before
   */
  state(record: AccountRecord, charge?: PullWindowOptions): Promise<AccountState>;
  /**
   * Sign with the wallet, submit through the provider, and wait until the
   * transaction is in a block and listed. Returns its hash.
   *
   * @throws TxPlanError SIGN_DECLINED when the person declines in the wallet;
   *   REJECTED when the node refuses it; TxExpiredError, TxNotConfirmedError
   */
  send(tx: UnsignedTx, options?: SendOptions): Promise<string>;
  /** The three steps of `send`, for an operation that reads what each one answers. */
  sign(tx: UnsignedTx): Promise<void>;
  submit(tx: UnsignedTx): Promise<void>;
  confirm(tx: UnsignedTx, options?: SendOptions): Promise<void>;
  /** Wait until the chain's latest block is at or past `time` (POSIX ms). */
  untilChain(time: number): Promise<void>;
  /** Say where the operation stands. */
  progress(progress: TxProgress): void;
  /** Aborted when the operation is stopped. */
  signal: AbortSignal;
};

export type TxSessionOptions = {
  chain: Chain;
  wallet: WalletSession;
  onProgress(progress: TxProgress): void;
  /** Called each time a transaction of the session is confirmed. */
  onConfirmed?(txHash: string): void;
  /**
   * Whether the wallet the session was opened for is still the one connected.
   * Once it is not, the session asks for no more signatures: a flow of
   * several transactions stops where it is.
   */
  stillConnected?(): boolean;
  signal: AbortSignal;
};

/** The UTxOs of several reads, each output once. */
function mergeUtxos(lists: readonly (readonly Utxo[])[]): Utxo[] {
  const seen = new Map<string, Utxo>();
  for (const utxo of lists.flat()) seen.set(`${utxo.txHash}#${utxo.outputIndex}`, utxo);
  return [...seen.values()];
}

/** A session for the connected wallet. Nothing is asked of it yet. */
export async function openTxSession(options: TxSessionOptions): Promise<TxSession> {
  const { chain, wallet, onProgress, onConfirmed, stillConnected, signal } = options;
  const addresses = await payingAddresses(wallet);
  const [address] = addresses;
  if (address === undefined) throw new Error("The wallet gave no address");
  const unused = await wallet.api.getUnusedAddresses().catch(() => [] as string[]);
  const keyHashes = [
    ...new Set(
      [...addresses, ...unused]
        .map(paymentKeyHashOf)
        .filter((hash): hash is string => hash !== null),
    ),
  ];
  const keyHash = paymentKeyHashOf(address) ?? keyHashes[0] ?? null;
  if (keyHash === null) throw new Error("The wallet's address has no payment key to sign with");

  const stopIfAborted = () => {
    if (signal.aborted) throw new TxAbortedError();
  };

  const session: TxSession = {
    chain,
    keyHash,
    keyHashes,
    address,
    signal,
    progress: onProgress,

    async payer() {
      const reads = await Promise.all(addresses.map((each) => chain.builder.readPayer(each)));
      const listed = mergeUtxos(reads.map((read) => read.utxos));
      return { changeAddress: address, utxos: afterLanded(listed, addresses) };
    },

    state(record, charge) {
      const instance = instanceOf(record.params);
      return freshState(
        () => fetchAccountState(chain.reader, instance, chain.builder, charge),
        { signal },
      );
    },

    async untilChain(time) {
      onProgress({ phase: "waitingChain", txHash: null });
      try {
        await waitUntil(chain.reader, time, CONFIRMATION_TIMEOUT_MS, CONFIRM_POLL_MS, signal);
      } catch (error) {
        stopIfAborted();
        throw error;
      }
    },

    async sign(tx) {
      stopIfAborted();
      if (stillConnected?.() === false) throw new TxAbortedError();
      if (
        tx.fee > DEFAULT_MAX_FEE_LOVELACE ||
        tx.collateral > DEFAULT_MAX_COLLATERAL_LOVELACE
      ) {
        throw new OneSignError(
          "EXCESSIVE_FEE",
          `Transaction fee (${tx.fee} lovelace) or collateral (${tx.collateral} lovelace) exceeds safety limit`,
          {
            fee: tx.fee,
            maxFee: DEFAULT_MAX_FEE_LOVELACE,
            collateral: tx.collateral,
            maxCollateral: DEFAULT_MAX_COLLATERAL_LOVELACE,
          },
        );
      }
      onProgress({ phase: "signing", txHash: tx.txHash });
      // A CIP-30 api is asked with `signTx(cbor, true)`: a partial signature,
      // of which the witnesses are kept. `partial: false` is about the
      // transaction, not the wallet: a key still missing afterwards is an
      // error here, since nobody else is going to sign.
      await tx.built.sign({ signers: wallet.api.walletInstance, partial: false });
    },

    async submit(tx) {
      stopIfAborted();
      onProgress({ phase: "submitting", txHash: tx.txHash });
      await tx.built.submit();
    },

    async confirm(tx, { seenAt = [] } = {}) {
      onProgress({ phase: "confirming", txHash: tx.txHash });
      const paid = new Set(tx.built.outputs.map((output) => output.address));
      await confirmTx(chain.reader, tx.txHash, {
        seenAt: seenAt.filter((each) =>
          paid.has(typeof each === "string" ? each : each.address),
        ),
        expiresAt: expiryOf(tx),
        signal,
      });
      noteLanded(tx);
      onConfirmed?.(tx.txHash);
    },

    async send(tx, options) {
      await session.sign(tx);
      await session.submit(tx);
      await session.confirm(tx, options);
      return tx.txHash;
    },
  };
  return session;
}
