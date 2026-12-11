import { describe, expect, it } from "vitest";

import {
  type AccountParams,
  bundledBlueprint,
  checkDeployment,
  compilerOf,
  type Deployment,
  describeDeployment,
  explorerTxUrl,
  getBundledValidators,
  hasBundledBlueprint,
  instantiate,
  tusdm,
} from "./index.js";
import { MERCHANT_B, OWNER, PLAN_B } from "./testing/fixtures.js";

// The record of a deployed account, and the check that it is what the
// blueprint and its parameters give. No network is used.

const PARAMETERS: AccountParams = {
  owner: OWNER,
  settingsSeed: { txHash: "11".repeat(32), outputIndex: 1 },
  applyDelayMs: 60_000,
  walletSeed: { txHash: "22".repeat(32), outputIndex: 0 },
  minPeriodMs: 60_000,
  maxPermissions: 3,
};
const TEAM = "0a".repeat(28);
const TX = "ab".repeat(32);

/** The hash the bundled blueprint states for a validator, by the end of its title. */
const hashInBlueprint = (suffix: string): string =>
  String(bundledBlueprint!.validators.find((v) => v.title.endsWith(`.${suffix}`))!.hash);

const failed = (record: Deployment, validators = getBundledValidators()): string[] =>
  checkDeployment(record, validators)
    .filter((check) => !check.ok)
    .map((check) => check.what);

describe.runIf(hasBundledBlueprint())("the record of a deployed account", () => {
  const record = (): Deployment =>
    describeDeployment({
      network: "preprod",
      parameters: PARAMETERS,
      teamKeyHash: TEAM,
      permissions: [PLAN_B],
      transactions: [
        { step: "launch-settings", txHash: TX },
        { step: "mint-wallet", txHash: "cd".repeat(32) },
      ],
    });

  it("holds every hash and address that follows from the parameters", () => {
    const instance = instantiate(PARAMETERS, 0);
    expect(record()).toEqual({
      network: "preprod",
      // The hashes `aiken build` writes in the blueprint, parameters unapplied.
      blueprint: {
        compiler: compilerOf(bundledBlueprint),
        pullPermissions: hashInBlueprint("pull_permissions.withdraw"),
        ownerDeposit: hashInBlueprint("owner_deposit.withdraw"),
      },
      parameters: PARAMETERS,
      scripts: {
        pullPermissions: {
          scriptHash: instance.pullPermissions.scriptHash,
          rewardAddress: instance.pullPermissions.rewardAddress,
        },
        ownerDeposit: {
          scriptHash: instance.ownerDeposit.scriptHash,
          rewardAddress: instance.ownerDeposit.rewardAddress,
        },
      },
      wallet: {
        address: instance.wallet.address,
        policyId: instance.wallet.scriptHash,
        tokenName: instance.wallet.tokenName,
      },
      settings: {
        address: instance.settings.address,
        policyId: instance.settings.policyId,
        tokenName: instance.settings.tokenName,
      },
      tusdm: { teamKeyHash: TEAM, policyId: tusdm(TEAM).policyId, assetName: "745553444d" },
      permissions: [
        {
          puller: MERCHANT_B,
          payee: PLAN_B.payee,
          asset: PLAN_B.asset,
          amount: "20000000",
          periodMs: 300_000,
          start: PLAN_B.start,
          end: null,
        },
      ],
      transactions: [
        {
          step: "launch-settings",
          txHash: TX,
          explorer: `https://preprod.cexplorer.io/tx/${TX}`,
        },
        {
          step: "mint-wallet",
          txHash: "cd".repeat(32),
          explorer: `https://preprod.cexplorer.io/tx/${"cd".repeat(32)}`,
        },
      ],
    });
    expect(instance.pullPermissions.rewardAddress).toMatch(/^stake_test1/);
    expect(instance.wallet.address).toMatch(/^addr_test1/);
  });

  it("is plain JSON, and checks as written to a file and read back", () => {
    const read = JSON.parse(JSON.stringify(record())) as Deployment;
    expect(read).toEqual(record());
    const checks = checkDeployment(read);
    // The two validators of the blueprint, twelve values of the account, and
    // the link of each transaction.
    expect(checks).toHaveLength(16);
    expect(checks.filter((check) => !check.ok)).toEqual([]);
    for (const check of checks) expect(check.recorded).toBe(check.derived);
  });

  it("fails for parameters that are not the ones the scripts were made from", () => {
    // `max_permissions` is a parameter of `pull_permissions` alone.
    const other = record();
    other.parameters = { ...other.parameters, maxPermissions: 4 };
    expect(failed(other)).toEqual([
      "pull_permissions script hash",
      "pull_permissions reward address",
    ]);

    // The wallet seed makes the wallet, and both delegates are pinned to it.
    const reseeded = record();
    reseeded.parameters = {
      ...reseeded.parameters,
      walletSeed: { txHash: "22".repeat(32), outputIndex: 1 },
    };
    expect(failed(reseeded)).toEqual([
      "pull_permissions script hash",
      "pull_permissions reward address",
      "owner_deposit script hash",
      "owner_deposit reward address",
      "wallet address",
      "wallet NFT policy",
    ]);

    // The Settings seed makes the Settings, which the wallet is pinned to.
    const otherSettings = record();
    otherSettings.parameters = {
      ...otherSettings.parameters,
      settingsSeed: { txHash: "11".repeat(32), outputIndex: 0 },
    };
    expect(failed(otherSettings)).toEqual(
      expect.arrayContaining(["Settings address", "Settings NFT policy", "wallet address"]),
    );
  });

  it("fails for validators that are not the ones deployed", () => {
    // Another blueprint: the two validators, each in the other's place. The
    // wallet, the Settings and the token do not come from the blueprint, so
    // they still match.
    const { pullPermissions, ownerDeposit } = getBundledValidators();
    const swapped = { pullPermissions: ownerDeposit, ownerDeposit: pullPermissions };
    expect(failed(record(), swapped)).toEqual([
      "pull_permissions in the blueprint",
      "owner_deposit in the blueprint",
      "pull_permissions script hash",
      "pull_permissions reward address",
      "owner_deposit script hash",
      "owner_deposit reward address",
    ]);
  });

  it("fails for a value that was edited by hand", () => {
    const edited = record();
    edited.wallet.address = instantiate(PARAMETERS, 0).settings.address;
    expect(failed(edited)).toEqual(["wallet address"]);

    const otherToken = record();
    otherToken.tusdm.policyId = "00".repeat(28);
    expect(failed(otherToken)).toEqual(["tUSDM policy"]);

    // Another team key is another policy.
    const otherTeam = record();
    otherTeam.tusdm.teamKeyHash = "0b".repeat(28);
    expect(failed(otherTeam)).toEqual(["tUSDM policy"]);
  });

  it("fails for a value that is missing", () => {
    const { scripts: _scripts, blueprint: _blueprint, ...rest } = record();
    const checks = checkDeployment(rest as Deployment);
    expect(checks.filter((check) => !check.ok).map((check) => check.recorded)).toEqual([
      "(missing)",
      "(missing)",
      "(missing)",
      "(missing)",
      "(missing)",
      "(missing)",
    ]);
  });

  it("fails for a link that is not the one of its transaction", () => {
    const mislinked = record();
    mislinked.transactions[0]!.explorer = explorerTxUrl("preprod", "cd".repeat(32));
    expect(failed(mislinked)).toEqual(['explorer link of "launch-settings"']);

    const noHash = record();
    noHash.transactions[1]!.txHash = "not a hash";
    expect(failed(noHash)).toEqual(['explorer link of "mint-wallet"']);
  });

  it("refuses a record without the parameters of an account", () => {
    const { parameters: _parameters, ...rest } = record();
    for (const broken of [rest, { ...rest, parameters: { owner: OWNER } }, null]) {
      expect(() => checkDeployment(broken as unknown as Deployment)).toThrowError(
        expect.objectContaining({ code: "INVALID_ARGUMENT" }),
      );
    }
  });

  it("refuses a network that is not a public one", () => {
    expect(() =>
      describeDeployment({
        network: "devnet" as Deployment["network"],
        parameters: PARAMETERS,
        teamKeyHash: TEAM,
      }),
    ).toThrowError(expect.objectContaining({ code: "INVALID_ARGUMENT" }));
  });
});
