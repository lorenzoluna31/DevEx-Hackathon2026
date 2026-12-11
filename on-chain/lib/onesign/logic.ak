//// OneSign — the rules of `pull_permissions` that need no transaction.
////
//// Every function here works on the permission list and a few plain values,
//// so each rule can be tested on its own. The validator in
//// `validators/pull_permissions.ak` reads the transaction and delegates to
//// them. Rule numbers refer to `docs/design.md`, section 3.3.

use aiken/collection/list
use aiken/interval.{Finite, Interval}
use cardano/address.{Credential}
use cardano/assets.{AssetName, Assets, PolicyId}
use onesign/types.{POSIXTime, Permission}

/// The `last_period` of a permission that has never been charged.
pub const never_charged: Int = -1

/// How long before the upper bound of the transaction that adds it a
/// permission may start: 10 minutes.
pub const max_backdating_ms: Int = 600_000

// ------------------------------------------------------------ initial state

/// Whether `data` is the state a wallet must store when it adds the script:
/// no permissions (`docs/design.md`, section 3.4).
pub fn initial_state_valid(data: Data) -> Bool {
  let no_permissions: List<Permission> = []
  let expected: Data = no_permissions
  data == expected
}

// ------------------------------------------------------------------ periods

/// The period a charge made within `validity_range` falls in, or `None` when
/// the range does not fit in one chargeable period (`Pull`, rule 4).
///
/// `Some(p)` means that every instant of the range lies in period `p`, at or
/// after `start` and before `end`. The ledger only accepts a transaction whose
/// range contains the current time, so `p` is then the current period: a
/// merchant can neither backdate a charge to collect a missed period nor
/// charge a future one.
///
/// Both bounds must be finite, and the range must start at or after `start`.
pub fn charge_period(
  permission: Permission,
  validity_range: Interval,
) -> Option<Int> {
  let Permission { period_ms, start, end, .. } = permission
  let Interval { lower_bound, upper_bound } = validity_range
  when (lower_bound.bound_type, upper_bound.bound_type) is {
    (Finite(lower), Finite(upper)) ->
      // Checked before dividing: integer division rounds towards negative
      // infinity, so a range that starts before `start` would otherwise land
      // in period -1, -2…
      if lower < start {
        None
      } else {
        let period = ( lower - start ) / period_ms
        let period_end = start + ( period + 1 ) * period_ms
        let within_period = ends_by(upper, upper_bound.is_inclusive, period_end)
        let within_end = when end is {
          Some(end) -> ends_by(upper, upper_bound.is_inclusive, end)
          None -> True
        }
        if within_period && within_end {
          Some(period)
        } else {
          None
        }
      }
    _ -> None
  }
}

/// Whether a range whose upper bound is `upper` holds no instant at or after
/// `limit`. An exclusive bound may sit on the limit itself; an inclusive one
/// must be strictly below it (deviation D5).
pub fn ends_by(upper: POSIXTime, is_inclusive: Bool, limit: POSIXTime) -> Bool {
  if is_inclusive {
    upper < limit
  } else {
    upper <= limit
  }
}

// ---------------------------------------------------------- new permissions

/// Whether `permission` may be appended to `existing` by a transaction valid
/// within `validity_range` (`AddPermission`, rule 3).
///
/// `wallet` is the wallet's credential and `wallet_nft` the policy and name of
/// the NFT that identifies its UTxO.
///
/// The range needs a finite upper bound, which anchors how far back the
/// permission may start. The ledger only accepts a transaction before its
/// upper bound, so `start` is at most `max_backdating_ms` in the past when the
/// permission is added. The lower bound plays no part: the ledger lets it be
/// as old as the sender likes, so it says nothing about the present.
pub fn new_permission_valid(
  permission: Permission,
  existing: List<Permission>,
  validity_range: Interval,
  wallet: Credential,
  wallet_nft: (PolicyId, AssetName),
  min_period_ms: Int,
) -> Bool {
  let  
      Permission {
        puller,
        payee,
        asset,
        amount,
        period_ms,
        start,
        end,
        last_period,
      }
    = permission
  and {
    amount > 0,
    period_ms >= min_period_ms,
    when validity_range.upper_bound.bound_type is {
      Finite(upper) -> start >= upper - max_backdating_ms
      _ -> False
    },
    when end is {
      Some(end) -> end > start
      None -> True
    },
    last_period == never_charged,
    asset != wallet_nft,
    asset.1st != assets.ada_policy_id,
    payee.payment_credential != wallet,
    !list.any(existing, fn(other) { other.puller == puller }),
  }
}

// ------------------------------------------------------ expected next state

/// The state that must follow a charge of `period` on permission `index`: the
/// same list, with nothing but that permission's `last_period` changed
/// (`Pull`, rule 6). `None` when there is no permission at `index`.
pub fn after_pull(
  state: List<Permission>,
  index: Int,
  period: Int,
) -> Option<List<Permission>> {
  when state is {
    [] -> None
    [permission, ..rest] ->
      if index == 0 {
        Some([Permission { ..permission, last_period: period }, ..rest])
      } else {
        when after_pull(rest, index - 1, period) is {
          Some(updated) -> Some([permission, ..updated])
          None -> None
        }
      }
  }
}

/// The state that must follow `AddPermission`: the same list with `permission`
/// appended at the end.
pub fn after_add(
  state: List<Permission>,
  permission: Permission,
) -> List<Permission> {
  list.concat(state, [permission])
}

/// The state that must follow `Revoke { index }`: the same list without that
/// permission. `None` when there is no permission at `index`.
pub fn after_revoke(
  state: List<Permission>,
  index: Int,
) -> Option<List<Permission>> {
  when state is {
    [] -> None
    [permission, ..rest] ->
      if index == 0 {
        Some(rest)
      } else {
        when after_revoke(rest, index - 1) is {
          Some(updated) -> Some([permission, ..updated])
          None -> None
        }
      }
  }
}

// ------------------------------------------------------ expected next value

/// The value the wallet must hold after a charge of `permission`: `amount` of
/// its asset less, and everything else, lovelace included, as it was (`Pull`,
/// rule 7).
pub fn value_after_pull(value: Assets, permission: Permission) -> Assets {
  let (policy, name) = permission.asset
  assets.add(value, policy, name, -permission.amount)
}
