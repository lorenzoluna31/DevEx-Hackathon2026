import { bundledBlueprint } from "./blueprint.generated.js";
import { OneSignError } from "./errors.js";

// The on-chain blueprint, as this package sees it. It is bundled in at build
// time from ../blueprint/plutus.json (see scripts/bundle-blueprint.mjs), so the
// library always carries its validators and no consumer has to supply them.
// This module has no Node-only dependencies.

/** Plutus language version the on-chain validators are compiled to. */
export const LANGUAGE_VERSION = "V3" as const;

/**
 * Shape of the CIP-57 blueprint produced by the on-chain `aiken build`. Only
 * the fields this library reads are named; the index signatures tolerate the
 * many other fields a real plutus.json carries (preamble, redeemer, datum, …).
 */
export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

/** The compiled, unparameterised code of the two OneSign validators. */
export type OneSignValidators = {
  /** `pull_permissions`: the delegated spender that holds the permissions. */
  pullPermissions: string;
  /** `owner_deposit`: the delegated depositor that requires the owner. */
  ownerDeposit: string;
};

// Aiken prefixes validator titles with their module name, e.g.
// "pull_permissions.pull_permissions.withdraw". We match on the
// "<validator>.<purpose>" suffix so the lookup is independent of the module
// (file) name. Every purpose of one validator carries the same compiled code.
export function findValidator(blueprint: Blueprint, suffix: string): string {
  const validator = blueprint.validators.find(
    (v) => v.title === suffix || v.title.endsWith(`.${suffix}`),
  );
  if (!validator) {
    const known = blueprint.validators.map((v) => v.title).join(", ");
    throw new OneSignError(
      "BLUEPRINT_MISSING",
      `Validator "${suffix}" not found in blueprint. Available: ${known}`,
    );
  }
  return validator.compiledCode;
}

/** Pull the OneSign validators out of a blueprint. */
export function getValidators(blueprint: Blueprint): OneSignValidators {
  return {
    pullPermissions: findValidator(blueprint, "pull_permissions.withdraw"),
    ownerDeposit: findValidator(blueprint, "owner_deposit.withdraw"),
  };
}

/**
 * The compiler a blueprint says it was made by, as "Aiken v1.1.24", or
 * "unknown". The same source gives other bytes, and so other script hashes,
 * under another compiler version.
 */
export function compilerOf(blueprint: Blueprint | null): string {
  const preamble = blueprint?.preamble as
    | { compiler?: { name?: unknown; version?: unknown } }
    | undefined;
  const { name, version } = preamble?.compiler ?? {};
  return typeof name === "string" && typeof version === "string"
    ? `${name} ${version}`
    : "unknown";
}

/** The blueprint inlined at build time, or null if none was bundled. */
export { bundledBlueprint };

/** Whether a blueprint was bundled into this build. */
export function hasBundledBlueprint(): boolean {
  return bundledBlueprint !== null;
}

/**
 * The OneSign validators bundled at build time. Throws if none was bundled:
 * build the on-chain component and run the off-chain `just build`.
 */
export function getBundledValidators(): OneSignValidators {
  if (bundledBlueprint === null) {
    throw new OneSignError(
      "BLUEPRINT_MISSING",
      "No blueprint was bundled into this build. Build the on-chain component " +
        "(its `just build` writes ../blueprint/plutus.json), then run the " +
        "off-chain `just build`.",
    );
  }
  return getValidators(bundledBlueprint);
}
