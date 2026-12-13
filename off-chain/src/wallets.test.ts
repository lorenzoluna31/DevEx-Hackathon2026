import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parse as parseDotenv } from "dotenv";
import { MeshWallet } from "@meshsdk/core";
import { afterEach, describe, expect, it } from "vitest";

import { MNEMONIC_VARIABLES } from "./node.js";
import { paymentKeyHash } from "./tx/common.js";
import { tusdm } from "./tx/tusdm.js";
import {
  balancesOf,
  ensureMnemonics,
  fillEnv,
  isIgnoredByGit,
  mnemonicsIn,
  ROLES,
  sendAdaAddress,
  testWallets,
} from "./wallets.js";

// The test wallets of the development CLI: where their mnemonics are written,
// and above all where they are not. No network is used.

const WORDS = "abandon ".repeat(23) + "art";
const VARIABLES = Object.values(MNEMONIC_VARIABLES);

const made: string[] = [];
/** A new directory, a git repository when `ignore` is given, with that `.gitignore`. */
function directory(ignore?: string): string {
  const path = mkdtempSync(join(tmpdir(), "onesign-wallets-"));
  made.push(path);
  if (ignore !== undefined) {
    execFileSync("git", ["init", "--quiet"], { cwd: path });
    writeFileSync(join(path, ".gitignore"), ignore);
  }
  return path;
}
afterEach(() => {
  for (const path of made.splice(0)) rmSync(path, { recursive: true, force: true });
});

describe("fillEnv", () => {
  it("fills an empty assignment in place and keeps every other line", () => {
    const text = "# secrets\nDEMETER_API_KEY=\n\n# the user\nMNEMONIC_USER=\nOTHER=1\n";
    const filled = fillEnv(text, { MNEMONIC_USER: WORDS });
    expect(filled).toBe(
      `# secrets\nDEMETER_API_KEY=\n\n# the user\nMNEMONIC_USER="${WORDS}"\nOTHER=1\n`,
    );
    expect(parseDotenv(filled)).toMatchObject({ MNEMONIC_USER: WORDS, OTHER: "1" });
  });

  it("appends a variable the file does not have", () => {
    expect(fillEnv("A=1", { MNEMONIC_TEAM: WORDS })).toBe(`A=1\n\nMNEMONIC_TEAM="${WORDS}"\n`);
    expect(fillEnv("", { MNEMONIC_TEAM: WORDS })).toBe(`MNEMONIC_TEAM="${WORDS}"\n`);
    // A commented-out assignment is not an assignment.
    expect(parseDotenv(fillEnv("# MNEMONIC_TEAM=\n", { MNEMONIC_TEAM: WORDS }))).toEqual({
      MNEMONIC_TEAM: WORDS,
    });
  });

  it("never replaces a value that is there", () => {
    const text = 'MNEMONIC_USER="one two three"\nMNEMONIC_TEAM=four five\n';
    expect(fillEnv(text, { MNEMONIC_USER: WORDS, MNEMONIC_TEAM: WORDS })).toBe(text);
  });
});

describe("ensureMnemonics", () => {
  it("writes a mnemonic for every role into a file that git ignores", () => {
    const dir = directory(".env\n");
    const env = join(dir, ".env");
    const example = join(dir, ".env.example");
    writeFileSync(example, `DEMETER_API_KEY=\n${VARIABLES.map((v) => `${v}=\n`).join("")}`);
    expect(isIgnoredByGit(env)).toBe(true);

    expect(ensureMnemonics(env, example)).toEqual(ROLES);
    const held = mnemonicsIn(readFileSync(env, "utf-8"));
    for (const role of ROLES) expect(held[role]).toHaveLength(24);
    // Four different wallets, in a file only its owner can read.
    expect(new Set(ROLES.map((role) => held[role]!.join(" "))).size).toBe(ROLES.length);
    // Windows has no POSIX permission bits: every file reads as 0o666 there.
    if (process.platform !== "win32") expect(statSync(env).mode & 0o777).toBe(0o600);
    // The rest of the example is carried over.
    expect(readFileSync(env, "utf-8")).toContain("DEMETER_API_KEY=");

    // A second run has nothing to do, and changes nothing.
    const before = readFileSync(env, "utf-8");
    expect(ensureMnemonics(env, example)).toEqual([]);
    expect(readFileSync(env, "utf-8")).toBe(before);
  });

  it("keeps the mnemonics that are there and makes only the missing ones", () => {
    const dir = directory(".env\n");
    const env = join(dir, ".env");
    writeFileSync(env, `DEMETER_API_KEY=abc\nMNEMONIC_USER=${WORDS}\nMNEMONIC_TEAM=\n`);
    expect(ensureMnemonics(env, join(dir, ".env.example"))).toEqual([
      "merchantB",
      "merchantC",
      "team",
    ]);
    const text = readFileSync(env, "utf-8");
    expect(parseDotenv(text)).toMatchObject({ DEMETER_API_KEY: "abc", MNEMONIC_USER: WORDS });
    expect(Object.keys(mnemonicsIn(text))).toEqual(ROLES);
  });

  it("refuses to write where git does not ignore the file", () => {
    // A repository that tracks `.env`, and a directory that is no repository.
    for (const dir of [directory("node_modules/\n"), directory()]) {
      const env = join(dir, ".env");
      expect(isIgnoredByGit(env)).toBe(false);
      expect(() => ensureMnemonics(env, join(dir, ".env.example"))).toThrow(/Refusing to write/);
      expect(() => readFileSync(env)).toThrow(/ENOENT/);
    }
  });

  it("asks git nothing when no mnemonic is missing", () => {
    const dir = directory();
    const env = join(dir, ".env");
    writeFileSync(env, VARIABLES.map((v) => `${v}=${WORDS}\n`).join(""));
    expect(ensureMnemonics(env)).toEqual([]);
  });
});

describe("testWallets", () => {
  it("derives the test-network address of each role that has a mnemonic", async () => {
    const dir = directory();
    const env = join(dir, ".env");
    writeFileSync(env, `MNEMONIC_USER=${WORDS}\nMNEMONIC_MERCHANT_B=\n`);
    const wallet = new MeshWallet({
      networkId: 0,
      key: { type: "mnemonic", words: WORDS.split(" ") },
    });
    await wallet.init();
    const address = await wallet.getChangeAddress();
    expect(address).toMatch(/^addr_test1/);
    expect(await testWallets(env)).toEqual([{ role: "user", variable: "MNEMONIC_USER", address }]);
    expect(await testWallets(join(dir, "missing"))).toEqual([]);
  });
});

describe("balancesOf", () => {
  it("adds up the ADA and the team's tUSDM of each wallet", async () => {
    const dir = directory();
    const env = join(dir, ".env");
    writeFileSync(env, `MNEMONIC_USER=${WORDS}\nMNEMONIC_TEAM=${WORDS}\n`);
    const wallets = await testWallets(env);
    const { unit } = tusdm(paymentKeyHash(wallets[1]!.address));
    const utxo = (amount: { unit: string; quantity: string }[]) => ({
      input: { txHash: "00".repeat(32), outputIndex: 0 },
      output: { address: wallets[0]!.address, amount },
    });
    const asked: string[] = [];
    const fetcher = {
      fetchAddressUTxOs: async (address: string) => {
        asked.push(address);
        return asked.length > 1
          ? []
          : [
              utxo([{ unit: "lovelace", quantity: "5000000" }]),
              utxo([
                { unit: "lovelace", quantity: "1500000" },
                { unit, quantity: "20000000" },
                { unit: `${"ab".repeat(28)}00`, quantity: "7" },
              ]),
            ];
      },
    };
    const held = await balancesOf(fetcher, wallets);
    expect(held.map(({ role, lovelace, tusdm: tokens, utxos }) => [role, lovelace, tokens, utxos]))
      .toEqual([
        ["user", 6_500_000n, 20_000_000n, 2],
        ["team", 0n, 0n, 0],
      ]);
  });
});

describe("sendAdaAddress", () => {
  // A key address and a script address of preprod: public chain data (deployments/preprod.json).
  const KEY_ADDRESS =
    "addr_test1qpaun8k5q70m6kj8caem2g5l25pxg3epgkdqkgr65elq0anpl638lfwc45ckjlwtmw8a5ak3m3pmmtv0krr5rlqr3xdsy99sld";
  const SCRIPT_ADDRESS = "addr_test1wrk9tdq5zv2ykfyhpdekmfv8z5h2szug8crmmhxke8xyr0sprkl55";

  it("is null for a role, which send-ada reads as before", () => {
    expect(sendAdaAddress("team", "user", 0)).toBeNull();
    expect(sendAdaAddress("user", "merchantB", 0)).toBeNull();
  });

  it("sends from team to a key address of the test network", () => {
    expect(sendAdaAddress("team", KEY_ADDRESS, 0)).toBe(KEY_ADDRESS);
  });

  it("refuses an address from any other wallet than team", () => {
    for (const from of ["user", "merchantB", "merchantC"] as const) {
      expect(() => sendAdaAddress(from, KEY_ADDRESS, 0)).toThrow(/Only team/);
    }
  });

  it("refuses mainnet, a script address and what does not parse", () => {
    expect(() => sendAdaAddress("team", KEY_ADDRESS, 1)).toThrow(/test network/);
    expect(() => sendAdaAddress("team", "addr1qx2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgse35a3x", 0)).toThrow(/test network/);
    expect(() => sendAdaAddress("team", SCRIPT_ADDRESS, 0)).toThrow(/script/);
    expect(() => sendAdaAddress("team", "addr_test1notanaddress", 0)).toThrow(/not an address/);
  });
});
