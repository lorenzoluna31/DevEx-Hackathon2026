// Errors the OneSign builders raise before a transaction is built, each with a
// code a frontend can branch on and a message a person can read.

export type OneSignErrorCode =
  /** No on-chain blueprint was bundled into this build. */
  | "BLUEPRINT_MISSING"
  /** A wallet or Settings UTxO is not on chain, or does not look as expected. */
  | "ACCOUNT_NOT_FOUND"
  | "UNEXPECTED_DATUM"
  /** A delegate's stake credential was registered before the wallet (L2). */
  | "CREDENTIAL_ALREADY_REGISTERED"
  /** The payer has nothing to seed a one-shot mint with. */
  | "NO_SEED_UTXO"
  /** A permission that `pull_permissions` would refuse to add. */
  | "INVALID_PERMISSION"
  /** The wallet lacks the ADA its larger datum needs, or the funds to pay out. */
  | "INSUFFICIENT_WALLET_ADA"
  | "INSUFFICIENT_WALLET_FUNDS"
  /** There is no such permission. */
  | "NO_PERMISSION"
  /**
   * The permission of the puller is not the one the merchant sold: its payee,
   * asset, amount or period differs from what the charge expects (OS-02).
   */
  | "TERMS_MISMATCH"
  /** A charge that cannot be made now. */
  | "PERMISSION_NOT_STARTED"
  | "PERMISSION_ENDED"
  | "PERIOD_ALREADY_CHARGED"
  | "PERIOD_ENDING"
  | "NOT_A_MEMBER"
  /** A Settings change that cannot be proposed or applied now. */
  | "MEMBERS_UNCHANGED"
  | "NO_PENDING_CHANGE"
  | "TOO_EARLY_TO_APPLY"
  /**
   * A payment to an address whose payment credential is a script: a plain
   * transfer to a Smart Wallet address can never be spent (OS-01).
   */
  | "RECIPIENT_IS_SCRIPT"
  /** The fee or collateral computed from provider parameters exceeds the safety cap. */
  | "EXCESSIVE_FEE"
  /** An argument that makes no sense, whatever the chain says. */
  | "INVALID_ARGUMENT";

export class OneSignError extends Error {
  readonly code: OneSignErrorCode;
  /** Data about the refusal, e.g. when the next charge becomes possible. */
  readonly details: Readonly<Record<string, unknown>>;

  constructor(
    code: OneSignErrorCode,
    message: string,
    details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "OneSignError";
    this.code = code;
    this.details = details;
  }
}

/** Whether `error` is a `OneSignError`, of `code` when one is given. */
export function isOneSignError(
  error: unknown,
  code?: OneSignErrorCode,
): error is OneSignError {
  return error instanceof OneSignError && (code === undefined || error.code === code);
}
