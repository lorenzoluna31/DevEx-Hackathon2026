import { describe, expect, it } from "vitest";

import {
  type AccountParams,
  instantiate,
  instantiateSettings,
  WALLET_TOKEN_NAME,
} from "./account.js";
import { getBundledValidators, hasBundledBlueprint } from "./blueprint.js";
import { MERCHANT_B, OWNER } from "./testing/fixtures.js";

// Deriving an account is pure: no wallet and no network. The blueprint is
// bundled before tests run (the npm "pretest" hook calls
// scripts/bundle-blueprint.mjs), so these run only once the on-chain component
// has been built.

const PARAMS: AccountParams = {
  owner: OWNER,
  settingsSeed: { txHash: "00".repeat(32), outputIndex: 0 },
  applyDelayMs: 60_000,
  walletSeed: { txHash: "00".repeat(32), outputIndex: 1 },
  minPeriodMs: 60_000,
  maxPermissions: 10,
};

const HASH = /^[0-9a-f]{56}$/;

describe.runIf(hasBundledBlueprint())("instantiate", () => {
  it("finds both validators in the bundled blueprint, and nothing else", () => {
    const validators = getBundledValidators();
    expect(validators.pullPermissions.length).toBeGreaterThan(0);
    expect(validators.ownerDeposit.length).toBeGreaterThan(0);
    expect(validators.pullPermissions).not.toBe(validators.ownerDeposit);
  });

  it("derives the four scripts, their hashes and their addresses", () => {
    const account = instantiate(PARAMS, 0);
    for (const hash of [
      account.settings.policyId,
      account.wallet.scriptHash,
      account.pullPermissions.scriptHash,
      account.ownerDeposit.scriptHash,
    ]) {
      expect(hash).toMatch(HASH);
    }
    expect(
      new Set([
        account.settings.policyId,
        account.wallet.scriptHash,
        account.pullPermissions.scriptHash,
        account.ownerDeposit.scriptHash,
      ]).size,
    ).toBe(4);

    // The wallet NFT lives under the wallet's own script hash.
    expect(account.wallet.tokenName).toBe(WALLET_TOKEN_NAME);
    expect(account.wallet.unit).toBe(account.wallet.scriptHash + "4f6e655369676e");
    expect(account.settings.unit).toBe(account.settings.policyId + "73657474696e6773");

    // Test-network addresses: bech32 with the `addr_test` and `stake_test` HRPs.
    expect(account.wallet.address).toMatch(/^addr_test1w/);
    expect(account.settings.address).toMatch(/^addr_test1w/);
    expect(account.pullPermissions.rewardAddress).toMatch(/^stake_test1/);
    expect(account.ownerDeposit.rewardAddress).toMatch(/^stake_test1/);
  });

  it("gives the same account for the same parameters", () => {
    const a = instantiate(PARAMS, 0);
    const b = instantiate({ ...PARAMS }, 0);
    expect(b.wallet.address).toBe(a.wallet.address);
    expect(b.pullPermissions.script.code).toBe(a.pullPermissions.script.code);
    expect(b.ownerDeposit.script.code).toBe(a.ownerDeposit.script.code);
  });

  it("pins both delegates to their wallet: another wallet seed changes all three", () => {
    const a = instantiate(PARAMS, 0);
    const b = instantiate(
      { ...PARAMS, walletSeed: { ...PARAMS.walletSeed, outputIndex: 2 } },
      0,
    );
    expect(b.wallet.scriptHash).not.toBe(a.wallet.scriptHash);
    expect(b.pullPermissions.scriptHash).not.toBe(a.pullPermissions.scriptHash);
    expect(b.ownerDeposit.scriptHash).not.toBe(a.ownerDeposit.scriptHash);
    // The Settings depends on its own seed alone.
    expect(b.settings.policyId).toBe(a.settings.policyId);
  });

  it("binds the wallet to its Settings: another Settings seed changes the wallet", () => {
    const a = instantiate(PARAMS, 0);
    const b = instantiate(
      { ...PARAMS, settingsSeed: { ...PARAMS.settingsSeed, outputIndex: 7 } },
      0,
    );
    expect(b.settings.policyId).not.toBe(a.settings.policyId);
    expect(b.wallet.scriptHash).not.toBe(a.wallet.scriptHash);
    expect(b.pullPermissions.scriptHash).not.toBe(a.pullPermissions.scriptHash);
  });

  it("binds every script to the owner", () => {
    const a = instantiate(PARAMS, 0);
    const b = instantiate({ ...PARAMS, owner: MERCHANT_B }, 0);
    expect(b.settings.policyId).not.toBe(a.settings.policyId);
    expect(b.wallet.scriptHash).not.toBe(a.wallet.scriptHash);
    expect(b.ownerDeposit.scriptHash).not.toBe(a.ownerDeposit.scriptHash);
  });

  it("makes the period floor and the cap part of pull_permissions alone", () => {
    const a = instantiate(PARAMS, 0);
    const b = instantiate({ ...PARAMS, minPeriodMs: 3_600_000, maxPermissions: 5 }, 0);
    expect(b.pullPermissions.scriptHash).not.toBe(a.pullPermissions.scriptHash);
    expect(b.wallet.scriptHash).toBe(a.wallet.scriptHash);
    expect(b.ownerDeposit.scriptHash).toBe(a.ownerDeposit.scriptHash);
  });

  it("makes the apply delay part of the Settings", () => {
    const a = instantiate(PARAMS, 0);
    const b = instantiate({ ...PARAMS, applyDelayMs: 0 }, 0);
    expect(b.settings.policyId).not.toBe(a.settings.policyId);
  });

  it("knows the Settings before the wallet seed is chosen", () => {
    const settings = instantiateSettings(OWNER, PARAMS.settingsSeed, PARAMS.applyDelayMs, 0);
    expect(settings).toEqual(instantiate(PARAMS, 0).settings);
  });

  it("keeps the hashes and changes the addresses on mainnet", () => {
    const testnet = instantiate(PARAMS, 0);
    const mainnet = instantiate(PARAMS, 1);
    expect(mainnet.wallet.scriptHash).toBe(testnet.wallet.scriptHash);
    expect(mainnet.wallet.address).toMatch(/^addr1w/);
    expect(mainnet.pullPermissions.rewardAddress).toMatch(/^stake1/);
  });

  it("refuses parameters the validators cannot work with", () => {
    const invalid = expect.objectContaining({ code: "INVALID_ARGUMENT" });
    expect(() => instantiate({ ...PARAMS, minPeriodMs: 0 }, 0)).toThrowError(invalid);
    expect(() => instantiate({ ...PARAMS, maxPermissions: 1.5 }, 0)).toThrowError(invalid);
    expect(() => instantiate({ ...PARAMS, owner: "abc" }, 0)).toThrowError(invalid);
  });
});
