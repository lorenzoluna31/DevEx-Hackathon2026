//// OneSign — on-chain types of the `pull_permissions` delegate.
////
//// See `docs/design.md`, sections 3.2 and 3.3.

use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Address}
use cardano/assets.{AssetName, PolicyId}

/// A point in time, in milliseconds since the Unix epoch: the unit of a
/// transaction's validity range.
pub type POSIXTime =
  Int

/// A standing authorisation: once per period, `puller` may move `amount` of
/// `asset` from the wallet to `payee`.
///
/// Periods are the half-open buckets
/// `[start + p * period_ms, start + (p + 1) * period_ms)`, for `p = 0, 1, 2…`
pub type Permission {
  /// Who may charge.
  puller: VerificationKeyHash,
  /// Where the money goes.
  payee: Address,
  /// Which token, as `(policy, name)`.
  asset: (PolicyId, AssetName),
  /// How much per period, in base units of `asset`.
  amount: Int,
  /// Length of a period.
  period_ms: Int,
  /// Start of period 0.
  start: POSIXTime,
  /// The first instant at which the permission no longer holds, if it expires.
  end: Option<POSIXTime>,
  /// The last period charged; `-1` if it has never been charged.
  last_period: Int,
}

/// Redeemer of the `withdraw` handler: what the wallet spend is for.
///
/// The order is part of the interface. `OwnerSpend` is first so that it
/// encodes as `Constr 0 []`, the redeemer ContractsLibrary's own builders send
/// to every delegated spender.
pub type WithdrawRedeemer {
  /// The owner spends from the wallet; the permissions stay as they are.
  OwnerSpend
  /// The `puller` of permission `index` charges the current period.
  Pull { index: Int }
  /// The owner appends one permission.
  AddPermission
  /// The owner removes permission `index`.
  Revoke { index: Int }
}
