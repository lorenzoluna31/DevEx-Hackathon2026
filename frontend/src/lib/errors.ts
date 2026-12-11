import { isOneSignError } from "@off-chain/errors.js";

import type { Messages } from "@/i18n/es";

import { formatAmount, formatCountdown } from "./format";
import { AccountInputError } from "./onesign";

// Errors, in words a person can act on. The off-chain library refuses what
// cannot be done with a code (`OneSignError`); a provider and a wallet fail in
// their own ways. Whatever arrives, the screen gets one sentence that says
// what happened and what to do, in the language of the interface.

export type HumanError = {
  message: string;
  /** What kind of failure it was: the library's code, or one of this module's. */
  code: string;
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

/**
 * One sentence for whatever went wrong.
 *
 * @param now POSIX ms on the chain's clock: the errors that name a moment
 *   ("the next period starts in…") count down from it.
 */
export function humanizeError(error: unknown, t: Messages, now: number): HumanError {
  if (error instanceof AccountInputError) {
    return { message: t.accountForm.problems[error.problem], code: error.problem };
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
      default:
        return { code, message: e[code] };
    }
  }

  const provider = providerFailure(error);
  if (provider !== null) {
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

  const declined = walletDeclined(error);
  if (declined === true) return { code: "walletDeclined", message: t.errors.walletDeclined };
  if (declined === false) return { code: "walletFailed", message: t.errors.walletFailed };

  return { code: "unknown", message: t.errors.unknown };
}
