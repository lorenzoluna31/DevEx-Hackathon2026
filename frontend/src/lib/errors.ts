import { type AnyTxError, TxError } from "@meshsdk/core";

import { isOneSignError } from "@off-chain/errors.js";
import { TxNotConfirmedError } from "@off-chain/wait.js";

import type { Messages } from "@/i18n/es";

import { formatAmount, formatCountdown } from "./format";
import { ProviderBehindError } from "./landed";
import { AccountInputError, tokenOf } from "./onesign";
import { clip, errorText, nodeRefusal, type NodeRefusal, type ScriptName } from "./refusal";
import { TxAbortedError, TxExpiredError } from "./tx";

// Errors, in words a person can act on. The off-chain library refuses what
// cannot be done with a code (`OneSignError`); MeshJS says with another what
// went wrong while a transaction was built, signed or sent (`TxError`); a
// node refuses in the ledger's own vocabulary; a provider and a wallet fail in
// their own ways. Whatever arrives, the screen gets one sentence that says
// what happened and what to do, in the language of the interface, and never a
// stack. What the node or the provider wrote is kept beside it, for a detail
// that can be unfolded.

/**
 * What a person can do about an error, as a button next to it: add money to
 * the account, connect the wallet, or try the same thing again. Null when
 * there is nothing to do but read it (a refusal that would come again, a
 * confirmation the person declined).
 */
export type ErrorAction = "topUp" | "connect" | "retry";

const RETRYABLE = new Set([
  "providerUnreachable",
  "providerRateLimited",
  "providerFailed",
  "providerBehind",
  "PROVIDER_FAILED",
  "SUBMIT_FAILED",
  "UTXO_NOT_FOUND",
  "WALLET_FAILED",
  "walletFailed",
  "SIGNER_FAILED",
  "txExpired",
  "EXCESSIVE_FEE",
  "CREDENTIAL_ALREADY_REGISTERED",
  "unknown",
]);

export function errorActionOf(code: string): ErrorAction | null {
  if (code === "INSUFFICIENT_WALLET_ADA" || code === "INSUFFICIENT_WALLET_FUNDS") return "topUp";
  if (code === "gate:connect" || code === "NETWORK_MISMATCH") return "connect";
  return RETRYABLE.has(code) ? "retry" : null;
}

export type HumanError = {
  message: string;
  /** What kind of failure it was: the library's code, or one of this module's. */
  code: string;
  /** The words of whoever refused, shortened: a detail to unfold, not to read first. */
  technical?: string;
  /** Not a failure: the person changed their mind. Said without alarm. */
  quiet?: boolean;
};

/** What a sentence may need beyond the error itself. */
export type ErrorContext = {
  /** The scripts of the account at hand, by hash, to name the one that refused. */
  scripts?: ReadonlyMap<string, ScriptName>;
};

const numberOrNull = (value: unknown) => (typeof value === "number" ? value : null);

/** The time left until `instant`, or null when there is no such instant. */
function countdownTo(instant: unknown, now: number): string | null {
  const time = numberOrNull(instant);
  return time === null ? null : formatCountdown(time - now);
}

/** Lovelace as ADA with two decimals, rounded up: what is missing must cover it. */
function adaRoundedUp(lovelace: unknown, locale: string): string | null {
  if (typeof lovelace !== "bigint" || lovelace <= 0n) return null;
  const cents = (lovelace + 9_999n) / 10_000n;
  return formatAmount(cents * 10_000n, 6, { locale, minFractionDigits: 2, maxFractionDigits: 2 });
}

/**
 * What a provider's failure says. MeshJS providers throw the response as a
 * JSON string (`{ data, headers, status }`), or `{ code, message }` when no
 * response came back at all.
 */
function providerFailure(error: unknown): { status: number | null; network: boolean } | null {
  const text = error instanceof Error ? error.message : typeof error === "string" ? error : null;
  if (text === null) return null;
  if (/Network Error|ERR_NETWORK|Failed to fetch|ECONNREFUSED|ENOTFOUND|ETIMEDOUT/i.test(text)) {
    return { status: null, network: true };
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null) {
      const status = numberOrNull((parsed as Record<string, unknown>).status);
      if (status !== null) return { status, network: false };
    }
  } catch {
    // Not a provider's JSON.
  }
  return null;
}

/** Whether a CIP-30 wallet said that the person declined (APIError -3, TxSignError 2). */
function walletDeclined(error: unknown): boolean | null {
  const text =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null
        ? JSON.stringify(error)
        : typeof error === "string"
          ? error
          : "";
  if (/"code":\s*(-3|2)\b/.test(text)) return true;
  if (/\[BrowserWallet\]|"code":\s*-?\d+\s*,\s*"info"/.test(text)) return false;
  return null;
}

/** A refusal of the node, in a sentence. */
export function describeRefusal(refusal: NodeRefusal | null, t: Messages): string {
  const e = t.errors;
  if (refusal === null) return e.rejected;
  if (refusal.by === "scripts") {
    const names = refusal.scripts.map((name) => t.errors.refusers[name]);
    return names.length === 0 ? e.rejectedByScript : e.rejectedBy(names.join(" + "));
  }
  switch (refusal.rule) {
    case null:
      return e.rejected;
    case "OutsideValidityIntervalUTxO":
      return e.ledger.outsideValidity;
    case "BadInputsUTxO":
      return e.ledger.badInputs;
    case "InsufficientCollateral":
    case "NoCollateralInputs":
      return e.noCollateral;
    case "StakeKeyRegisteredDELEG":
      return e.CREDENTIAL_ALREADY_REGISTERED;
    default:
      return e.rejectedByRule(refusal.rule);
  }
}

/** What a provider's failure is called, when the error is one. */
function providerError(error: unknown, t: Messages): HumanError | null {
  const provider = providerFailure(error);
  if (provider === null) return null;
  if (provider.network) return { code: "providerUnreachable", message: t.errors.providerUnreachable };
  const status = provider.status ?? 0;
  if (status === 401 || status === 402 || status === 403) {
    return { code: "providerRejectedKey", message: t.errors.providerRejectedKey };
  }
  if (status === 418 || status === 429) {
    return { code: "providerRateLimited", message: t.errors.providerRateLimited };
  }
  return { code: "providerFailed", message: t.errors.providerFailed(status) };
}

/** An error of MeshJS: building, signing, submitting or waiting. */
function txError(raw: AnyTxError, t: Messages, context: ErrorContext): HumanError {
  const e = t.errors;
  const technical = clip(errorText(raw));
  if (TxError.is(raw, "SIGN_DECLINED")) {
    return { code: "SIGN_DECLINED", message: e.signDeclined, quiet: true };
  }
  if (TxError.is(raw, "SIGNER_FAILED")) {
    // Some wallets answer a closed prompt with an error of their own.
    return walletDeclined((raw as { cause?: unknown }).cause) === true
      ? { code: "SIGN_DECLINED", message: e.signDeclined, quiet: true }
      : { code: "SIGNER_FAILED", message: e.walletFailed, technical };
  }
  if (TxError.is(raw, "MISSING_SIGNATURES")) {
    return { code: "MISSING_SIGNATURES", message: e.missingSignatures };
  }
  if (TxError.is(raw, "REJECTED")) {
    const refusal = nodeRefusal(errorText(raw), context.scripts);
    return { code: "REJECTED", message: describeRefusal(refusal, t), technical };
  }
  if (TxError.is(raw, "SUBMIT_FAILED")) {
    const { reason } = raw.details;
    const message =
      reason === "unauthorized"
        ? e.providerRejectedKey
        : reason === "rateLimited"
          ? e.providerRateLimited
          : reason === "unavailable"
            ? e.providerUnreachable
            : e.submitFailed;
    return { code: "SUBMIT_FAILED", message, technical };
  }
  if (TxError.is(raw, "CONFIRM_TIMEOUT")) {
    return { code: "CONFIRM_TIMEOUT", message: e.txNotConfirmed };
  }
  if (TxError.is(raw, "INSUFFICIENT_FUNDS")) {
    const { unit, missing, reason } = raw.details;
    if (reason === "noUtxos") return { code: "INSUFFICIENT_FUNDS", message: e.walletEmpty };
    const token = tokenOf(unit);
    const amount =
      unit === "lovelace"
        ? adaRoundedUp(missing, t.locale)
        : formatAmount(missing, token.decimals, { locale: t.locale });
    // Said as money, as the rest of the app says it: ADA, dollars, or a token
    // the app does not know.
    const said =
      amount === null
        ? null
        : token.kind === "ada"
          ? `${amount} ADA`
          : token.kind === "unknown"
            ? `${amount} ${t.money.unknownToken}`
            : `$${amount}`;
    return { code: "INSUFFICIENT_FUNDS", message: e.walletShort(said) };
  }
  if (TxError.is(raw, "INSUFFICIENT_COLLATERAL")) {
    return { code: "INSUFFICIENT_COLLATERAL", message: e.noCollateral };
  }
  if (TxError.is(raw, "EVALUATION_FAILED")) {
    const hashes = raw.details.failures.map((failure) => (failure as { scriptHash?: string }).scriptHash);
    const names = [...new Set(hashes)]
      .map((hash) => (hash === undefined ? undefined : context.scripts?.get(hash)))
      .filter((name): name is ScriptName => name !== undefined)
      .map((name) => t.errors.refusers[name]);
    return {
      code: "EVALUATION_FAILED",
      message: names.length === 0 ? e.wouldBeRefused : e.wouldBeRefusedBy(names.join(" + ")),
      technical: clip(raw.message),
    };
  }
  if (TxError.is(raw, "NETWORK_MISMATCH")) {
    return { code: "NETWORK_MISMATCH", message: t.tx.gate.wrongNetwork };
  }
  if (TxError.is(raw, "WALLET_FAILED")) return { code: "WALLET_FAILED", message: e.walletFailed };
  if (TxError.is(raw, "UTXO_NOT_FOUND")) return { code: "UTXO_NOT_FOUND", message: e.stateChanged };
  if (TxError.is(raw, "PROVIDER_FAILED")) {
    const provider = providerError((raw as { cause?: unknown }).cause, t);
    return provider ?? { code: "PROVIDER_FAILED", message: e.providerUnreachable, technical };
  }
  return { code: (raw as { code: string }).code, message: e.buildFailed, technical };
}

/**
 * One sentence for whatever went wrong.
 *
 * @param now POSIX ms on the chain's clock: the errors that name a moment
 *   ("the next period starts in…") count down from it.
 */
export function humanizeError(
  error: unknown,
  t: Messages,
  now: number,
  context: ErrorContext = {},
): HumanError {
  if (error instanceof AccountInputError) {
    return { message: t.accountForm.problems[error.problem], code: error.problem };
  }
  if (error instanceof TxAbortedError) {
    return { message: t.errors.aborted, code: "aborted", quiet: true };
  }
  if (error instanceof TxExpiredError) {
    return { message: t.errors.txExpired, code: "txExpired" };
  }
  if (error instanceof TxNotConfirmedError) {
    return { message: t.errors.txNotConfirmed, code: "txNotConfirmed" };
  }
  if (error instanceof ProviderBehindError) {
    return { message: t.errors.providerBehind, code: "providerBehind" };
  }

  if (isOneSignError(error)) {
    const { code, details } = error;
    const e = t.errors;
    switch (code) {
      case "PERMISSION_NOT_STARTED":
      case "PERIOD_ALREADY_CHARGED":
      case "PERIOD_ENDING":
        return { code, message: e[code](countdownTo(details.chargeableFrom, now)) };
      case "TOO_EARLY_TO_APPLY":
        return { code, message: e[code](countdownTo(details.applyAfter, now)) };
      case "INSUFFICIENT_WALLET_ADA":
        return { code, message: e[code](adaRoundedUp(details.missing, t.locale)) };
      case "INVALID_PERMISSION":
        // The library says which field it refuses; its words are the detail.
        return { code, message: e[code], technical: error.message };
      default:
        return { code, message: e[code] };
    }
  }

  if (TxError.is(error)) return txError(error, t, context);

  const provider = providerError(error, t);
  if (provider !== null) return provider;

  const declined = walletDeclined(error);
  if (declined === true) return { code: "walletDeclined", message: t.errors.walletDeclined };
  if (declined === false) return { code: "walletFailed", message: t.errors.walletFailed };

  return { code: "unknown", message: t.errors.unknown };
}
