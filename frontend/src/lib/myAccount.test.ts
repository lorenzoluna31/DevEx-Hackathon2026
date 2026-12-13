import { describe, expect, it } from "vitest";

import type { AccountParams } from "@off-chain/account.js";

import type { AccountRecord } from "@/types";

import { chooseRecord, demoPeek, LOVELACE_TO_START, listsDemoCustomer, needsTestAda } from "./myAccount";

// Whose account the app shows: the demo's to someone who only looks, a
// wallet's own to someone who connects one, and nothing (a view at zero) to a
// wallet with no account here.

const record = (address: string, owner: string): AccountRecord => ({
  address,
  params: { owner } as AccountParams,
  tusdm: null,
});

const DEMO = record("addr_test1demo", "demo-owner");
const MINE = record("addr_test1mine", "my-key");
const OTHER = record("addr_test1other", "someone-else");
const ACCOUNTS = [DEMO, MINE, OTHER];

describe("chooseRecord", () => {
  it("shows the demo account to someone with no wallet", () => {
    expect(
      chooseRecord({ accounts: ACCOUNTS, selected: DEMO.address, walletKeys: null, demo: DEMO, peekingDemo: false }),
    ).toBe(DEMO);
  });

  it("shows nothing of the demo to a wallet with no account here: its view starts at zero", () => {
    expect(
      chooseRecord({
        accounts: ACCOUNTS,
        selected: DEMO.address,
        walletKeys: ["new-wallet-key"],
        demo: DEMO,
        peekingDemo: false,
      }),
    ).toBeNull();
    // Not even when the only accounts kept here are someone else's.
    expect(
      chooseRecord({
        accounts: [DEMO, OTHER],
        selected: OTHER.address,
        walletKeys: ["new-wallet-key"],
        demo: DEMO,
        peekingDemo: false,
      }),
    ).toBeNull();
  });

  it("shows a wallet its own account, even when the browser had chosen the demo's", () => {
    expect(
      chooseRecord({ accounts: ACCOUNTS, selected: DEMO.address, walletKeys: ["my-key"], demo: DEMO, peekingDemo: false }),
    ).toBe(MINE);
  });

  it("keeps the account the browser chose when the wallet owns it", () => {
    const second = record("addr_test1second", "my-key");
    expect(
      chooseRecord({
        accounts: [...ACCOUNTS, second],
        selected: second.address,
        walletKeys: ["my-key"],
        demo: DEMO,
        peekingDemo: false,
      }),
    ).toBe(second);
  });

  it("shows the sample account to a wallet only while it asks to look at it", () => {
    const input = { accounts: ACCOUNTS, selected: null, walletKeys: ["new-wallet-key"], demo: DEMO };
    expect(chooseRecord({ ...input, peekingDemo: true })).toBe(DEMO);
    expect(chooseRecord({ ...input, peekingDemo: false })).toBeNull();
  });

  it("follows a change of wallet: the new wallet's own account, or zero", () => {
    const input = { accounts: ACCOUNTS, selected: MINE.address, demo: DEMO, peekingDemo: false };
    expect(chooseRecord({ ...input, walletKeys: ["my-key"] })).toBe(MINE);
    expect(chooseRecord({ ...input, walletKeys: ["someone-else"] })).toBe(OTHER);
    expect(chooseRecord({ ...input, walletKeys: ["new-wallet-key"] })).toBeNull();
  });
});

describe("demoPeek", () => {
  it("is kept for one wallet address and tells who listens", () => {
    let calls = 0;
    const stop = demoPeek.subscribe(() => calls++);
    demoPeek.set("addr_test1wallet");
    expect(demoPeek.get()).toBe("addr_test1wallet");
    demoPeek.set("addr_test1wallet");
    demoPeek.set(null);
    expect(demoPeek.get()).toBeNull();
    stop();
    demoPeek.set("addr_test1other");
    expect(calls).toBe(2);
    demoPeek.set(null);
  });
});

describe("listsDemoCustomer", () => {
  it("lists the demo among the customers with no wallet, or for a merchant of the demo's plans only", () => {
    expect(listsDemoCustomer(null, ["merchant"])).toBe(true);
    expect(listsDemoCustomer(["merchant"], ["merchant"])).toBe(true);
    expect(listsDemoCustomer(["new-wallet-key"], ["merchant"])).toBe(false);
  });
});

describe("needsTestAda", () => {
  it("asks for test ADA below what creating an account takes", () => {
    expect(needsTestAda(0n)).toBe(true);
    expect(needsTestAda(LOVELACE_TO_START - 1n)).toBe(true);
    expect(needsTestAda(LOVELACE_TO_START)).toBe(false);
    expect(needsTestAda(10_000_000_000n)).toBe(false);
  });
});
