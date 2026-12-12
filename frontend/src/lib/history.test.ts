import { describe, expect, it } from "vitest";

import {
  MERCHANT_B,
  PERMISSION_B,
  RAW_TXS,
  SAMPLE_TUSDM_TOKEN,
  SAMPLE_WALLET,
  T0,
  THIRD_PARTY_ADDRESS,
} from "@/dev/fixtures";

import { classifyTx, fetchHistory, type RawTxUtxos } from "./history";
import { TADA } from "./onesign";

const classify = (tx: RawTxUtxos) => classifyTx(tx, T0, SAMPLE_WALLET);
const tusdm = (quantity: bigint) => ({ token: SAMPLE_TUSDM_TOKEN, quantity });

describe("classifyTx", () => {
  it("takes a transaction that makes the wallet for its creation", () => {
    expect(classify(RAW_TXS.created)).toMatchObject({
      txHash: RAW_TXS.created.hash,
      time: T0,
      kind: "created",
      deltas: [{ token: TADA, quantity: 1_500_000n }],
    });
  });

  it("takes value that enters the wallet for a deposit", () => {
    expect(classify(RAW_TXS.deposit)).toMatchObject({
      kind: "deposit",
      // The token first, then the ADA that came with it.
      deltas: [tusdm(100_000_000n), { token: TADA, quantity: 3_012_570n }],
    });
  });

  it("takes a longer permission list for a permission that was added", () => {
    expect(classify(RAW_TXS.permissionAdded)).toMatchObject({
      kind: "permissionAdded",
      puller: MERCHANT_B,
      deltas: [],
    });
  });

  it("takes a last period that moved for a charge, and says by whom and for which period", () => {
    expect(classify(RAW_TXS.charge)).toMatchObject({
      kind: "charge",
      puller: MERCHANT_B,
      counterparty: PERMISSION_B.payee,
      period: 0,
      deltas: [tusdm(-20_000_000n)],
    });
  });

  it("takes value that leaves without a charge for a payment by the owner", () => {
    expect(classify(RAW_TXS.payment)).toMatchObject({
      kind: "payment",
      puller: null,
      counterparty: THIRD_PARTY_ADDRESS,
      period: null,
      deltas: [tusdm(-10_000_000n)],
    });
  });

  it("does not take the payer's change for whom a payment went to", () => {
    // The owner's own wallet holds the token too: its change carries it back,
    // next to the output that pays the third party.
    const [walletIn, payer, ...rest] = RAW_TXS.payment.inputs;
    const [walletOut, paid, change] = RAW_TXS.payment.outputs;
    const unit = SAMPLE_TUSDM_TOKEN.unit;
    const holding = (end: typeof payer, quantity: string) => ({
      ...end!,
      amount: [...end!.amount, { unit, quantity }],
    });
    const tx: RawTxUtxos = {
      hash: RAW_TXS.payment.hash,
      inputs: [walletIn!, holding(payer, "850000000"), ...rest],
      outputs: [walletOut!, paid!, holding(change, "850000000")],
    };
    expect(classify(tx)).toMatchObject({ kind: "payment", counterparty: THIRD_PARTY_ADDRESS });
  });

  it("takes a shorter permission list for a revocation", () => {
    expect(classify(RAW_TXS.permissionRevoked)).toMatchObject({
      kind: "permissionRevoked",
      puller: MERCHANT_B,
      deltas: [],
    });
  });

  it("does not guess at a transaction that left the wallet as it was", () => {
    expect(classify(RAW_TXS.untouched)).toMatchObject({ kind: "other", deltas: [] });
  });

  it("counts neither the collateral nor a reference input as spent", () => {
    // Both are listed among the inputs of the charge, and neither is the wallet.
    const listed = RAW_TXS.charge.inputs.filter((input) => input.collateral || input.reference);
    expect(listed).toHaveLength(2);
    expect(classify(RAW_TXS.charge).deltas).toEqual([tusdm(-20_000_000n)]);
  });
});

describe("fetchHistory", () => {
  const byHash = new Map<string, RawTxUtxos>(
    Object.values(RAW_TXS).map((tx) => [tx.hash, tx]),
  );
  // Latest first, as the provider is asked for them.
  const listed = [RAW_TXS.charge, RAW_TXS.permissionAdded, RAW_TXS.deposit, RAW_TXS.created].map(
    (tx, index) => ({ tx_hash: tx.hash, block_time: T0 / 1000 - index * 60 }),
  );

  const readerOf = (answer: (url: string) => unknown) => {
    const asked: string[] = [];
    return {
      asked,
      get: async (url: string) => {
        asked.push(url);
        return answer(url);
      },
    };
  };

  const answer = (url: string) => {
    if (url.startsWith("assets/")) return listed;
    const tx = byHash.get(url.split("/")[1] ?? "");
    if (tx === undefined) throw new Error(`unexpected request: ${url}`);
    return tx;
  };

  it("reads the wallet's latest transactions and what each did", async () => {
    const reader = readerOf(answer);
    const history = await fetchHistory(reader, SAMPLE_WALLET, 25);

    expect(reader.asked[0]).toBe(
      `assets/${SAMPLE_WALLET.unit}/transactions?order=desc&count=25`,
    );
    expect(history.entries.map((entry) => entry.kind)).toEqual([
      "charge",
      "permissionAdded",
      "deposit",
      "created",
    ]);
    expect(history.entries.map((entry) => entry.time)).toEqual([
      T0,
      T0 - 60_000,
      T0 - 120_000,
      T0 - 180_000,
    ]);
    // Fewer than were asked for: these are all there are.
    expect(history.complete).toBe(true);
  });

  it("says that older transactions exist when it read as many as it asked for", async () => {
    const history = await fetchHistory(readerOf(answer), SAMPLE_WALLET, 4);
    expect(history.complete).toBe(false);
  });

  it("asks for a transaction once: what is on chain does not change", async () => {
    const reader = readerOf(answer);
    const cache = new Map<string, RawTxUtxos>();
    await fetchHistory(reader, SAMPLE_WALLET, 25, cache);
    expect(reader.asked).toHaveLength(5);

    await fetchHistory(reader, SAMPLE_WALLET, 25, cache);
    // Only the list is asked for again.
    expect(reader.asked).toHaveLength(6);
  });

  it("takes an address the chain has never seen for an empty history", async () => {
    const reader = readerOf(() => {
      throw JSON.stringify({ data: { status_code: 404 }, headers: {}, status: 404 });
    });
    await expect(fetchHistory(reader, SAMPLE_WALLET, 25)).resolves.toEqual({
      entries: [],
      complete: true,
    });
  });

  it("does not hide a provider that failed", async () => {
    const reader = readerOf(() => {
      throw JSON.stringify({ data: {}, headers: {}, status: 500 });
    });
    await expect(fetchHistory(reader, SAMPLE_WALLET, 25)).rejects.toContain('"status":500');
  });

  it("queries the wallet NFT asset endpoint so junk outputs at the wallet address do not crowd history (OS-21)", async () => {
    const urls: string[] = [];
    const reader = readerOf((url) => {
      urls.push(url);
      return [];
    });
    await fetchHistory(reader, SAMPLE_WALLET, 25);
    expect(urls).toEqual([`assets/${SAMPLE_WALLET.unit}/transactions?order=desc&count=25`]);
  });
});
