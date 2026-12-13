import type { UTxO } from "@meshsdk/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CONFIRMATION_TIMEOUT_MS, TxNotConfirmedError } from "@off-chain/wait.js";

import {
  confirmTx,
  CONFIRM_POLL_MS,
  EXPIRY_GRACE_MS,
  openTxSession,
  TxAbortedError,
  TxExpiredError,
} from "./tx";
import { readWallet } from "./wallet";

// The chain as a provider shows it, for a transaction that lands at a given
// moment (or never): what `confirmTx` polls.
const TX = "ab".repeat(32);
const WALLET = "addr_test1wallet";
const PAYER = "addr_test1payer";

function chain(options: {
  /** When the transaction is in a block, ms from the start; never, by default. */
  landsAt?: number;
  /** How long after that each address lists its outputs. */
  indexedAfter?: number;
  /** The time of the latest block, as the fake clock runs. */
  tip?: () => number;
}) {
  const started = Date.now();
  const landsAt = options.landsAt ?? Number.POSITIVE_INFINITY;
  const listedAt = landsAt + (options.indexedAfter ?? 0);
  const output = (address: string): UTxO => ({
    input: { txHash: TX, outputIndex: 0 },
    output: { address, amount: [{ unit: "lovelace", quantity: "1" }] },
  });
  const calls = { tx: 0, address: 0, tip: 0 };
  return {
    calls,
    reader: {
      async fetchUTxOs(hash: string) {
        calls.tx += 1;
        // An indexer answers 404 for a transaction it has not seen.
        if (Date.now() - started < landsAt) throw new Error('{"status":404}');
        return hash === TX ? [output(WALLET)] : [];
      },
      async fetchAddressUTxOs(address: string) {
        calls.address += 1;
        return Date.now() - started >= listedAt ? [output(address)] : [];
      },
      async get(path: string) {
        calls.tip += 1;
        if (path !== "blocks/latest") throw new Error(`unexpected read: ${path}`);
        return { time: Math.floor((options.tip?.() ?? Date.now()) / 1000) };
      },
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2026, 11, 11, 12, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

/** Let the clock run while `promise` settles; return how it settled. */
async function settle<T>(promise: Promise<T>, runFor: number) {
  const outcome = promise.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  await vi.advanceTimersByTimeAsync(runFor);
  return outcome;
}

describe("confirmTx", () => {
  it("waits five minutes for a transaction, as the CLI does", () => {
    expect(CONFIRMATION_TIMEOUT_MS).toBe(300_000);
  });

  it("returns once the transaction is in a block and every address lists it", async () => {
    const { reader, calls } = chain({ landsAt: 40_000, indexedAfter: 6_000 });
    const started = Date.now();
    const outcome = await settle(confirmTx(reader, TX, { seenAt: [WALLET, PAYER] }), 60_000);
    expect(outcome.ok).toBe(true);
    // Not before the address index caught up.
    expect(calls.address).toBeGreaterThan(1);
    expect(Date.now() - started).toBeGreaterThanOrEqual(46_000);
  });

  it("returns at once for a transaction that is already there", async () => {
    const { reader, calls } = chain({ landsAt: 0 });
    const outcome = await settle(confirmTx(reader, TX), 0);
    expect(outcome.ok).toBe(true);
    expect(calls.tx).toBe(1);
  });

  it("gives up after the time allowed, saying that it may still land", async () => {
    const { reader } = chain({});
    const outcome = await settle(confirmTx(reader, TX), CONFIRMATION_TIMEOUT_MS + CONFIRM_POLL_MS);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.error).toBeInstanceOf(TxNotConfirmedError);
    expect((outcome.error as TxNotConfirmedError).timeoutMs).toBe(300_000);
  });

  it("gives up early on a transaction whose validity ended without it", async () => {
    // A charge valid for one more minute, that no block takes.
    const expiresAt = Date.now() + 60_000;
    const { reader } = chain({});
    const started = Date.now();
    const outcome = await settle(confirmTx(reader, TX, { expiresAt }), 120_000);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.error).toBeInstanceOf(TxExpiredError);
    expect((outcome.error as TxExpiredError).txHash).toBe(TX);
    // Well before the five minutes, and not before the chain is past the end.
    expect(Date.now() - started).toBeLessThan(CONFIRMATION_TIMEOUT_MS);
  });

  it("does not call a transaction expired while the chain is not past its validity", async () => {
    // The chain stands still: its latest block stays before the end.
    const expiresAt = Date.now() + 60_000;
    const frozen = Date.now();
    const { reader } = chain({ tip: () => frozen, landsAt: 200_000 });
    const outcome = await settle(confirmTx(reader, TX, { expiresAt }), 210_000);
    expect(outcome.ok).toBe(true);
  });

  it("takes a transaction that landed in the last slot of its validity", async () => {
    const expiresAt = Date.now() + 60_000;
    // In a block at 59 s; the provider shows it 15 s later, past the end.
    const { reader } = chain({ landsAt: 59_000 + 15_000 });
    const outcome = await settle(
      confirmTx(reader, TX, { expiresAt }),
      60_000 + EXPIRY_GRACE_MS + 4 * CONFIRM_POLL_MS,
    );
    expect(outcome.ok).toBe(true);
  });

  it("stops when it is told to", async () => {
    const stop = new AbortController();
    const { reader } = chain({});
    const waiting = settle(confirmTx(reader, TX, { signal: stop.signal }), 10_000);
    stop.abort();
    const outcome = await waiting;
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error).toBeInstanceOf(TxAbortedError);
  });

  it("collects keyHashes across change, used, and unused addresses and blocks excessive fees before signing (OS-12, OS-18)", async () => {
    const changeAddr =
      "addr_test1qpaun8k5q70m6kj8caem2g5l25pxg3epgkdqkgr65elq0anpl638lfwc45ckjlwtmw8a5ak3m3pmmtv0krr5rlqr3xdsy99sld";
    const usedAddr =
      "addr_test1qr7xl00w4u5xl032arvgvkxu0ld70d6kqughzfl6dt5u877lewl52h0jrqvxtgc5mlmv5urulst2r9se8hwq35ufcj8srv9pf5";
    const fakeApi = {
      getChangeAddress: async () => changeAddr,
      getUsedAddresses: async () => [usedAddr],
      getUnusedAddresses: async () => [],
      getBalance: async () => [{ unit: "lovelace", quantity: "5000000" }],
      getNetworkId: async () => 0,
      walletInstance: {},
    };
    const connected = await readWallet({ id: "fake", name: "Fake", kind: "extension", api: fakeApi as never });
    expect(connected.keyHashes).toHaveLength(2);

    const session = await openTxSession({
      chain: { reader: {} as never, builder: {} as never },
      wallet: { id: "fake", name: "Fake", kind: "extension", api: fakeApi as never },
      onProgress: () => {},
      signal: new AbortController().signal,
    });
    expect(session.keyHashes).toEqual(connected.keyHashes);

    await expect(
      session.sign({
        cbor: "",
        txHash: TX,
        fee: 99_000_000n,
        collateral: 0n,
        size: 100,
        exUnits: { mem: 0n, steps: 0n },
        requiredSigners: [],
        built: {} as never,
      }),
    ).rejects.toMatchObject({ code: "EXCESSIVE_FEE" });
  });
});
