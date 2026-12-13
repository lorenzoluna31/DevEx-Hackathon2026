import { MeshWallet } from "@meshsdk/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { beginOperation, consentToSign, endOperation, noteSlide, setConsentPrompt, SLIDE_FRESH_MS } from "./consent";
import {
  deleteTestWallet,
  hasTestWallet,
  isTestNetwork,
  openTestWallet,
  rootKeyOf,
  TEST_WALLET_ENABLED,
  TEST_WALLET_STORAGE_KEY,
  testWalletApi,
  testWalletWords,
} from "./testWallet";
import type { WalletApi } from "./wallet";

// The test wallet of the page (lib/testWallet.ts) and what lets it sign
// (lib/consent.ts). Its 24 words are made here, in Node, as the page makes
// them: nothing is sent anywhere.

/** A `localStorage` of one origin, in memory. */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  };
}

/**
 * A provider that answers like an empty address of preprod and writes down
 * every call it is given, with its arguments.
 */
function recordingProvider() {
  const calls: string[] = [];
  const record =
    (name: string, answer: unknown) =>
    async (...args: unknown[]) => {
      calls.push(`${name} ${JSON.stringify(args)}`);
      return answer;
    };
  const provider = {
    fetchAddressUTxOs: record("fetchAddressUTxOs", []),
    fetchAddressAssets: record("fetchAddressAssets", {}),
    fetchAccountInfo: record("fetchAccountInfo", {}),
    fetchProtocolParameters: record("fetchProtocolParameters", {}),
    fetchUTxOs: record("fetchUTxOs", []),
    fetchTxInfo: record("fetchTxInfo", {}),
    get: record("get", {}),
    submitTx: record("submitTx", "00".repeat(32)),
  };
  return { provider: provider as never, calls };
}

afterEach(() => {
  vi.restoreAllMocks();
  setConsentPrompt(null);
});

/** What the transaction builder does with the test wallet's signer: ask it for witnesses. */
function sign(api: WalletApi, tx: string, keyHashes?: readonly string[]): Promise<string> {
  const signer = api.walletInstance as { signTxWitnesses(tx: string, keyHashes?: readonly string[]): Promise<string> };
  return signer.signTxWitnesses(tx, keyHashes);
}

describe("the test wallet", () => {
  it("exists on preprod and preview only", () => {
    expect(TEST_WALLET_ENABLED).toBe(true);
    expect(isTestNetwork("preprod")).toBe(true);
    expect(isTestNetwork("preview")).toBe(true);
    expect(isTestNetwork("mainnet")).toBe(false);
    expect(isTestNetwork("")).toBe(false);
  });

  it("is made once, kept in this origin's storage, and opens again with the same address", async () => {
    const storage = memoryStorage();
    const { provider } = recordingProvider();
    expect(hasTestWallet(storage)).toBe(false);
    await expect(openTestWallet(provider, { storage })).rejects.toThrow(/keeps no test wallet/);

    const made = await openTestWallet(provider, { create: true, storage });
    const address = await made.getChangeAddress();
    expect(hasTestWallet(storage)).toBe(true);
    expect(testWalletWords(storage)).toHaveLength(24);
    expect(storage.length).toBe(1);

    // A reload: the words are read back, nothing new is made.
    const again = await openTestWallet(provider, { create: true, storage });
    expect(await again.getChangeAddress()).toBe(address);
    expect(await (await openTestWallet(provider, { storage })).getChangeAddress()).toBe(address);

    // Another browser (a private window): another wallet.
    const other = await openTestWallet(provider, { create: true, storage: memoryStorage() });
    expect(await other.getChangeAddress()).not.toBe(address);

    deleteTestWallet(storage);
    expect(hasTestWallet(storage)).toBe(false);
    expect(testWalletWords(storage)).toBeNull();
  });

  it("is a wallet of the test network: network id 0 and addr_test1 addresses", async () => {
    const { provider } = recordingProvider();
    const wallet = await openTestWallet(provider, { create: true, storage: memoryStorage() });
    expect(await wallet.getNetworkId()).toBe(0);
    expect(await wallet.getChangeAddress()).toMatch(/^addr_test1q/);
    for (const address of await wallet.getUsedAddresses()) expect(address).toMatch(/^addr_test1/);
  });

  it("derives its key from the words as MeshJS does, without Node's pbkdf2Sync", async () => {
    const storage = memoryStorage();
    const { provider } = recordingProvider();
    const wallet = await openTestWallet(provider, { create: true, storage });
    const words = testWalletWords(storage)!;
    // MeshJS's own derivation (Node's pbkdf2Sync, which a page does not have).
    const reference = new MeshWallet({ networkId: 0, key: { type: "mnemonic", words } });
    await reference.init();
    expect(await wallet.getChangeAddress()).toBe(await reference.getChangeAddress());
    expect((await rootKeyOf(words)).length).toBe(96);
  });

  it("never puts its words in a request, a log or an error", async () => {
    const storage = memoryStorage();
    const { provider, calls } = recordingProvider();
    const fetched: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      fetched.push(`${String(input)} ${JSON.stringify(init ?? {})}`);
      return new Response("[]", { status: 200 });
    });
    const logged: string[] = [];
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        logged.push(args.map(String).join(" "));
      });
    }

    const wallet = await openTestWallet(provider, { create: true, storage, consent: async () => false });
    await wallet.getBalance();
    await wallet.getUsedAddresses();
    let refusal: unknown = null;
    await sign(wallet, "84a0").catch((error: unknown) => {
      refusal = error;
    });
    await openTestWallet(provider, { storage });
    await openTestWallet(provider, { storage: memoryStorage() }).catch((error: unknown) => {
      logged.push(String(error));
    });

    const words = testWalletWords(storage)!;
    const phrase = words.join(" ");
    const secrets = [
      phrase,
      // Any three words in a row, in any separator a request might use.
      ...words.slice(0, -2).map((_, i) => words.slice(i, i + 3).join(" ")),
      ...words.slice(0, -2).map((_, i) => words.slice(i, i + 3).join("%20")),
      ...words.slice(0, -2).map((_, i) => words.slice(i, i + 3).join(",")),
      ...words.slice(0, -2).map((_, i) => JSON.stringify(words.slice(i, i + 3)).slice(1, -1)),
      Buffer.from(await rootKeyOf(words)).toString("hex"),
    ];
    const seen = [...calls, ...fetched, ...logged, JSON.stringify(refusal), String(refusal)];
    expect(calls.length).toBeGreaterThan(0);
    for (const text of seen) {
      for (const secret of secrets) expect(text.includes(secret), text.slice(0, 80)).toBe(false);
    }
    // The only place the words are: this origin's storage, under the one key.
    expect(storage.getItem(TEST_WALLET_STORAGE_KEY)).toBe(phrase);
  });
});

describe("signing with the test wallet", () => {
  /** A MeshWallet that only counts its signatures. */
  function countingWallet() {
    const signTx = vi.fn(async (_tx: string, _keyHashes?: readonly string[]) => "a0");
    return { wallet: { signTxWitnesses: signTx } as unknown as MeshWallet, signTx };
  }

  it("signs nothing the consent refuses, as a person who declined (SIGN_DECLINED)", async () => {
    const { wallet, signTx } = countingWallet();
    const api = testWalletApi(wallet, async () => false);
    await expect(sign(api, "84a0")).rejects.toEqual(expect.objectContaining({ code: "SIGN_DECLINED" }));
    expect(signTx).not.toHaveBeenCalled();
  });

  it("gives the witnesses of the keys the transaction asks for, once the person confirmed", async () => {
    const { wallet, signTx } = countingWallet();
    const api = testWalletApi(wallet, async () => true);
    await expect(sign(api, "84a0", ["ab".repeat(28)])).resolves.toBe("a0");
    expect(signTx).toHaveBeenCalledWith("84a0", ["ab".repeat(28)]);
  });

  it("asks for a slide: outside an operation it never signs", async () => {
    const { wallet, signTx } = countingWallet();
    const api = testWalletApi(wallet);
    noteSlide();
    await expect(sign(api, "84a0")).rejects.toEqual(expect.objectContaining({ code: "SIGN_DECLINED" }));
    expect(signTx).not.toHaveBeenCalled();
  });

  it("signs an operation that a slide started, every transaction of it, and nothing after it", async () => {
    const { wallet, signTx } = countingWallet();
    const api = testWalletApi(wallet);
    noteSlide();
    const operation = beginOperation("Create your account");
    await sign(api, "84a0");
    await sign(api, "84a1");
    expect(signTx).toHaveBeenCalledTimes(2);
    endOperation(operation);
    await expect(sign(api, "84a2")).rejects.toEqual(expect.objectContaining({ code: "SIGN_DECLINED" }));
    expect(signTx).toHaveBeenCalledTimes(2);
  });

  it("uses a slide for one operation only, and not one slid too long ago", async () => {
    noteSlide(1_000);
    const late = beginOperation("Late", 1_000 + SLIDE_FRESH_MS + 1);
    expect(late.confirmed).toBe(false);
    endOperation(late);

    noteSlide(5_000);
    const first = beginOperation("First", 5_100);
    expect(first.confirmed).toBe(true);
    endOperation(first);
    const second = beginOperation("Second", 5_200);
    expect(second.confirmed).toBe(false);
    endOperation(second);
  });

  it("asks on the sheet when the operation had no slide, and signs only on a yes", async () => {
    const asked: string[] = [];
    let answer = false;
    setConsentPrompt(async (operation) => {
      asked.push(operation.title);
      return answer;
    });
    const { wallet, signTx } = countingWallet();
    const api = testWalletApi(wallet);

    const declined = beginOperation("Get test money", Date.now() + 60_000);
    await expect(sign(api, "84a0")).rejects.toEqual(expect.objectContaining({ code: "SIGN_DECLINED" }));
    expect(signTx).not.toHaveBeenCalled();
    endOperation(declined);

    answer = true;
    const confirmed = beginOperation("Deposit", Date.now() + 120_000);
    await sign(api, "84a0");
    await sign(api, "84a1");
    endOperation(confirmed);
    // Asked once per operation: the second transaction of "Deposit" was signed on the same yes.
    expect(asked).toEqual(["Get test money", "Deposit"]);
    expect(signTx).toHaveBeenCalledTimes(2);
    expect(await consentToSign()).toBe(false);
  });
});
