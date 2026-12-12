import {
  output,
  type OutputPart,
  type PartEntry,
  type TxBuilder,
} from "@meshsdk/core";

import {
  type Permission,
  outputReferenceToData,
  plutusJsonToData,
  pullRedeemer,
  unitOf,
  withLastPeriod,
} from "../codec.js";
import { OneSignError } from "../errors.js";
import type { AccountState, PermissionState } from "../state.js";
import { type PullWindow, requirePullWindow } from "../time.js";
import { subtractValue, type Value } from "../value.js";
import {
  buildUnsigned,
  type Payer,
  paymentKeyHash,
  requireMinAda,
  type SpendBudgets,
  type UnsignedTx,
  walletDatumOf,
  walletOutput,
  walletSpendParts,
} from "./common.js";
import { permissionOf } from "./owner.js";

// The merchant's transaction: charging the current period of its permission
// (`Pull`, `docs/design.md` section 3.3). The user signs nothing.
//
// The library has no builder for it, so the parts are written here. The
// transaction carries:
//
//   - the wallet input, spent with the library's `Spend` redeemer;
//   - the zero-lovelace withdrawal of `pull_permissions`, with `Pull { index }`;
//   - the Settings UTxO as a reference input;
//   - the merchant's signature (it is a member of the wallet, and the puller);
//   - the wallet's continuation: the same value less `amount` of the asset,
//     and the same permissions with this one's `last_period` set;
//   - the output to the `payee`, with at least `amount` of the asset and, as
//     its inline datum, the `OutputReference` of the wallet input;
//   - a validity range with both bounds finite, inside the current period.
//
// The fee, the collateral and the ADA of the payee's output come from the
// merchant's own inputs: the wallet's ADA does not move.
//
// This module has no Node-only dependencies.

/** A charge, spelled out: what `pullParts` assembles without asking why. */
export type PullParts = {
  /** The permission to charge, by its position in the list. */
  index: number;
  /** The period to record as charged. */
  period: number;
  /** The validity range, POSIX ms. */
  validFrom: number;
  validUntil: number;
  /** The key that signs. Default: the permission's puller. */
  signer?: string;
  /** See `WalletSpend.budgets`. */
  budgets?: SpendBudgets;
};

/** The parts of a charge, with the wallet's continuation set apart. */
function assemblePull(
  state: AccountState,
  pull: PullParts,
): { parts: PartEntry[]; continuation: OutputPart; remaining: Value } {
  const permission = state.permissions[pull.index];
  const json = state.permissionsJson[pull.index];
  if (permission === undefined || json === undefined) {
    throw new OneSignError("NO_PERMISSION", `The wallet holds no permission ${pull.index}`, {
      index: pull.index,
    });
  }
  const unit = unitOf(permission.asset);

  // Rule 6: the same list, with nothing but this `last_period` changed.
  const permissions = state.permissionsJson.map((entry, i) =>
    plutusJsonToData(i === pull.index ? withLastPeriod(json, pull.period) : entry),
  );
  // Rule 7: exactly `amount` of the asset less; lovelace and all else stay.
  const remaining = subtractValue(state.value, { [unit]: permission.amount });
  const continuation = walletOutput(state, remaining, walletDatumOf(state, permissions));

  const parts = [
    walletSpendParts(state, {
      redeemer: pullRedeemer(pull.index),
      signer: pull.signer ?? permission.puller,
      continuation,
      validFrom: pull.validFrom,
      validUntil: pull.validUntil,
      budgets: pull.budgets,
    }),
    // Rule 8: the payment, tagged with the wallet UTxO it was taken from, so
    // that one payment cannot stand for the charges of several wallets. Its
    // ADA is left to the build: the minimum, from the merchant's inputs.
    output({
      label: "payment",
      address: permission.payee,
      value: { [unit]: permission.amount },
      datum: {
        type: "inline",
        data: outputReferenceToData(state.walletUtxo.input),
      },
    }),
  ];
  return { parts, continuation, remaining };
}

/**
 * The parts of a charge, exactly as asked for. Nothing is checked beyond what
 * it takes to assemble them: a period that was already charged, or a range
 * outside the period, gives parts the scripts reject. `buildPull` is the
 * builder that checks first; this one is for testing those rejections.
 */
export function pullParts(state: AccountState, pull: PullParts): PartEntry[] {
  return assemblePull(state, pull).parts;
}

export type PullInput = {
  state: AccountState;
  /**
   * The merchant: pays the fee and the ADA of the payee's output, and puts up
   * the collateral.
   */
  payer: Payer;
  /**
   * Whose permission to charge: a payment key hash. Default: the key of the
   * payer's address.
   */
  puller?: string;
  /**
   * How long the transaction stays valid, in ms; it is cut short at the end
   * of the current period.
   */
  ttlMs?: number;
  /**
   * The least time, in ms, that must be left of the current period. With
   * less, the charge is refused (PERIOD_ENDING) instead of built to expire on
   * its way to a block. Default: 0.
   */
  minWindowMs?: number;
  /**
   * What the merchant sold. The owner writes every field of a permission, so
   * one naming the merchant's key may pay someone else, or in another token
   * (audit OS-02): a permission that differs in any field given here is
   * refused (TERMS_MISMATCH) before anything is built.
   */
  expected?: ExpectedTerms;
};

/** The terms a merchant expects of a permission naming its key. */
export type ExpectedTerms = Partial<Pick<Permission, "payee" | "asset" | "amount" | "periodMs">>;

/** The first field in which a permission differs from the terms expected, or null. */
export function termsMismatch(
  permission: Pick<Permission, "payee" | "asset" | "amount" | "periodMs">,
  expected: ExpectedTerms,
): keyof ExpectedTerms | null {
  if (expected.payee !== undefined && permission.payee !== expected.payee) return "payee";
  if (expected.asset !== undefined && unitOf(permission.asset) !== unitOf(expected.asset)) {
    return "asset";
  }
  if (expected.amount !== undefined && permission.amount !== expected.amount) return "amount";
  if (expected.periodMs !== undefined && permission.periodMs !== expected.periodMs) {
    return "periodMs";
  }
  return null;
}

export type PullTx = UnsignedTx &
  Omit<PullWindow, "chargeable"> & {
    /** The permission that is charged, as it was before the charge. */
    permission: PermissionState;
  };

/**
 * Build the transaction that charges the current period of the merchant's
 * permission.
 *
 * Whether the charge can be made is decided before anything is built, from
 * the state alone, and each refusal says when the next charge is possible
 * (`details.chargeableFrom`).
 *
 * @throws OneSignError NO_PERMISSION when the puller has none;
 *   TERMS_MISMATCH when it differs from `expected`;
 *   NOT_A_MEMBER while the proposal that adds it to `members` is not applied;
 *   PERIOD_ALREADY_CHARGED, PERMISSION_NOT_STARTED, PERMISSION_ENDED or
 *   PERIOD_ENDING when no charge can be made at `state.now`;
 *   INSUFFICIENT_WALLET_FUNDS when the wallet does not hold the amount
 */
export async function buildPull(builder: TxBuilder, input: PullInput): Promise<PullTx> {
  const { state } = input;
  const puller = input.puller ?? paymentKeyHash(input.payer.changeAddress);
  const permission = permissionOf(state, puller);
  const differs = input.expected === undefined ? null : termsMismatch(permission, input.expected);
  if (differs !== null) {
    throw new OneSignError(
      "TERMS_MISMATCH",
      `The permission's ${differs} is not what the merchant expects: it is not charged`,
      { field: differs },
    );
  }
  if (!permission.pullerIsMember) {
    throw new OneSignError(
      "NOT_A_MEMBER",
      "The puller is not a member of the wallet yet: the proposal that adds " +
        "it has to be applied before it can charge",
      { puller },
    );
  }
  const window = requirePullWindow(permission, state.now, builder, {
    ttlMs: input.ttlMs,
    minWindowMs: input.minWindowMs,
  });

  const { parts, continuation, remaining } = assemblePull(state, {
    index: permission.index,
    period: window.period,
    validFrom: window.validFrom,
    validUntil: window.validUntil,
  });
  // Recording the period can make the datum a byte or two larger, and the
  // wallet's ADA does not move on a charge.
  await requireMinAda(builder, continuation, remaining);

  const tx = await buildUnsigned(builder, parts, input.payer);
  return {
    ...tx,
    period: window.period,
    validFrom: window.validFrom,
    validUntil: window.validUntil,
    permission,
  };
}
