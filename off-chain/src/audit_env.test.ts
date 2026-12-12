import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { demeterUrl, NETWORK_IDS } from "./network.js";
import { loadEnv, MNEMONIC_VARIABLES, mnemonicOf, type OneSignEnv } from "./node.js";
import { paymentKeyHash } from "./tx/common.js";

// Audit, area B (off-chain), the environment of the development CLI.
// Regression tests: each one passes while the protection it names holds.
//
// No file is read: `loadEnv` is given an empty list of dotenv files, and the
// variables it looks at are set here and put back afterwards.

const WATCHED = [
  "CARDANO_NETWORK",
  "INDEXER_URL",
  "YACI_ADMIN_URL",
  "DEMETER_API_KEY",
  "ONESIGN_ALLOW_MAINNET",
  ...Object.values(MNEMONIC_VARIABLES),
];

describe("audit · where the CLI connects, and with which keys", () => {
  const saved = new Map<string, string | undefined>();

  beforeEach(() => {
    for (const name of WATCHED) {
      saved.set(name, process.env[name]);
      delete process.env[name];
    }
  });
  afterEach(() => {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it("connects nowhere without a provider key or a devnet", () => {
    process.env.CARDANO_NETWORK = "preprod";
    expect(loadEnv([])).toEqual({
      ok: false,
      missing: [expect.stringContaining("DEMETER_API_KEY")],
    });
    process.env.DEMETER_API_KEY = "   ";
    expect(loadEnv([])).toMatchObject({ ok: false });
  });

  it("takes no network but the three it knows, by their exact names", () => {
    process.env.DEMETER_API_KEY = "a-key";
    for (const name of [
      "",
      "testnet",
      "Preprod",
      "MAINNET",
      "sanchonet",
      "preprod ",
      "constructor",
      "toString",
    ]) {
      process.env.CARDANO_NETWORK = name;
      expect(loadEnv([]), name).toEqual({
        ok: false,
        missing: [expect.stringContaining("CARDANO_NETWORK")],
      });
    }
    expect(Object.keys(NETWORK_IDS)).toEqual(expect.arrayContaining(["preprod", "preview"]));
  });

  it("refuses mainnet unless ONESIGN_ALLOW_MAINNET=1 is explicitly set", () => {
    process.env.DEMETER_API_KEY = "a-key";
    process.env.CARDANO_NETWORK = "mainnet";
    expect(loadEnv([])).toEqual({
      ok: false,
      missing: [expect.stringContaining("ONESIGN_ALLOW_MAINNET=1")],
    });

    process.env.ONESIGN_ALLOW_MAINNET = "1";
    const allowed = loadEnv([]);
    expect(allowed.ok).toBe(true);
    if (allowed.ok) {
      expect(allowed.env.network).toBe("mainnet");
      expect(allowed.env.networkId).toBe(1);
    }
  });

  it("reads through the provider of the network it builds for", () => {
    process.env.DEMETER_API_KEY = "a-key";
    for (const [network, networkId] of [
      ["preprod", 0],
      ["preview", 0],
    ] as const) {
      process.env.CARDANO_NETWORK = network;
      const result = loadEnv([]);
      if (!result.ok) throw new Error("expected a usable environment");
      expect(result.env).toMatchObject({ network, networkId, provider: { kind: "blockfrost" } });
      // The address of the provider names the network that is built for.
      expect(new URL(result.env.provider.url).host).toContain(`cardano-${network}`);
      expect(result.env.provider.url).toBe(demeterUrl(network, "a-key"));
    }
  });

  it("prefers a local devnet to the public provider, and needs no key for it", () => {
    process.env.CARDANO_NETWORK = "preprod";
    process.env.INDEXER_URL = "http://localhost:8080/api/v1";
    const result = loadEnv([]);
    if (!result.ok) throw new Error("expected a usable environment");
    expect(result.env.provider).toEqual({
      kind: "yaci",
      url: "http://localhost:8080/api/v1",
      adminUrl: undefined,
    });
    // A key that is set does not win over it.
    process.env.DEMETER_API_KEY = "a-key";
    const again = loadEnv([]);
    expect(again.ok && again.env.provider.kind).toBe("yaci");
  });

  it("holds the mnemonics of the four roles only, and names the variable when one is missing", () => {
    process.env.CARDANO_NETWORK = "preprod";
    process.env.DEMETER_API_KEY = "a-key";
    process.env.MNEMONIC_USER = "  alpha beta   gamma ";
    process.env.MNEMONIC_TEAM = "";
    const result = loadEnv([]);
    if (!result.ok) throw new Error("expected a usable environment");
    const env: OneSignEnv = result.env;
    expect(env.mnemonics).toEqual({ user: ["alpha", "beta", "gamma"] });
    expect(mnemonicOf(env, "user")).toEqual(["alpha", "beta", "gamma"]);
    for (const role of ["merchantB", "merchantC", "team"] as const) {
      let message = "";
      try {
        mnemonicOf(env, role);
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toContain(MNEMONIC_VARIABLES[role]);
      // The words that are held are no part of what is said.
      expect(message).not.toMatch(/alpha|beta|gamma/);
    }
  });

  it("refuses secrets placed in the tracked root .env file while accepting them from off-chain/.env", () => {
    const dir = mkdtempSync(join(tmpdir(), "onesign-env-"));
    try {
      const trackedEnv = join(dir, "root.env");
      const secretEnv = join(dir, "local.env");

      writeFileSync(trackedEnv, "CARDANO_NETWORK=preprod\nDEMETER_API_KEY=leaked\n");
      writeFileSync(secretEnv, "DEMETER_API_KEY=ok\n");
      expect(loadEnv([trackedEnv, secretEnv], { trackedFiles: [trackedEnv] })).toEqual({
        ok: false,
        missing: [expect.stringContaining("DEMETER_API_KEY")],
      });

      writeFileSync(trackedEnv, "CARDANO_NETWORK=preprod\nMNEMONIC_USER=one two three\n");
      expect(loadEnv([trackedEnv, secretEnv], { trackedFiles: [trackedEnv] })).toEqual({
        ok: false,
        missing: [expect.stringContaining("MNEMONIC_USER")],
      });

      // Empty secret keys in tracked .env are harmless; secrets in the ignored file work.
      writeFileSync(trackedEnv, "CARDANO_NETWORK=preprod\nDEMETER_API_KEY=\n");
      writeFileSync(secretEnv, "DEMETER_API_KEY=ok\nMNEMONIC_USER=one two three\n");
      const ok = loadEnv([trackedEnv, secretEnv], { trackedFiles: [trackedEnv] });
      expect(ok.ok).toBe(true);
      if (ok.ok) {
        expect(ok.env.mnemonics.user).toEqual(["one", "two", "three"]);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("audit · the key behind an address", () => {
  // `addr_test1w…`: the Smart Wallet of the account deployed on preprod.
  const SCRIPT_ADDRESS = "addr_test1wrk9tdq5zv2ykfyhpdekmfv8z5h2szug8crmmhxke8xyr0sprkl55";
  const KEY_ADDRESS =
    "addr_test1qpaun8k5q70m6kj8caem2g5l25pxg3epgkdqkgr65elq0anpl638lfwc45ckjlwtmw8a5ak3m3pmmtv0krr5rlqr3xdsy99sld";

  it("is a payment key, or nothing: a script address has none", () => {
    expect(paymentKeyHash(KEY_ADDRESS)).toBe(
      "7bc99ed4079fbd5a47c773b5229f5502644721459a0b207aa67e07f6",
    );
    expect(() => paymentKeyHash(SCRIPT_ADDRESS)).toThrowError(
      expect.objectContaining({ code: "INVALID_ARGUMENT" }),
    );
    // What is not an address at all is not read as one.
    for (const text of ["", "addr_test1", "7bc99ed4079fbd5a47c773b5229f5502644721459a0b207aa67e07f6"]) {
      expect(() => paymentKeyHash(text), text).toThrow();
    }
  });
});
