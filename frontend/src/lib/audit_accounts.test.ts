import { describe, expect, it } from "vitest";

import { SAMPLE_INSTANCE, WALLET_ADDRESS } from "@/dev/fixtures";
import type { AccountRecord } from "@/types";

import { createAccountsStore, CREATING_KEY, parsePendingAccount, pendingAccount, STORAGE_KEY } from "./accounts";

// Security audit, area C (frontend). What the app reads back from the
// browser's storage: the checks that hold. Each passes while the check stays.

const memory = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
};

const record: AccountRecord = { address: WALLET_ADDRESS, params: SAMPLE_INSTANCE.params, tusdm: null };

describe("audit: the saved accounts, read back", () => {
  it("drops a selection that names no saved account", () => {
    const stored = {
      accounts: [record],
      selected: { wallet: "addr_test1notsaved", merchant: { toString: "x" } },
    };
    const store = createAccountsStore(memory({ [STORAGE_KEY]: JSON.stringify(stored) }));
    expect(store.get().selected).toEqual({ wallet: null, merchant: null });
    expect(store.get().accounts).toEqual([record]);
  });

  it("drops entries that are not an address with parameters, and keeps the rest", () => {
    const stored = {
      accounts: [null, 7, "addr_test1", [], { address: WALLET_ADDRESS }, { params: {} }, record],
      selected: { wallet: WALLET_ADDRESS },
    };
    const store = createAccountsStore(memory({ [STORAGE_KEY]: JSON.stringify(stored) }));
    expect(store.get().accounts).toEqual([record]);
    expect(store.get().selected).toEqual({ wallet: WALLET_ADDRESS, merchant: null });
  });

  it("does not let a stored `__proto__` reach the objects the app builds", () => {
    const text =
      '{"accounts":[],"selected":{"__proto__":{"wallet":"addr_test1polluted"}},"__proto__":{"accounts":[1]}}';
    const store = createAccountsStore(memory({ [STORAGE_KEY]: text }));
    expect(store.get()).toEqual({ accounts: [], selected: { wallet: null, merchant: null } });
    expect(({} as Record<string, unknown>).wallet).toBeUndefined();
    expect(({} as Record<string, unknown>).accounts).toBeUndefined();
  });

  it("keeps nothing but the two keys it documents, and no secret among them", () => {
    const storage = memory();
    const store = createAccountsStore(storage);
    store.save(record, "wallet");
    pendingAccount.set(
      {
        owner: record.params.owner,
        settingsSeed: record.params.settingsSeed,
        applyDelayMs: 60_000,
        minPeriodMs: 60_000,
        maxPermissions: 3,
        launchTxHash: "c1".repeat(32),
      },
      storage,
    );
    expect([...storage.data.keys()].sort()).toEqual([STORAGE_KEY, CREATING_KEY].sort());
    const everything = [...storage.data.values()].join("\n");
    expect(everything).not.toMatch(/mnemonic|private|xprv|ed25519e?_sk|apiKey|project_id|dmtr_/i);
  });
});

describe("audit: an account left halfway, read back", () => {
  it("is not read without a seed, an owner, a launch hash and three numbers", () => {
    const whole = {
      owner: "a1".repeat(28),
      settingsSeed: { txHash: "51".repeat(32), outputIndex: 1 },
      applyDelayMs: 60_000,
      minPeriodMs: 60_000,
      maxPermissions: 3,
      launchTxHash: "c1".repeat(32),
    };
    expect(parsePendingAccount(JSON.stringify(whole))).toEqual(whole);
    for (const missing of Object.keys(whole)) {
      const partial: Record<string, unknown> = { ...whole };
      delete partial[missing];
      expect(parsePendingAccount(JSON.stringify(partial)), missing).toBeNull();
    }
    for (const wrong of [
      { owner: 7 },
      { applyDelayMs: "60000" },
      { minPeriodMs: null },
      { maxPermissions: [3] },
      { settingsSeed: { txHash: 1, outputIndex: 1 } },
      { settingsSeed: { txHash: "51".repeat(32), outputIndex: "1" } },
    ]) {
      expect(parsePendingAccount(JSON.stringify({ ...whole, ...wrong })), JSON.stringify(wrong)).toBeNull();
    }
    // Only the six documented fields come back, whatever else was stored.
    const extra = parsePendingAccount(JSON.stringify({ ...whole, walletSeed: "x", mnemonic: "y" }));
    expect(Object.keys(extra ?? {}).sort()).toEqual(Object.keys(whole).sort());
  });
});
