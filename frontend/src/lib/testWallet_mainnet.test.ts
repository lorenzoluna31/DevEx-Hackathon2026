import { describe, expect, it, vi } from "vitest";

// The test wallet on a network that is not a test network: it does not exist.
// The app is built for preprod alone (config/network.ts); this file builds it,
// in the test only, for mainnet.

vi.mock("@/config/network", async (original) => ({
  ...(await original<typeof import("@/config/network")>()),
  NETWORK: "mainnet",
  NETWORK_ID: 1,
}));

const { hasTestWallet, openTestWallet, TEST_WALLET_ENABLED, TEST_WALLET_STORAGE_KEY, testWalletWords } =
  await import("./testWallet");

describe("the test wallet on mainnet", () => {
  it("is not offered, and nothing makes or opens one", async () => {
    expect(TEST_WALLET_ENABLED).toBe(false);
    const items = new Map<string, string>();
    const storage = {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    } as unknown as Storage;
    await expect(openTestWallet({} as never, { create: true, storage })).rejects.toThrow(/test network only/);
    // Nothing was generated or kept.
    expect(items.size).toBe(0);

    // Words a test network left in the browser are not read either.
    items.set(TEST_WALLET_STORAGE_KEY, Array.from({ length: 24 }, () => "abandon").join(" "));
    expect(hasTestWallet(storage)).toBe(false);
    expect(testWalletWords(storage)).toBeNull();
    await expect(openTestWallet({} as never, { storage })).rejects.toThrow(/test network only/);
  });
});
