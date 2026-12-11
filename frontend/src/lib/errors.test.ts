import { describe, expect, it } from "vitest";

import { OneSignError, type OneSignErrorCode } from "@off-chain/errors.js";

import { en } from "@/i18n/en";
import { es } from "@/i18n/es";

import { humanizeError } from "./errors";
import { AccountInputError } from "./onesign";

const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);

// Every code the off-chain library can refuse with. The type makes this list
// fail to compile when the library gains a code the app has no words for.
const CODES = Object.keys({
  BLUEPRINT_MISSING: true,
  ACCOUNT_NOT_FOUND: true,
  UNEXPECTED_DATUM: true,
  CREDENTIAL_ALREADY_REGISTERED: true,
  NO_SEED_UTXO: true,
  INVALID_PERMISSION: true,
  INSUFFICIENT_WALLET_ADA: true,
  INSUFFICIENT_WALLET_FUNDS: true,
  NO_PERMISSION: true,
  PERMISSION_NOT_STARTED: true,
  PERMISSION_ENDED: true,
  PERIOD_ALREADY_CHARGED: true,
  PERIOD_ENDING: true,
  NOT_A_MEMBER: true,
  MEMBERS_UNCHANGED: true,
  NO_PENDING_CHANGE: true,
  TOO_EARLY_TO_APPLY: true,
  INVALID_ARGUMENT: true,
} satisfies Record<OneSignErrorCode, true>) as OneSignErrorCode[];

describe("humanizeError", () => {
  it("has a sentence for every code of the library, in both languages", () => {
    for (const code of CODES) {
      for (const t of [es, en]) {
        const human = humanizeError(new OneSignError(code, "the library's own words"), t, NOW);
        expect(human.code).toBe(code);
        expect(human.message.length, code).toBeGreaterThan(15);
        expect(human.message).not.toContain("the library's own words");
      }
    }
  });

  it("says when the next period starts after a period that was charged", () => {
    const error = new OneSignError("PERIOD_ALREADY_CHARGED", "…", {
      nextPeriod: 4,
      chargeableFrom: NOW + 272_000,
    });
    expect(humanizeError(error, es, NOW).message).toBe(
      "Ya se cobró este período. El próximo empieza en 04:32.",
    );
    expect(humanizeError(error, en, NOW).message).toBe(
      "This period was already charged. The next one starts in 04:32.",
    );
  });

  it("does not promise a next period when there is none", () => {
    const error = new OneSignError("PERIOD_ALREADY_CHARGED", "…", {
      nextPeriod: null,
      chargeableFrom: null,
    });
    expect(humanizeError(error, es, NOW).message).toBe(
      "Ya se cobró este período, y era el último.",
    );
  });

  it("counts down to the start of a permission and to the apply of a change", () => {
    const notStarted = new OneSignError("PERMISSION_NOT_STARTED", "…", {
      chargeableFrom: NOW + 120_000,
    });
    expect(humanizeError(notStarted, es, NOW).message).toContain("Empieza en 02:00");

    const tooEarly = new OneSignError("TOO_EARLY_TO_APPLY", "…", { applyAfter: NOW + 45_000 });
    expect(humanizeError(tooEarly, es, NOW).message).toContain("Falta 00:45");
  });

  it("rounds the ADA an account is short of up, never down", () => {
    const error = new OneSignError("INSUFFICIENT_WALLET_ADA", "…", { missing: 2_791_234n });
    expect(humanizeError(error, es, NOW).message).toContain("2,80 tADA");
    expect(humanizeError(error, en, NOW).message).toContain("2.80 tADA");
  });

  it("explains a pasted text that is not an account", () => {
    const human = humanizeError(new AccountInputError("notJson", "…"), es, NOW);
    expect(human).toEqual({ code: "notJson", message: es.accountForm.problems.notJson });
  });

  it("reads what a provider answered", () => {
    const answered = (status: number) =>
      JSON.stringify({ data: { status_code: status }, headers: {}, status });
    expect(humanizeError(answered(403), es, NOW).code).toBe("providerRejectedKey");
    expect(humanizeError(answered(429), es, NOW).code).toBe("providerRateLimited");
    expect(humanizeError(answered(500), es, NOW)).toEqual({
      code: "providerFailed",
      message: "El provider respondió con un error (500).",
    });
  });

  it("tells a provider that cannot be reached from one that answered", () => {
    const noAnswer = JSON.stringify({ code: "ERR_NETWORK", message: "Network Error" });
    expect(humanizeError(noAnswer, es, NOW).code).toBe("providerUnreachable");
    expect(humanizeError(new TypeError("Failed to fetch"), es, NOW).code).toBe(
      "providerUnreachable",
    );
  });

  it("tells a request the person declined from a wallet that failed", () => {
    const declined = new Error(
      '[BrowserWallet] An error occurred during enable: {"code":-3,"info":"user canceled"}.',
    );
    expect(humanizeError(declined, es, NOW).code).toBe("walletDeclined");
    expect(humanizeError({ code: 2, info: "User declined to sign" }, es, NOW).code).toBe(
      "walletDeclined",
    );
    const failed = new Error("[BrowserWallet] An error occurred during enable: {}.");
    expect(humanizeError(failed, es, NOW).code).toBe("walletFailed");
  });

  it("never shows a raw error it does not understand", () => {
    for (const error of [new Error("boom at https://secret-key.example"), undefined, 42]) {
      const human = humanizeError(error, es, NOW);
      expect(human).toEqual({ code: "unknown", message: es.errors.unknown });
    }
  });
});
