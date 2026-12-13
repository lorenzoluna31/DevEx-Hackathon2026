import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

import { parse as parseDotenv } from "dotenv";
import { deserializeAddress, type IFetcher, MeshWallet } from "@meshsdk/core";

import { MNEMONIC_VARIABLES, type Role } from "./node.js";
import { paymentKeyHash } from "./tx/common.js";
import { tusdm } from "./tx/tusdm.js";

// The four test wallets of the development CLI (user, merchant B, merchant C
// and the team key of the tUSDM policy): making their mnemonics, deriving
// their addresses and reading their balances.
//
// The mnemonics live in off-chain/.env and nowhere else. Nothing here prints
// one, and none is written to a file that git would track.
//
// Node only.

/** The roles, in the order the CLI lists them. */
export const ROLES = Object.keys(MNEMONIC_VARIABLES) as Role[];

/**
 * The address `send-ada` sends to when it is given one in place of a role:
 * the team wallet funds a test wallet made somewhere else (the web app's test
 * wallet), as the faucet would. Null when `to` is not an address, which then
 * names a role.
 *
 * @throws when the sender is not the team wallet, or the address is not a key
 *   address of a test network (`addr_test1…`) that parses
 */
export function sendAdaAddress(from: Role, to: string | undefined, networkId: number): string | null {
  const text = (to ?? "").trim();
  if (!text.startsWith("addr")) return null;
  if (from !== "team") throw new Error("Only team sends ADA to an address: the other wallets send between roles");
  if (networkId !== 0 || !text.startsWith("addr_test1")) {
    throw new Error("send-ada sends to a test network address only (addr_test1…)");
  }
  let keyHash = "";
  try {
    keyHash = deserializeAddress(text).pubKeyHash;
  } catch {
    throw new Error("That is not an address of the test network");
  }
  if (keyHash === "") throw new Error("send-ada sends to a wallet's address, not a script's");
  return text;
}

/**
 * The text of a dotenv file with `values` set. A variable that already has a
 * value keeps it; one that is assigned nothing (`NAME=`) gets its value on
 * that line; one that is missing is appended. Every other line stays as it is.
 */
export function fillEnv(text: string, values: Readonly<Record<string, string>>): string {
  const current = parseDotenv(text);
  const missing = Object.entries(values).filter(
    ([name]) => (current[name] ?? "").trim() === "",
  );
  const lines = text === "" ? [] : text.replace(/\n$/, "").split("\n");
  const appended: string[] = [];
  for (const [name, value] of missing) {
    const assignment = `${name}="${value}"`;
    // An empty assignment of that name, as `.env.example` has them.
    const at = lines.findIndex((line) =>
      new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=\\s*(?:""|'')?\\s*$`).test(line),
    );
    if (at >= 0) lines[at] = assignment;
    else appended.push(assignment);
  }
  if (appended.length > 0 && lines.length > 0 && lines.at(-1) !== "") lines.push("");
  return `${[...lines, ...appended].join("\n")}\n`;
}

/**
 * Whether git ignores `path`: `git check-ignore`, asked in the directory of
 * the file, says so.
 */
export function isIgnoredByGit(path: string): boolean {
  const file = resolve(path);
  try {
    execFileSync("git", ["check-ignore", "--quiet", "--", basename(file)], {
      cwd: dirname(file),
      stdio: "ignore",
    });
    return true;
  } catch {
    // Exit 1: not ignored. Anything else (no git, not a repository): unknown,
    // which is not a yes.
    return false;
  }
}

/** The mnemonics a dotenv file holds, by role. */
export function mnemonicsIn(text: string): Partial<Record<Role, string[]>> {
  const values = parseDotenv(text);
  const mnemonics: Partial<Record<Role, string[]>> = {};
  for (const role of ROLES) {
    const words = (values[MNEMONIC_VARIABLES[role]] ?? "").trim();
    if (words !== "") mnemonics[role] = words.split(/\s+/);
  }
  return mnemonics;
}

/**
 * Make sure the secrets file holds a mnemonic for every role, and say which
 * roles got a new one. A role without one gets a fresh mnemonic, for test
 * networks only; the ones that are there are never replaced.
 *
 * Before anything is written, git must say that it ignores the file: a
 * mnemonic must not end up in a commit.
 *
 * @param envPath The secrets file: `off-chain/.env`.
 * @param examplePath What a new secrets file starts from.
 * @throws Error when a mnemonic has to be written and git does not ignore the
 *   file, or cannot be asked
 */
export function ensureMnemonics(envPath = ".env", examplePath = ".env.example"): Role[] {
  const exists = existsSync(envPath);
  const text = exists
    ? readFileSync(envPath, "utf-8")
    : existsSync(examplePath)
      ? readFileSync(examplePath, "utf-8")
      : "";
  const held = exists ? mnemonicsIn(text) : {};
  const missing = ROLES.filter((role) => held[role] === undefined);
  if (missing.length === 0) return [];

  if (!isIgnoredByGit(envPath)) {
    throw new Error(
      `Refusing to write mnemonics to ${envPath}: git does not ignore that file ` +
        "(`git check-ignore` did not confirm it). Nothing was written.",
    );
  }
  const generated: Record<string, string> = {};
  for (const role of missing) {
    const brewed = MeshWallet.brew();
    const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
    generated[MNEMONIC_VARIABLES[role]] = words.join(" ");
  }
  writeFileSync(envPath, fillEnv(text, generated), { mode: 0o600 });
  // `mode` only applies to a file that is created.
  chmodSync(envPath, 0o600);
  return missing;
}

/** A test wallet: who it is, and where it receives funds. */
export type TestWallet = {
  role: Role;
  /** The variable of the secrets file that holds its mnemonic. */
  variable: string;
  /** Its address on a test network (preprod and preview share it). */
  address: string;
};

/**
 * The address of each role that has a mnemonic in the secrets file, on a test
 * network. Derived from the mnemonic alone: no network is needed.
 */
export async function testWallets(
  envPath = ".env",
  networkId: 0 | 1 = 0,
): Promise<TestWallet[]> {
  const held = existsSync(envPath) ? mnemonicsIn(readFileSync(envPath, "utf-8")) : {};
  const wallets: TestWallet[] = [];
  for (const role of ROLES) {
    const words = held[role];
    if (words === undefined) continue;
    const wallet = new MeshWallet({ networkId, key: { type: "mnemonic", words } });
    await wallet.init();
    wallets.push({
      role,
      variable: MNEMONIC_VARIABLES[role],
      address: await wallet.getChangeAddress(),
    });
  }
  return wallets;
}

/** What a test wallet holds. */
export type TestBalance = TestWallet & {
  lovelace: bigint;
  /** tUSDM of the team key's policy, in base units. */
  tusdm: bigint;
  utxos: number;
};

/**
 * The ADA and the tUSDM each wallet holds, read through `fetcher`. tUSDM is
 * the token of the team wallet's policy; without a team wallet it reads as 0.
 */
export async function balancesOf(
  fetcher: Pick<IFetcher, "fetchAddressUTxOs">,
  wallets: readonly TestWallet[],
): Promise<TestBalance[]> {
  const team = wallets.find((wallet) => wallet.role === "team");
  const unit = team === undefined ? undefined : tusdm(paymentKeyHash(team.address)).unit;
  return Promise.all(
    wallets.map(async (wallet): Promise<TestBalance> => {
      const utxos = await fetcher.fetchAddressUTxOs(wallet.address);
      const held = (wanted: string | undefined): bigint =>
        utxos
          .flatMap((utxo) => utxo.output.amount)
          .filter((asset) => asset.unit === wanted)
          .reduce((sum, asset) => sum + BigInt(asset.quantity), 0n);
      return { ...wallet, lovelace: held("lovelace"), tusdm: held(unit), utxos: utxos.length };
    }),
  );
}
