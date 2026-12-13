import DEPLOYED from "../../../deployments/preprod.json";

import type { AccountRecord } from "@/types";

import { parseAccountRecord } from "./onesign";

// The demo account: the one deployed on preprod and recorded in
// `deployments/preprod.json`. The app shows it until the person loads or
// creates an account of their own.
//
// The record is read like any pasted one: its scripts are derived again from
// its parameters and this build's validators, and a record whose wallet,
// Settings, or delegate script hashes/addresses differ is refused. A build
// without the blueprint, or with validators changed since the deployment, has
// no demo account.

let cached: AccountRecord | null | undefined;

/** The demo account, or null when this build cannot derive it. */
export function demoAccount(): AccountRecord | null {
  if (cached === undefined) {
    try {
      cached = parseAccountRecord(JSON.stringify(DEPLOYED));
    } catch {
      cached = null;
    }
  }
  return cached;
}

/** The address of the demo account as recorded, whether or not it is derived. */
export const DEMO_ADDRESS: string = DEPLOYED.wallet.address;

/**
 * The merchants (key hashes) whose plan a collector charges on the demo
 * account, every 5 minutes: `.github/workflows/collector.yml` runs
 * `just collect`, which charges the plans of the record, merchant B's alone.
 * On any other account the same merchant charges only when it chooses to.
 */
export const DEMO_COLLECTED: readonly string[] = DEPLOYED.permissions.map((permission) => permission.puller);
