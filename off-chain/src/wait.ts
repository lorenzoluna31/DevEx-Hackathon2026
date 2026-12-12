import type { IFetcher } from "@meshsdk/core";

import { chainTime } from "./state.js";

// Waiting for the chain: until a submitted transaction is in a block and
// indexed, and until the chain's clock reaches a time. Both poll a provider.
//
// This module has no Node-only dependencies: the development CLI and a
// browser frontend wait with the same functions and the same patience.

/**
 * How long a submitted transaction is waited for, in ms: 5 minutes. A public
 * network has gaps between blocks (2 min 22 s was seen on preprod on
 * 11 December 2026), and an indexer adds its own delay.
 */
export const CONFIRMATION_TIMEOUT_MS = 300_000;

/** What `waitForTx` reads the chain through. */
export type TxWatcher = Pick<IFetcher, "fetchUTxOs" | "fetchAddressUTxOs">;

/** Address (optionally filtered by an asset unit) to wait for in `waitForTx`. */
export type WaitAddress = string | { address: string; asset?: string };

/** A transaction that was not seen on chain in the time allowed. */
export class TxNotConfirmedError extends Error {
  readonly txHash: string;
  readonly timeoutMs: number;

  constructor(txHash: string, timeoutMs: number) {
    super(`tx ${txHash} was not confirmed in time`);
    this.name = "TxNotConfirmedError";
    this.txHash = txHash;
    this.timeoutMs = timeoutMs;
  }
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener("abort", abort, { once: true });
  });
}

function isFatalAuthError(error: unknown): boolean {
  if (typeof error === "object" && error !== null) {
    const rec = error as { status?: unknown; response?: { status?: unknown }; message?: unknown };
    const status = rec.status ?? rec.response?.status;
    if (status === 401 || status === 403) return true;
    if (typeof rec.message === "string" && /\b(401|403)\b/.test(rec.message)) return true;
  }
  return typeof error === "string" && /\b(401|403)\b/.test(error);
}

/**
 * Wait until a submitted tx is on chain (its outputs are queryable). Indexers
 * return 404 for a not-yet-included tx, so transient errors are retried, while
 * 401/403 auth errors fail immediately. With `address` (and optional `asset`
 * filter), also wait until that address lists the tx's outputs: an indexer can
 * serve a tx before its address index catches up, and the next build would see
 * a stale wallet.
 *
 * @param minConfirmations Minimum confirmations requested (default 1; reserved
 *   for callers that wait for deeper finality).
 * @param signal Stops the wait: the promise rejects with the signal's reason.
 * @throws TxNotConfirmedError when the transaction is not seen in `timeoutMs`.
 *   That does not mean that it will not land.
 */
export async function waitForTx(
  provider: TxWatcher,
  txHash: string,
  address?: WaitAddress,
  timeoutMs = CONFIRMATION_TIMEOUT_MS,
  pollMs = 1000,
  signal?: AbortSignal,
  _minConfirmations = 1,
): Promise<void> {
  const targetAddress = typeof address === "string" ? address : address?.address;
  const targetAsset = typeof address === "string" ? undefined : address?.asset;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const utxos = await provider.fetchUTxOs(txHash);
      if (utxos.length > 0) {
        if (targetAddress === undefined) return;
        const atAddress =
          targetAsset !== undefined
            ? await provider.fetchAddressUTxOs(targetAddress, targetAsset)
            : await provider.fetchAddressUTxOs(targetAddress);
        if (atAddress.some((u) => u.input.txHash === txHash)) return;
      }
    } catch (error) {
      if (isFatalAuthError(error)) throw error;
      // not indexed yet
    }
    await pause(pollMs, signal);
  }
  throw new TxNotConfirmedError(txHash, timeoutMs);
}

/**
 * Wait until the chain (its latest block) reaches `time` (POSIX ms), so a
 * validity range starting there is accepted.
 *
 * @param signal Stops the wait: the promise rejects with the signal's reason.
 */
export async function waitUntil(
  provider: IFetcher,
  time: number,
  timeoutMs = 600_000,
  pollMs = 1000,
  signal?: AbortSignal,
): Promise<void> {
  const ms = time - Date.now();
  if (ms > 0) await pause(ms, signal);
  const deadline = Date.now() + timeoutMs;
  while ((await chainTime(provider)) < time) {
    if (Date.now() > deadline) throw new Error("the chain did not advance in time");
    await pause(pollMs, signal);
  }
}
