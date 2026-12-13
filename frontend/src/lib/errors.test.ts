import { TxBuildError, TxPlanError } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { OneSignError, type OneSignErrorCode } from "@off-chain/errors.js";
import { TxNotConfirmedError } from "@off-chain/wait.js";

import { SAMPLE_INSTANCE } from "@/dev/fixtures";
import { en } from "@/i18n/en";
import { es } from "@/i18n/es";

import { describeRefusal, errorActionOf, humanizeError } from "./errors";
import { AccountInputError } from "./onesign";
import { scriptsOf } from "./refusal";
import { TxAbortedError, TxExpiredError } from "./tx";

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
  EXCESSIVE_FEE: true,
  INVALID_ARGUMENT: true,
  TERMS_MISMATCH: true,
  RECIPIENT_IS_SCRIPT: true,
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
      "Ya cobraste esta vez. El próximo cobro es en 04:32.",
    );
    expect(humanizeError(error, en, NOW).message).toBe(
      "You already charged this time. The next charge is in 04:32.",
    );
  });

  it("does not promise a next period when there is none", () => {
    const error = new OneSignError("PERIOD_ALREADY_CHARGED", "…", {
      nextPeriod: null,
      chargeableFrom: null,
    });
    expect(humanizeError(error, es, NOW).message).toBe(
      "Ya cobraste esta vez, y era la última.",
    );
  });

  it("counts down to the start of a permission and to the apply of a change", () => {
    const notStarted = new OneSignError("PERMISSION_NOT_STARTED", "…", {
      chargeableFrom: NOW + 120_000,
    });
    expect(humanizeError(notStarted, es, NOW).message).toContain("empieza en 02:00");

    const tooEarly = new OneSignError("TOO_EARLY_TO_APPLY", "…", { applyAfter: NOW + 45_000 });
    expect(humanizeError(tooEarly, es, NOW).message).toContain("falta 00:45");
  });

  it("rounds the ADA an account is short of up, never down", () => {
    const error = new OneSignError("INSUFFICIENT_WALLET_ADA", "…", { missing: 2_791_234n });
    expect(humanizeError(error, es, NOW).message).toContain("2,80 ADA");
    expect(humanizeError(error, en, NOW).message).toContain("2.80 ADA");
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
      message: "La red de prueba respondió con un error (500). Probá de nuevo.",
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

// What MeshJS raises while a transaction is signed and sent. The cause is
// whatever the wallet or the provider answered.
const scripts = scriptsOf(SAMPLE_INSTANCE);
const PULL = SAMPLE_INSTANCE.pullPermissions.scriptHash;
const nodeSaid = (error: string) =>
  JSON.stringify({
    data: {
      error: "Bad Request",
      message: JSON.stringify({ contents: { error: [error], kind: "ShelleyTxValidationError" } }),
      status_code: 400,
    },
    status: 400,
  });
const rejected = (error: string) =>
  new TxPlanError("REJECTED", "The ledger refused the transaction", {
    details: {},
    cause: nodeSaid(error),
  });

describe("humanizeError: the wallet", () => {
  it("says that the person cancelled the signature, and nothing else", () => {
    const declined = new TxPlanError("SIGN_DECLINED", "The user declined to sign", {
      cause: { code: 2, info: "User declined to sign the transaction." },
    });
    expect(humanizeError(declined, es, NOW)).toEqual({
      code: "SIGN_DECLINED",
      message: "Cancelaste la confirmación",
      quiet: true,
    });
    expect(humanizeError(declined, en, NOW).message).toBe("You cancelled the confirmation");
  });

  it("reads a prompt that was closed as a cancelled signature too", () => {
    const closed = new TxPlanError("SIGNER_FAILED", "The signer failed", {
      details: { reason: "error", walletCode: 2 },
      cause: { code: 2, info: "user closed the window" },
    });
    expect(humanizeError(closed, es, NOW).message).toBe("Cancelaste la confirmación");
  });

  it("tells a wallet that failed from a person who declined", () => {
    const failed = new TxPlanError("SIGNER_FAILED", "The signer failed", {
      details: { reason: "error" },
      cause: new Error("extension context invalidated"),
    });
    const human = humanizeError(failed, es, NOW);
    expect(human.code).toBe("SIGNER_FAILED");
    expect(human.message).toBe(es.errors.walletFailed);
    expect(human.quiet).toBeUndefined();
    expect(human.technical).toContain("extension context invalidated");
  });

  it("says when the connected wallet is not the one that has to sign", () => {
    const missing = new TxPlanError("MISSING_SIGNATURES", "A key has not signed", {
      details: { missing: [{ keyHash: "ab".repeat(28), roles: ["guard"] }] },
    });
    expect(humanizeError(missing, es, NOW).message).toBe(es.errors.missingSignatures);
  });

  it("asks for Preprod when the wallet is on another network", () => {
    const mismatch = new TxBuildError("NETWORK_MISMATCH", "The wallet is on mainnet", {
      details: {
        expected: { name: "preprod", networkId: 0 },
        found: [{ role: "wallet", networkId: 1 }],
      },
    });
    expect(humanizeError(mismatch, es, NOW).message).toBe("Cambiá tu wallet a Preprod.");
  });

  it("says what the wallet is short of", () => {
    const pool = {
      given: 1,
      selectable: 1,
      scriptLocked: 0,
      excludedByFilter: 0,
      readByParts: 0,
      spentByAfter: 0,
    };
    const shortOf = (unit: string, missing: bigint, reason: "payment" | "noUtxos" = "payment") =>
      new TxBuildError("INSUFFICIENT_FUNDS", "Not enough", {
        details: { unit, missing, required: missing, available: 0n, reason, pool },
      });
    expect(humanizeError(shortOf("lovelace", 2_791_234n), es, NOW).message).toBe(
      "A tu wallet le faltan 2,80 ADA para esto.",
    );
    // A wallet with nothing on preprod is most often a wallet on another network.
    expect(humanizeError(shortOf("lovelace", 5_000_000n, "noUtxos"), es, NOW).message).toBe(
      es.errors.walletEmpty,
    );
  });
});

describe("humanizeError: the node", () => {
  const failure = (hash: string) =>
    "ConwayUtxowFailure (UtxoFailure (UtxosFailure (ValidationTagMismatch (IsValid True) " +
    `(FailedUnexpectedly (PlutusFailure "The script hash is:ScriptHash \"${hash}\"" "aGVsbG8=" :| [])))))`;

  it("names the contract that refused, with the node's words as a detail", () => {
    const human = humanizeError(rejected(failure(PULL)), es, NOW, { scripts });
    expect(human.code).toBe("REJECTED");
    expect(human.message).toBe("La regla de cobros rechazó el movimiento. No se hizo ningún cambio.");
    expect(human.technical).toContain("ValidationTagMismatch");
    expect(human.technical).toContain(PULL);
  });

  it("says that a contract refused when it has no name for it", () => {
    const human = humanizeError(rejected(failure("7".repeat(56))), es, NOW, { scripts });
    expect(human.message).toBe(es.errors.rejectedByScript);
  });

  it("explains a transaction that arrived outside its validity", () => {
    const late = rejected(
      "ConwayUtxowFailure (UtxoFailure (OutsideValidityIntervalUTxO (ValidityInterval {invalidBefore = SNothing, invalidHereafter = SJust (SlotNo 9)}) (SlotNo 12)))",
    );
    expect(humanizeError(late, es, NOW).message).toBe(es.errors.ledger.outsideValidity);
  });

  it("explains an input that was spent meanwhile", () => {
    const spent = rejected("ConwayUtxowFailure (UtxoFailure (BadInputsUTxO (fromList [TxIn 1 2])))");
    expect(humanizeError(spent, es, NOW).message).toBe(es.errors.ledger.badInputs);
  });

  it("names a rule it has no sentence for, and never shows the raw answer as the message", () => {
    const odd = rejected("ConwayUtxowFailure (UtxoFailure (ValueNotConservedUTxO (MaryValue 1) (MaryValue 2)))");
    const human = humanizeError(odd, es, NOW);
    expect(human.message).toBe(
      "La red rechazó el movimiento (ValueNotConservedUTxO). No se hizo ningún cambio.",
    );
    expect(human.message).not.toContain("MaryValue");
    expect(human.technical).toContain("MaryValue");
  });

  it("has a sentence for every refusal, in both languages", () => {
    for (const t of [es, en]) {
      expect(describeRefusal(null, t)).toBe(t.errors.rejected);
      expect(describeRefusal({ by: "ledger", rule: null }, t)).toBe(t.errors.rejected);
      expect(
        describeRefusal({ by: "scripts", scripts: ["pullPermissions", "smartWallet"], unknown: [] }, t),
      ).toContain(`${t.errors.refusers.pullPermissions} + ${t.errors.refusers.smartWallet}`);
    }
  });

  it("tells a submission that failed from a transaction that was refused", () => {
    const unknown = new TxPlanError("SUBMIT_FAILED", "The outcome is unknown", {
      details: { reason: "unavailable", status: 503 },
      cause: new Error("socket hang up"),
    });
    expect(humanizeError(unknown, es, NOW).message).toBe(es.errors.providerUnreachable);
    const limited = new TxPlanError("SUBMIT_FAILED", "Too many requests", {
      details: { reason: "rateLimited", status: 429 },
    });
    expect(humanizeError(limited, es, NOW).message).toBe(es.errors.providerRateLimited);
  });

  it("says that a transaction expired, or was not seen yet, without calling it lost", () => {
    const hash = "ab".repeat(32);
    expect(humanizeError(new TxExpiredError(hash, NOW), es, NOW)).toEqual({
      code: "txExpired",
      message: es.errors.txExpired,
    });
    expect(humanizeError(new TxNotConfirmedError(hash, 300_000), es, NOW).message).toContain(
      "Puede entrar igual",
    );
    expect(humanizeError(new TxAbortedError(), es, NOW).quiet).toBe(true);
  });

  it("never leaves a provider's key in the detail", () => {
    const leaky = new TxPlanError("SUBMIT_FAILED", "The outcome is unknown", {
      details: { reason: "unknown" },
      cause: new Error(
        "POST https://dmtr_blockfrost1secretsecret.cardano-preprod.blockfrost-m1.demeter.run/api/v0/tx/submit failed",
      ),
    });
    const human = humanizeError(leaky, es, NOW);
    expect(human.technical).not.toContain("dmtr_blockfrost1secretsecret");
    expect(human.technical).toContain("<key>.cardano-preprod");
  });
});

describe("errorActionOf: what an error offers to do", () => {
  it("offers to add money when the account is short", () => {
    expect(errorActionOf("INSUFFICIENT_WALLET_FUNDS")).toBe("topUp");
    expect(errorActionOf("INSUFFICIENT_WALLET_ADA")).toBe("topUp");
  });

  it("offers to connect a wallet, and to try again what may pass the second time", () => {
    expect(errorActionOf("gate:connect")).toBe("connect");
    expect(errorActionOf("NETWORK_MISMATCH")).toBe("connect");
    for (const code of ["providerUnreachable", "SUBMIT_FAILED", "txExpired", "unknown"]) {
      expect(errorActionOf(code), code).toBe("retry");
    }
  });

  it("offers nothing for a refusal that would come again, or a confirmation declined", () => {
    for (const code of ["TERMS_MISMATCH", "PERIOD_ALREADY_CHARGED", "REJECTED", "SIGN_DECLINED", "txNotConfirmed"]) {
      expect(errorActionOf(code), code).toBeNull();
    }
  });

  it("has words for every action, in both languages", () => {
    for (const t of [es, en]) {
      for (const action of ["topUp", "connect", "retry"] as const) expect(t.errorActions[action].length).toBeGreaterThan(3);
    }
  });
});
