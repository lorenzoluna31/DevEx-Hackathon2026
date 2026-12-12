import {
  type Budget,
  type BuildOptions,
  type BuiltTx,
  type Data,
  deserializeAddress,
  guard,
  minCoin,
  output,
  type OutputPart,
  type PartEntry,
  type PayerSnapshotInput,
  referenceInput,
  spend,
  type TxBuilder,
  validity,
  withdrawal,
} from "@meshsdk/core";
import {
  type WalletDatum,
  walletDatumToData,
  walletSpendRedeemer,
} from "@contracts-library/meshjs";

import { OneSignError } from "../errors.js";
import type { AccountState } from "../state.js";
import { assetsOf, quantityOf, type Value } from "../value.js";

// What every OneSign transaction builder shares.
//
// A builder is a function from data to an unsigned transaction. It takes:
//
//   • a MeshJS `TxBuilder`, which carries everything that depends on the
//     network: its slot clock, its protocol parameters and cost models (read
//     through its provider, or given to it), and its script evaluator;
//   • the payer as data: an address and its UTxOs;
//   • the parameters of the operation;
//   • the state read from the chain (`AccountState`).
//
// It never sees a mnemonic or a wallet object. Signing and submitting are a
// separate layer (../sign.ts): a mnemonic wallet in Node, a CIP-30 wallet in
// a browser.
//
// This module has no Node-only dependencies.

/**
 * Who pays for a transaction and gets its change: an address (bech32 or hex)
 * and the UTxOs the build may select from, each as a provider, a Mesh wallet
 * or a CIP-30 wallet (CBOR hex) returns it.
 */
export type Payer = PayerSnapshotInput;

/** Default cap on transaction fee (5 ADA) to guard against manipulated provider params. */
export const DEFAULT_MAX_FEE_LOVELACE = 5_000_000n;

/** Default cap on collateral (10 ADA) to guard against manipulated provider params. */
export const DEFAULT_MAX_COLLATERAL_LOVELACE = 10_000_000n;

/** A built, balanced transaction that nobody has signed yet. */
export type UnsignedTx = {
  /** The unsigned transaction, in CBOR hex. */
  cbor: string;
  /** The hash of its body: its id once it is on chain. */
  txHash: string;
  /** The fee it pays, in lovelace. */
  fee: bigint;
  /** Total collateral required, in lovelace (0n when none). */
  collateral: bigint;
  /** Its size in bytes, without the signatures still to be added. */
  size: number;
  /** Total execution units of its scripts. */
  exUnits: { mem: bigint; steps: bigint };
  /** The key hashes that must sign it. */
  requiredSigners: string[];
  /**
   * The MeshJS object of the build. It keeps the witnesses it is given
   * (`sign`, `addWitnesses`) and submits the same body every time.
   */
  built: BuiltTx;
};

export type BuildLimits = {
  maxFee?: bigint;
  maxCollateral?: bigint;
};

/** Build `parts` into an unsigned transaction paid by `payer`. */
export async function buildUnsigned(
  builder: TxBuilder,
  parts: readonly PartEntry[],
  payer: Payer,
  options: Omit<BuildOptions, "payer"> & BuildLimits = {},
): Promise<UnsignedTx> {
  const {
    maxFee = DEFAULT_MAX_FEE_LOVELACE,
    maxCollateral = DEFAULT_MAX_COLLATERAL_LOVELACE,
    ...buildOptions
  } = options;
  const built = await builder.build(parts, { ...buildOptions, payer });
  const collateral = built.collateral?.total ?? 0n;
  if (built.fee > maxFee || collateral > maxCollateral) {
    throw new OneSignError(
      "EXCESSIVE_FEE",
      `Transaction fee (${built.fee} lovelace) or collateral (${collateral} lovelace) exceeds safety limit`,
      { fee: built.fee, maxFee, collateral, maxCollateral },
    );
  }
  return {
    cbor: built.tx,
    txHash: built.txHash,
    fee: built.fee,
    collateral,
    size: built.tx.length / 2,
    exUnits: built.exUnits,
    requiredSigners: [...built.signers.keyHashes],
    built,
  };
}

/** The network id of the network a builder builds for. */
export function networkIdOf(builder: TxBuilder): 0 | 1 {
  return builder.network.networkId === 1 ? 1 : 0;
}

/** The payment key hash behind an address. */
export function paymentKeyHash(address: string): string {
  const { pubKeyHash } = deserializeAddress(address);
  if (!pubKeyHash) {
    throw new OneSignError(
      "INVALID_ARGUMENT",
      `The address ${address} has no payment key`,
    );
  }
  return pubKeyHash;
}

/**
 * The wallet datum of an account with `permissions` as the state of
 * `pull_permissions`. The depositor entry is written back as it was read.
 */
export function walletDatumOf(state: AccountState, permissions: Data[]): WalletDatum {
  return {
    spenders: [
      { scriptHash: state.instance.pullPermissions.scriptHash, data: permissions },
    ],
    depositors: [
      { scriptHash: state.depositor.scriptHash, data: state.depositor.data },
    ],
  };
}

/** The output that continues the wallet, with `value` and `datum`. */
export function walletOutput(
  state: AccountState,
  value: Value,
  datum: WalletDatum,
): OutputPart {
  return output({
    label: "wallet",
    address: state.walletUtxo.output.address,
    value: assetsOf(value),
    datum: { type: "inline", data: walletDatumToData(datum) },
  });
}

/**
 * Fail unless the wallet output holds the ADA its size requires.
 *
 * A wallet `Spend` cannot add value to the wallet, so the ADA a larger datum
 * needs must already be there: it comes from a deposit.
 */
export async function requireMinAda(
  builder: TxBuilder,
  walletOut: OutputPart,
  value: Value,
): Promise<void> {
  const { params } = await builder.chain();
  const needed = minCoin(walletOut, params);
  const held = quantityOf(value, "lovelace");
  if (held < needed) {
    throw new OneSignError(
      "INSUFFICIENT_WALLET_ADA",
      `The wallet would hold ${held} lovelace and its new datum needs ${needed}. ` +
        `Deposit at least ${needed - held} lovelace first.`,
      { held, needed, missing: needed - held },
    );
  }
}

/** Execution units stated for the two scripts of a wallet spend. */
export type SpendBudgets = {
  /** Of the Smart Wallet's spend. */
  wallet: Budget;
  /** Of the `pull_permissions` withdrawal. */
  pullPermissions: Budget;
};

/** What a hand-written wallet `Spend` is made of. */
export type WalletSpend = {
  /** The withdraw redeemer of `pull_permissions`: what the spend is for. */
  redeemer: Data;
  /** The key that signs: the owner, or the merchant on a charge. */
  signer: string;
  /** The wallet output that continues the wallet. */
  continuation: OutputPart;
  /** The validity range, POSIX ms; each bound may be left open. */
  validFrom?: number;
  validUntil?: number;
  /**
   * Execution units stated by the caller. Needed only on a builder without an
   * evaluator, which takes them as they are.
   */
  budgets?: SpendBudgets;
};

/**
 * The parts of a wallet `Spend` whose `pull_permissions` redeemer is ours to
 * choose. The library's own `walletSpendParts` always sends `Constr 0 []`
 * (`OwnerSpend`) and adds a payout output without a datum, so `Pull`,
 * `AddPermission` and `Revoke` are assembled here, from the same primitives
 * and with the library's encoders:
 *
 *   - the wallet input, spent with the wallet's `Spend` redeemer;
 *   - the zero-lovelace withdrawal that runs `pull_permissions`;
 *   - the Settings UTxO as a reference input, for the wallet's M-of-N floor;
 *   - the required signer;
 *   - the wallet's continuation.
 */
export function walletSpendParts(state: AccountState, s: WalletSpend): PartEntry[] {
  const { instance } = state;
  const bounded = s.validFrom !== undefined || s.validUntil !== undefined;
  return [
    guard.pubKey({ keyHash: s.signer }),
    withdrawal.plutus({
      script: instance.pullPermissions.script,
      redeemer: { data: s.redeemer, exUnits: s.budgets?.pullPermissions },
      amount: 0n,
    }),
    bounded && validity({ from: s.validFrom, until: s.validUntil }),
    spend.plutus({
      utxo: state.walletUtxo,
      script: instance.wallet.script,
      redeemer: { data: walletSpendRedeemer(), exUnits: s.budgets?.wallet },
    }),
    referenceInput({ utxo: state.settingsUtxo }),
    s.continuation,
  ];
}
