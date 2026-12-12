import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "@off-chain/blueprint.js";

import { SAMPLE_INSTANCE, WALLET_ADDRESS } from "@/dev/fixtures";
import type { AccountRecord, PendingAccount } from "@/types";

import { instanceOf } from "./onesign";

import {
  accountFileText,
  createAccountsStore,
  CREATING_KEY,
  parsePendingAccount,
  pendingAccount,
  replacesAnother,
  STORAGE_KEY,
} from "./accounts";
import { DEMO_ADDRESS, demoAccount } from "./demo";
import { parseAccountRecord } from "./onesign";

const memory = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
};

const recordAddress = hasBundledBlueprint()
  ? instanceOf(SAMPLE_INSTANCE.params).wallet.address
  : WALLET_ADDRESS;
const record: AccountRecord = {
  address: recordAddress,
  params: SAMPLE_INSTANCE.params,
  tusdm: null,
};
const otherParams = {
  ...SAMPLE_INSTANCE.params,
  walletSeed: { ...SAMPLE_INSTANCE.params.walletSeed, outputIndex: 99 },
};
const other: AccountRecord = {
  address: hasBundledBlueprint() ? instanceOf(otherParams).wallet.address : "addr_test1other",
  params: otherParams,
  tusdm: null,
};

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
    expect(store.get().selected).toEqual({ wallet: recordAddress, merchant: null });
  });

  it("keeps one entry per account, however often it is saved", () => {
    const store = createAccountsStore(memory());
    store.save(record, "wallet");
    store.save({ ...record }, "merchant");
    expect(store.get().accounts).toHaveLength(1);
    expect(store.get().selected).toEqual({ wallet: recordAddress, merchant: recordAddress });
  });

  it("survives a reload", () => {
    const storage = memory();
    createAccountsStore(storage).save(record, "wallet");
    const reloaded = createAccountsStore(storage);
    expect(reloaded.get().accounts).toEqual([record]);
    expect(reloaded.get().selected.wallet).toBe(recordAddress);
  });

  it("forgets an account, and no view goes on showing it", () => {
    const store = createAccountsStore(memory());
    store.save(record, "wallet");
    store.save(other, "merchant");
    store.remove(recordAddress);
    expect(store.get().accounts).toEqual([other]);
    expect(store.get().selected).toEqual({ wallet: null, merchant: other.address });
  });

  it("selects only accounts it knows", () => {
    const store = createAccountsStore(memory());
    store.save(record);
    store.select("merchant", "addr_test1unknown");
    expect(store.get().selected.merchant).toBeNull();
    store.select("merchant", recordAddress);
    expect(store.get().selected.merchant).toBe(recordAddress);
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
    store.remove(recordAddress);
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
    expect(store.get().selected.wallet).toBe(recordAddress);
  });
});

describe("the account a browser starts with", () => {
  it("is shown in both views when nothing was ever kept", () => {
    const storage = memory();
    const store = createAccountsStore(storage, record);
    expect(store.get()).toEqual({
      accounts: [record],
      selected: { wallet: recordAddress, merchant: recordAddress },
    });
    // Nothing is written until something changes.
    expect(storage.data.has(STORAGE_KEY)).toBe(false);
  });

  it("gives way to what the browser kept, an empty list included", () => {
    const storage = memory();
    const first = createAccountsStore(storage, record);
    first.select("wallet", null);
    const reloaded = createAccountsStore(storage, record);
    // The person chose to see no account in the wallet view: that stands.
    expect(reloaded.get().selected).toEqual({ wallet: null, merchant: recordAddress });

    first.remove(recordAddress);
    expect(createAccountsStore(storage, record).get().accounts).toEqual([]);
  });

  it("is kept with the others once another account is saved", () => {
    const storage = memory();
    createAccountsStore(storage, record).save(other, "wallet");
    const reloaded = createAccountsStore(storage, record);
    expect(reloaded.get().accounts).toEqual([record, other]);
    expect(reloaded.get().selected).toEqual({ wallet: other.address, merchant: recordAddress });
  });
});

describe.skipIf(!hasBundledBlueprint())("the demo account", () => {
  it("is the account of deployments/preprod.json, derived again from its parameters", () => {
    const demo = demoAccount();
    expect(demo).not.toBeNull();
    expect(demo?.address).toBe(DEMO_ADDRESS);
    expect(demo?.address.startsWith("addr_test1")).toBe(true);
    expect(demo?.tusdm).not.toBeNull();
  });
});

describe("an account left halfway", () => {
  const pending: PendingAccount = {
    owner: "a1".repeat(28),
    settingsSeed: { txHash: "51".repeat(32), outputIndex: 1 },
    applyDelayMs: 60_000,
    minPeriodMs: 60_000,
    maxPermissions: 3,
    launchTxHash: "c1".repeat(32),
  };

  it("is kept, read back, and forgotten", () => {
    const storage = memory();
    expect(pendingAccount.get(storage)).toBeNull();
    pendingAccount.set(pending, storage);
    expect(pendingAccount.get(storage)).toEqual(pending);
    pendingAccount.set(null, storage);
    expect(storage.data.has(CREATING_KEY)).toBe(false);
  });

  it("is not read from something of another shape", () => {
    expect(parsePendingAccount(null)).toBeNull();
    expect(parsePendingAccount("not json")).toBeNull();
    expect(parsePendingAccount(JSON.stringify({ ...pending, settingsSeed: "x" }))).toBeNull();
    expect(parsePendingAccount(JSON.stringify({ ...pending, launchTxHash: undefined }))).toBeNull();
  });
});


describe("an account's file (audit OS-04)", () => {
  it.skipIf(!hasBundledBlueprint())("opens the same account again", () => {
    const demo = demoAccount();
    expect(demo).not.toBeNull();
    expect(parseAccountRecord(accountFileText(demo!))).toEqual(demo);
  });

  it("tells a replacement with other parameters from saving the same account again", () => {
    const saved = { accounts: [record], selected: { wallet: null, merchant: null } };
    expect(replacesAnother(saved, record)).toBe(false);
    expect(replacesAnother(saved, other)).toBe(false);
    const edited = { ...record, params: { ...record.params, maxPermissions: 4 } };
    expect(replacesAnother(saved, edited)).toBe(true);
  });

  it("does not let a stored record choose which asset is tUSDM (audit OS-03)", () => {
    const forged = { ...record, tusdm: { policyId: "ab".repeat(28), assetName: "745553444d" } };
    const store = createAccountsStore(
      memory({ [STORAGE_KEY]: JSON.stringify({ accounts: [forged], selected: {} }) }),
    );
    expect(store.get().accounts[0]!.tusdm).toBeNull();
  });
});
