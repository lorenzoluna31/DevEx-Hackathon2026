import { describe, expect, it } from "vitest";

import { SAMPLE_INSTANCE, WALLET_ADDRESS } from "@/dev/fixtures";
import type { AccountRecord } from "@/types";

import { createAccountsStore, STORAGE_KEY } from "./accounts";

const memory = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
};

const record: AccountRecord = {
  address: WALLET_ADDRESS,
  params: SAMPLE_INSTANCE.params,
  tusdm: null,
};
const other: AccountRecord = { ...record, address: "addr_test1other" };

describe("the accounts store", () => {
  it("starts empty", () => {
    expect(createAccountsStore(memory()).get()).toEqual({
      accounts: [],
      selected: { wallet: null, merchant: null },
    });
  });

  it("keeps an account and shows it in the view it was saved for", () => {
    const store = createAccountsStore(memory());
    store.save(record, "wallet");
    expect(store.get().accounts).toEqual([record]);
    expect(store.get().selected).toEqual({ wallet: WALLET_ADDRESS, merchant: null });
  });

  it("keeps one entry per account, however often it is saved", () => {
    const store = createAccountsStore(memory());
    store.save(record, "wallet");
    store.save({ ...record }, "merchant");
    expect(store.get().accounts).toHaveLength(1);
    expect(store.get().selected).toEqual({ wallet: WALLET_ADDRESS, merchant: WALLET_ADDRESS });
  });

  it("survives a reload", () => {
    const storage = memory();
    createAccountsStore(storage).save(record, "wallet");
    const reloaded = createAccountsStore(storage);
    expect(reloaded.get().accounts).toEqual([record]);
    expect(reloaded.get().selected.wallet).toBe(WALLET_ADDRESS);
  });

  it("forgets an account, and no view goes on showing it", () => {
    const store = createAccountsStore(memory());
    store.save(record, "wallet");
    store.save(other, "merchant");
    store.remove(WALLET_ADDRESS);
    expect(store.get().accounts).toEqual([other]);
    expect(store.get().selected).toEqual({ wallet: null, merchant: other.address });
  });

  it("selects only accounts it knows", () => {
    const store = createAccountsStore(memory());
    store.save(record);
    store.select("merchant", "addr_test1unknown");
    expect(store.get().selected.merchant).toBeNull();
    store.select("merchant", WALLET_ADDRESS);
    expect(store.get().selected.merchant).toBe(WALLET_ADDRESS);
    store.select("merchant", null);
    expect(store.get().selected.merchant).toBeNull();
  });

  it("tells its subscribers of every change, until they leave", () => {
    const store = createAccountsStore(memory());
    let calls = 0;
    const leave = store.subscribe(() => {
      calls += 1;
    });
    store.save(record, "wallet");
    store.select("wallet", null);
    leave();
    store.remove(WALLET_ADDRESS);
    expect(calls).toBe(2);
  });

  it("reads a storage that holds something else as an empty one", () => {
    for (const stored of ["not json", "[]", '{"accounts":"none"}', '{"accounts":[{"address":1}]}']) {
      const store = createAccountsStore(memory({ [STORAGE_KEY]: stored }));
      expect(store.get().accounts, stored).toEqual([]);
    }
  });

  it("works without a storage, for as long as the page lasts", () => {
    const store = createAccountsStore(null);
    store.save(record, "wallet");
    expect(store.get().selected.wallet).toBe(WALLET_ADDRESS);
  });
});
