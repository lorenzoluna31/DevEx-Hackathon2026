import type { Utxo } from "@meshsdk/core";
import { beforeEach, describe, expect, it } from "vitest";

import type { UnsignedTx } from "@off-chain/tx/common.js";

import {
  OWNER_ADDRESS,
  SETTINGS_ADDRESS,
  THIRD_PARTY_ADDRESS,
  WALLET_ADDRESS,
} from "@/dev/fixtures";

import {
  afterLanded,
  forgetLanded,
  freshState,
  isStale,
  LANDED_FOR_MS,
  noteLanded,
  ProviderBehindError,
  spentHere,
} from "./landed";

const hash = (byte: string) => byte.repeat(32);
const PAYER = OWNER_ADDRESS;
const WALLET = WALLET_ADDRESS;

const utxo = (txHash: string, outputIndex: number, address: string, lovelace: bigint): Utxo => ({
  txHash,
  outputIndex,
  address,
  value: { lovelace },
});

/** A confirmed transaction, as far as this module reads one: what it spent and what it made. */
function landedTx(txHash: string, inputs: Utxo[], outputs: (Utxo & { change?: true })[]): UnsignedTx {
  return { txHash, built: { txHash, inputs, outputs } } as unknown as UnsignedTx;
}

// The payer held one UTxO; a charge of the account spent it and the wallet
// UTxO, and left the wallet's continuation and the payer's change.
const before = utxo(hash("a1"), 0, PAYER, 100_000_000n);
const walletBefore = utxo(hash("b1"), 0, WALLET, 5_000_000n);
const TX = hash("c1");
const walletAfter = utxo(TX, 0, WALLET, 5_000_000n);
const change = { ...utxo(TX, 1, PAYER, 99_000_000n), change: true as const };
const charge = () => landedTx(TX, [walletBefore, before], [walletAfter, change]);

const stateOf = (wallet: Utxo, settings: Utxo) => ({
  walletUtxo: { input: { txHash: wallet.txHash, outputIndex: wallet.outputIndex } },
  settingsUtxo: { input: { txHash: settings.txHash, outputIndex: settings.outputIndex } },
}) as Parameters<typeof isStale>[0];
const settings = utxo(hash("d1"), 0, SETTINGS_ADDRESS, 2_000_000n);

beforeEach(forgetLanded);

describe("what this page has seen land", () => {
  it("knows nothing before a transaction is confirmed", () => {
    expect(spentHere(before)).toBe(false);
    expect(afterLanded([before], [PAYER])).toEqual([before]);
    expect(isStale(stateOf(walletBefore, settings))).toBe(false);
  });

  it("takes what a confirmed transaction spent out of a payer's list, and puts its change in", () => {
    noteLanded(charge());
    // A replica a block behind still lists the output that was spent.
    const stale = afterLanded([before], [PAYER]);
    expect(stale.map((each) => `${each.txHash}#${each.outputIndex}`)).toEqual([`${TX}#1`]);
    expect(stale[0]?.value.lovelace).toBe(99_000_000n);
  });

  it("leaves a list that is already up to date as it is", () => {
    noteLanded(charge());
    const fresh = afterLanded([utxo(TX, 1, PAYER, 99_000_000n)], [PAYER]);
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toMatchObject({ txHash: TX, outputIndex: 1 });
  });

  it("adds only what the transaction left at the payer's own addresses", () => {
    noteLanded(charge());
    // The wallet's continuation is at the wallet's address: not the payer's.
    expect(afterLanded([], [PAYER]).map((each) => each.address)).toEqual([PAYER]);
    expect(afterLanded([], [THIRD_PARTY_ADDRESS])).toEqual([]);
  });

  it("calls an account read from before a confirmed transaction stale", () => {
    noteLanded(charge());
    expect(isStale(stateOf(walletBefore, settings))).toBe(true);
    expect(isStale(stateOf(walletAfter, settings))).toBe(false);
    // The Settings UTxO counts too: a proposal spends it.
    noteLanded(landedTx(hash("e1"), [settings], [utxo(hash("e1"), 0, settings.address, 2_000_000n)]));
    expect(isStale(stateOf(walletAfter, settings))).toBe(true);
  });

  it("forgets a transaction after a few minutes: by then every replica has it", () => {
    const at = Date.UTC(2026, 11, 11, 12, 0, 0);
    noteLanded(charge(), at);
    expect(spentHere(before, at + LANDED_FOR_MS)).toBe(true);
    expect(spentHere(before, at + LANDED_FOR_MS + 1)).toBe(false);
    expect(afterLanded([before], [PAYER], at + LANDED_FOR_MS + 1)).toEqual([before]);
  });
});

describe("freshState", () => {
  it("returns the first read that is not from before a confirmed transaction", async () => {
    noteLanded(charge());
    const answers = [stateOf(walletBefore, settings), stateOf(walletBefore, settings), stateOf(walletAfter, settings)];
    let reads = 0;
    const state = await freshState(async () => answers[reads++]!, { pollMs: 1 });
    expect(reads).toBe(3);
    expect(state.walletUtxo.input.txHash).toBe(TX);
  });

  it("reads once when nothing is stale", async () => {
    let reads = 0;
    await freshState(
      async () => {
        reads += 1;
        return stateOf(walletBefore, settings);
      },
      { pollMs: 1 },
    );
    expect(reads).toBe(1);
  });

  it("gives up on a provider that keeps answering from before", async () => {
    noteLanded(charge());
    let reads = 0;
    await expect(
      freshState(
        async () => {
          reads += 1;
          return stateOf(walletBefore, settings);
        },
        { attempts: 4, pollMs: 1 },
      ),
    ).rejects.toBeInstanceOf(ProviderBehindError);
    expect(reads).toBe(4);
  });
});
