import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  checkDeployment,
  type Deployment,
  describeDeployment,
  getBundledValidators,
  hasBundledBlueprint,
} from "./index.js";

// Audit, area B (off-chain), the deployment check. Regression tests: each one
// passes while the protection it names holds.
//
// `verify-deployment` is worth what `checkDeployment` compares. These tests
// run it on the record that is committed, `deployments/preprod.json`, and then
// change one thing at a time: a check that passed whatever it was given would
// show here.

const RECORD_FILE = new URL("../../deployments/preprod.json", import.meta.url);
const committed = (): Deployment => JSON.parse(readFileSync(RECORD_FILE, "utf-8")) as Deployment;

const failedChecks = (record: Deployment, validators = getBundledValidators()): string[] =>
  checkDeployment(record, validators)
    .filter((check) => !check.ok)
    .map((check) => check.what);

/** The same text with its last hex digit, or its last character, changed. */
const altered = (text: string): string => {
  const last = text.at(-1)!;
  return text.slice(0, -1) + (last === "0" ? "1" : last === "q" ? "p" : /[0-9a-f]/.test(last) ? "0" : "q");
};

describe.runIf(hasBundledBlueprint())("audit · the check of the deployment on preprod", () => {
  it("passes on the record as committed, with the validators of this source", () => {
    const checks = checkDeployment(committed());
    expect(checks.filter((check) => !check.ok)).toEqual([]);
    // Two validators of the blueprint, twelve values of the account, and one
    // link for each transaction.
    expect(checks.length).toBeGreaterThanOrEqual(14 + committed().transactions.length);
    // Nothing is compared with itself: every value recorded was derived again.
    const record = committed();
    const derived = describeDeployment({
      network: record.network,
      parameters: record.parameters,
      teamKeyHash: record.tusdm.teamKeyHash,
    });
    expect(derived.scripts).toEqual(record.scripts);
    expect(derived.wallet).toEqual(record.wallet);
    expect(derived.settings).toEqual(record.settings);
    expect({ ...derived.blueprint, compiler: "" }).toEqual({ ...record.blueprint, compiler: "" });
  });

  it("fails on each recorded value that is changed", () => {
    const values: [string, (record: Deployment) => { get(): string; set(value: string): void }][] =
      [
        ["pull_permissions in the blueprint", (r) => at(r.blueprint, "pullPermissions")],
        ["owner_deposit in the blueprint", (r) => at(r.blueprint, "ownerDeposit")],
        ["pull_permissions script hash", (r) => at(r.scripts.pullPermissions, "scriptHash")],
        ["pull_permissions reward address", (r) => at(r.scripts.pullPermissions, "rewardAddress")],
        ["owner_deposit script hash", (r) => at(r.scripts.ownerDeposit, "scriptHash")],
        ["owner_deposit reward address", (r) => at(r.scripts.ownerDeposit, "rewardAddress")],
        ["wallet address", (r) => at(r.wallet, "address")],
        ["wallet NFT policy", (r) => at(r.wallet, "policyId")],
        ["wallet NFT name", (r) => at(r.wallet, "tokenName")],
        ["Settings address", (r) => at(r.settings, "address")],
        ["Settings NFT policy", (r) => at(r.settings, "policyId")],
        ["Settings NFT name", (r) => at(r.settings, "tokenName")],
        ["tUSDM policy", (r) => at(r.tusdm, "policyId")],
        ["tUSDM asset name", (r) => at(r.tusdm, "assetName")],
      ];
    for (const [what, field] of values) {
      const record = committed();
      const value = field(record);
      value.set(altered(value.get()));
      expect(failedChecks(record), what).toContain(what);
    }
  });

  it("applies the parameters: each one changed gives other scripts than the recorded ones", () => {
    const changes: [string, (record: Deployment) => void, string][] = [
      ["owner", (r) => (r.parameters.owner = "ee".repeat(28)), "wallet address"],
      [
        "settings seed (hash)",
        (r) => (r.parameters.settingsSeed.txHash = "ee".repeat(32)),
        "Settings address",
      ],
      [
        "settings seed (index)",
        (r) => (r.parameters.settingsSeed.outputIndex += 1),
        "Settings NFT policy",
      ],
      ["apply delay", (r) => (r.parameters.applyDelayMs += 1), "Settings address"],
      [
        "wallet seed (hash)",
        (r) => (r.parameters.walletSeed.txHash = "ee".repeat(32)),
        "wallet address",
      ],
      [
        "wallet seed (index)",
        (r) => (r.parameters.walletSeed.outputIndex += 1),
        "wallet NFT policy",
      ],
      ["minimum period", (r) => (r.parameters.minPeriodMs += 1), "pull_permissions script hash"],
      ["cap", (r) => (r.parameters.maxPermissions += 1), "pull_permissions script hash"],
    ];
    for (const [what, change, expected] of changes) {
      const record = committed();
      change(record);
      expect(failedChecks(record), what).toContain(expected);
    }
    // The two that reach `pull_permissions` alone leave the rest as recorded.
    const capped = committed();
    capped.parameters.maxPermissions += 1;
    expect(failedChecks(capped)).toEqual(
      expect.arrayContaining(["pull_permissions script hash", "pull_permissions reward address"]),
    );
    expect(failedChecks(capped)).not.toContain("wallet address");
    expect(failedChecks(capped)).not.toContain("owner_deposit script hash");
  });

  it("fails for validators other than the ones the account was made from", () => {
    const { pullPermissions, ownerDeposit } = getBundledValidators();
    // One validator in the place of both.
    expect(failedChecks(committed(), { pullPermissions, ownerDeposit: pullPermissions })).toEqual(
      expect.arrayContaining([
        "owner_deposit in the blueprint",
        "owner_deposit script hash",
        "owner_deposit reward address",
      ]),
    );
    expect(failedChecks(committed(), { pullPermissions: ownerDeposit, ownerDeposit })).toEqual(
      expect.arrayContaining([
        "pull_permissions in the blueprint",
        "pull_permissions script hash",
        "pull_permissions reward address",
      ]),
    );
  });

  it("fails for a value that is missing, and refuses a record without parameters", () => {
    for (const drop of ["blueprint", "scripts", "wallet", "settings"] as const) {
      const record = committed() as Partial<Deployment>;
      delete record[drop];
      expect(failedChecks(record as Deployment).length, drop).toBeGreaterThan(0);
    }
    // Without the token's key there is no policy to derive: the check does not
    // pass either, whether it fails or stops on an error.
    const noToken = committed() as Partial<Deployment>;
    delete noToken.tusdm;
    let passes: boolean;
    try {
      passes = checkDeployment(noToken as Deployment).every((check) => check.ok);
    } catch {
      passes = false;
    }
    expect(passes).toBe(false);
    const bare = committed() as Partial<Deployment>;
    delete bare.parameters;
    expect(() => checkDeployment(bare as Deployment)).toThrowError(
      expect.objectContaining({ code: "INVALID_ARGUMENT" }),
    );
    const onDevnet = { ...committed(), network: "devnet" } as unknown as Deployment;
    expect(() => checkDeployment(onDevnet)).toThrowError(
      expect.objectContaining({ code: "INVALID_ARGUMENT" }),
    );
    // On mainnet the same parameters give other addresses.
    const onMainnet = { ...committed(), network: "mainnet" } as Deployment;
    expect(failedChecks(onMainnet)).toEqual(
      expect.arrayContaining(["wallet address", "Settings address"]),
    );
  });
});

/** A string member of an object, to read and to write. */
function at<T extends Record<K, string>, K extends string>(
  object: T,
  key: K,
): { get(): string; set(value: string): void } {
  return {
    get: () => object[key],
    set: (value) => {
      (object as Record<K, string>)[key] = value;
    },
  };
}
