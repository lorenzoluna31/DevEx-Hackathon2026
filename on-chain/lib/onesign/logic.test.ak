//// Tests of the pure rules in `onesign/logic`.
////
//// The unit tests pin each boundary with literal values. The `prop_` tests
//// check the same rules over generated values.

use aiken/collection/list
use aiken/fuzz
use aiken/interval.{
  Finite, Interval, IntervalBound, IntervalBoundType, NegativeInfinity,
  PositiveInfinity,
}
use cardano/address.{Script, from_script, from_verification_key}
use cardano/assets
use cardano/fuzz as cardano_fuzz
use onesign/logic.{
  after_add, after_pull, after_revoke, charge_period, ends_by,
  initial_state_valid, max_backdating_ms, never_charged, new_permission_valid,
  value_after_pull,
}
use onesign/types.{Permission}

// ----------------------------------------------------------------- fixture

const wallet_hash = #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

const wallet_token = "wallet"

const tusdm_policy = #"d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4"

const tusdm_name = "tUSDM"

const other_policy = #"e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5"

const other_name = "OTHER"

const merchant = #"02020202020202020202020202020202020202020202020202020202"

const other_merchant =
  #"03030303030303030303030303030303030303030303030303030303"

/// Start of period 0 of the plan.
const start = 1_800_000_000_000

const five_minutes = 300_000

const min_period = 60_000

/// The demo plan: 20 tUSDM every 5 minutes, with no end, never charged.
fn plan() -> Permission {
  Permission {
    puller: merchant,
    payee: from_verification_key(merchant),
    asset: (tusdm_policy, tusdm_name),
    amount: 20_000_000,
    period_ms: five_minutes,
    start,
    end: None,
    last_period: never_charged,
  }
}

/// The plan as held by `puller`, last charged in `last_period`.
fn plan_of(puller: ByteArray, last_period: Int) -> Permission {
  Permission {
    ..plan(),
    puller,
    payee: from_verification_key(puller),
    last_period,
  }
}

fn bounds(
  lower: IntervalBoundType,
  upper: IntervalBoundType,
  upper_is_inclusive: Bool,
) -> Interval {
  Interval {
    lower_bound: IntervalBound { bound_type: lower, is_inclusive: True },
    upper_bound: IntervalBound {
      bound_type: upper,
      is_inclusive: upper_is_inclusive,
    },
  }
}

/// A validity range as the ledger presents it: `[lower, upper)`.
fn range(lower: Int, upper: Int) -> Interval {
  bounds(Finite(lower), Finite(upper), False)
}

/// `[lower, upper]`, with the upper bound inclusive.
fn inclusive_range(lower: Int, upper: Int) -> Interval {
  bounds(Finite(lower), Finite(upper), True)
}

// ----------------------------------------------------------- initial state

test initial_state_is_the_empty_list() {
  let no_permissions: List<Permission> = []
  let data: Data = no_permissions
  initial_state_valid(data)
}

test initial_state_cannot_hold_a_permission() {
  let data: Data = [plan()]
  !initial_state_valid(data)
}

test initial_state_is_not_the_stateless_marker() {
  let marker: Data = 0
  !initial_state_valid(marker)
}

// ------------------------------------------------------------ charge_period

test charge_period_is_0_right_at_start() {
  charge_period(plan(), range(start, start + 60_000)) == Some(0)
}

test charge_period_counts_whole_periods_since_start() {
  let lower = start + 3 * five_minutes + 1
  charge_period(plan(), range(lower, lower + 60_000)) == Some(3)
}

test charge_period_at_the_last_instant_of_period_0() {
  let period_end = start + five_minutes
  charge_period(plan(), range(period_end - 1, period_end)) == Some(0)
}

test charge_period_at_the_first_instant_of_period_1() {
  let period_end = start + five_minutes
  charge_period(plan(), range(period_end, period_end + 1)) == Some(1)
}

test charge_period_is_none_one_ms_before_start() {
  charge_period(plan(), range(start - 1, start + 60_000)) == None
}

// Floor division would place this range in period -2.
test charge_period_is_none_long_before_start() {
  let lower = start - 2 * five_minutes
  charge_period(plan(), range(lower, lower + 60_000)) == None
}

test charge_period_is_none_across_two_periods() {
  let period_end = start + five_minutes
  charge_period(plan(), range(period_end - 1_000, period_end + 1_000)) == None
}

test charge_period_is_none_without_a_lower_bound() {
  charge_period(plan(), bounds(NegativeInfinity, Finite(start + 60_000), False)) == None
}

test charge_period_is_none_without_an_upper_bound() {
  charge_period(plan(), bounds(Finite(start), PositiveInfinity, False)) == None
}

// Deviation D5: an exclusive upper bound may sit on the limit; an inclusive
// one must stay strictly below it.

test charge_period_accepts_an_exclusive_upper_bound_on_the_period_end() {
  charge_period(plan(), range(start, start + five_minutes)) == Some(0)
}

test charge_period_rejects_an_inclusive_upper_bound_on_the_period_end() {
  charge_period(plan(), inclusive_range(start, start + five_minutes)) == None
}

test charge_period_accepts_an_inclusive_upper_bound_just_inside_the_period() {
  charge_period(plan(), inclusive_range(start, start + five_minutes - 1)) == Some(
    0,
  )
}

/// The plan, ending in the middle of period 1.
fn plan_with_end() -> Permission {
  Permission { ..plan(), end: Some(start + five_minutes + 100_000) }
}

test charge_period_accepts_an_exclusive_upper_bound_on_end() {
  let period_1 = start + five_minutes
  charge_period(plan_with_end(), range(period_1, period_1 + 100_000)) == Some(1)
}

test charge_period_rejects_an_inclusive_upper_bound_on_end() {
  let period_1 = start + five_minutes
  charge_period(plan_with_end(), inclusive_range(period_1, period_1 + 100_000)) == None
}

test charge_period_is_none_when_the_range_passes_end() {
  let period_1 = start + five_minutes
  charge_period(plan_with_end(), range(period_1, period_1 + 100_001)) == None
}

test charge_period_is_none_after_end() {
  let after_end = start + five_minutes + 100_000
  charge_period(plan_with_end(), range(after_end, after_end + 1_000)) == None
}

test charge_period_before_end_is_unaffected_by_it() {
  charge_period(plan_with_end(), range(start, start + five_minutes)) == Some(0)
}

/// A period length, a period number, and a non-empty range `[from, until)`
/// inside one period, given as offsets from the start of that period.
fn range_inside_a_period() -> Fuzzer<(Int, Int, Int, Int)> {
  let period_ms <- fuzz.and_then(fuzz.int_between(1, 86_400_000))
  let period <- fuzz.and_then(fuzz.int_between(0, 100_000))
  let from <- fuzz.and_then(fuzz.int_between(0, period_ms - 1))
  let until <- fuzz.map(fuzz.int_between(from + 1, period_ms))
  (period_ms, period, from, until)
}

test prop_a_range_inside_a_period_is_charged_to_that_period(
  (period_ms, period, from, until) via range_inside_a_period(),
) {
  let permission = Permission { ..plan(), period_ms }
  let period_start = start + period * period_ms
  fuzz.label_when(period == 0, @"first period", @"later period")
  charge_period(permission, range(period_start + from, period_start + until)) == Some(
    period,
  )
}

test prop_a_range_reaching_past_its_period_is_never_charged(
  ((period_ms, period, from, _), overshoot) via fuzz.both(
    range_inside_a_period(),
    fuzz.int_between(1, 86_400_000),
  ),
) {
  let permission = Permission { ..plan(), period_ms }
  let period_start = start + period * period_ms
  charge_period(
    permission,
    range(period_start + from, period_start + period_ms + overshoot),
  ) == None
}

// Before `start`, floor division yields the periods -1, -2… A range inside one
// of them fits its bounds perfectly and must still be rejected.
test prop_a_range_inside_a_period_before_start_is_never_charged(
  (period_ms, periods_back, from, until) via range_inside_a_period(),
) {
  let permission = Permission { ..plan(), period_ms }
  let period_start = start - ( periods_back + 1 ) * period_ms
  charge_period(permission, range(period_start + from, period_start + until)) == None
}

test prop_a_range_inside_a_period_is_never_charged_past_end(
  ((period_ms, period, from, until), cut) via fuzz.both(
    range_inside_a_period(),
    fuzz.int_between(1, 86_400_000),
  ),
) {
  let period_start = start + period * period_ms
  let upper = period_start + until
  // `end` falls short of the upper bound by at least one millisecond.
  let permission = Permission { ..plan(), period_ms, end: Some(upper - cut) }
  charge_period(permission, range(period_start + from, upper)) == None
}

test prop_an_inclusive_bound_is_an_exclusive_bound_one_ms_later(
  (upper, limit) via fuzz.both(
    fuzz.int_between(-1_000, 1_000),
    fuzz.int_between(-1_000, 1_000),
  ),
) {
  fuzz.label_when(upper < limit, @"below the limit", @"at or above the limit")
  and {
    ends_by(upper, False, limit) == ( upper <= limit ),
    ends_by(upper, True, limit) == ends_by(upper + 1, False, limit),
  }
}

// ----------------------------------------------------- new_permission_valid

/// Whether `permission` may join `existing` in a transaction valid within
/// `validity_range`.
fn may_add_within(
  permission: Permission,
  existing: List<Permission>,
  validity_range: Interval,
) -> Bool {
  new_permission_valid(
    permission,
    existing,
    validity_range,
    Script(wallet_hash),
    (wallet_hash, wallet_token),
    min_period,
  )
}

/// Whether `permission` may join `existing` in a transaction as the dApp
/// builds it: valid for one minute from the start of the plan.
fn may_add(permission: Permission, existing: List<Permission>) -> Bool {
  may_add_within(permission, existing, range(start, start + 60_000))
}

/// Whether the plan may be added by a transaction valid for one minute, until
/// `upper`.
fn may_add_until(upper: Int) -> Bool {
  may_add_within(plan(), [], range(upper - 60_000, upper))
}

test new_permission_as_the_dapp_builds_it_is_valid() {
  may_add(plan(), [])
}

test new_permission_may_join_other_pullers() {
  may_add(plan(), [plan_of(other_merchant, 3)])
}

test new_permission_may_start_in_the_future() {
  may_add(Permission { ..plan(), start: start + 86_400_000 }, [])
}

// ---- `start` is anchored to the upper bound of the validity range

test new_permission_may_start_10_minutes_before_the_upper_bound() {
  may_add_until(start + max_backdating_ms)
}

test new_permission_cannot_start_earlier_than_that() {
  !may_add_until(start + max_backdating_ms + 1)
}

test new_permission_needs_a_finite_upper_bound() {
  !may_add_within(plan(), [], bounds(Finite(start), PositiveInfinity, False))
}

// The lower bound plays no part: the ledger lets it be as old as the sender
// likes.
test new_permission_needs_no_lower_bound() {
  may_add_within(
    plan(),
    [],
    bounds(NegativeInfinity, Finite(start + 60_000), False),
  )
}

// The range begins when the plan starts and stays open for an hour. Measured
// from its lower bound the plan would not be backdated at all; measured from
// its upper bound, which is the only one the present is known to precede, it
// may be 50 minutes too old.
test new_permission_cannot_hide_an_old_start_behind_the_lower_bound() {
  !may_add_within(plan(), [], range(start, start + 3_600_000))
}

// An inclusive upper bound is anchored the same way.
test new_permission_may_start_10_minutes_before_an_inclusive_upper_bound() {
  and {
    may_add_within(
      plan(),
      [],
      inclusive_range(start, start + max_backdating_ms),
    ),
    !may_add_within(
      plan(),
      [],
      inclusive_range(start, start + max_backdating_ms + 1),
    ),
  }
}

// ---- the other fields

test new_permission_may_use_the_minimum_period() {
  may_add(Permission { ..plan(), period_ms: min_period }, [])
}

test new_permission_may_end_right_after_it_starts() {
  may_add(Permission { ..plan(), end: Some(start + 1) }, [])
}

test new_permission_cannot_end_when_it_starts() {
  !may_add(Permission { ..plan(), end: Some(start) }, [])
}

test new_permission_cannot_pull_the_wallet_nft() {
  !may_add(Permission { ..plan(), asset: (wallet_hash, wallet_token) }, [])
}

test new_permission_cannot_pull_ada() {
  !may_add(
    Permission {
      ..plan(),
      asset: (assets.ada_policy_id, assets.ada_asset_name),
    },
    [],
  )
}

test new_permission_cannot_pay_the_wallet_itself() {
  !may_add(Permission { ..plan(), payee: from_script(wallet_hash) }, [])
}

test new_permission_cannot_reuse_a_puller() {
  !may_add(plan(), [plan_of(other_merchant, 3), plan_of(merchant, 0)])
}

test prop_new_permission_needs_a_positive_amount(
  amount via fuzz.int_between(-1_000_000, 1_000_000),
) {
  fuzz.label_when(amount > 0, @"positive", @"zero or negative")
  may_add(Permission { ..plan(), amount }, []) == ( amount > 0 )
}

fn periods_around_the_minimum() -> Fuzzer<Int> {
  fuzz.int_between(-min_period, 3 * min_period)
}

test prop_new_permission_needs_the_minimum_period(
  period_ms via periods_around_the_minimum(),
) {
  fuzz.label_when(period_ms >= min_period, @"long enough", @"too short")
  may_add(Permission { ..plan(), period_ms }, []) == ( period_ms >= min_period )
}

/// How long after the plan starts the transaction that adds it stops being
/// valid, around the 10-minute limit, and how long that transaction is valid
/// for.
fn backdating_and_width() -> Fuzzer<(Int, Int)> {
  fuzz.both(
    fuzz.int_between(-max_backdating_ms, 3 * max_backdating_ms),
    fuzz.int_between(1, 86_400_000),
  )
}

// The verdict follows from the upper bound alone, however far back the range
// begins.
test prop_new_permission_starts_at_most_10_minutes_before_the_upper_bound(
  (backdating, width) via backdating_and_width(),
) {
  fuzz.label_when(backdating <= max_backdating_ms, @"allowed", @"too early")
  let upper = start + backdating
  may_add_within(plan(), [], range(upper - width, upper)) == (
    backdating <= max_backdating_ms
  )
}

test prop_new_permission_ends_after_it_starts(
  lifetime via fuzz.int_between(-1_000, 1_000),
) {
  fuzz.label_when(lifetime > 0, @"ends later", @"ends at or before start")
  may_add(Permission { ..plan(), end: Some(start + lifetime) }, []) == (
    lifetime > 0
  )
}

test prop_new_permission_was_never_charged(
  last_period via fuzz.int_between(-3, 3),
) {
  may_add(Permission { ..plan(), last_period }, []) == (
    last_period == never_charged
  )
}

// ------------------------------------------------------ expected next state

test after_pull_sets_the_last_period_of_that_permission_only() {
  after_pull([plan_of(merchant, -1), plan_of(other_merchant, 4)], 1, 7) == Some(
    [plan_of(merchant, -1), plan_of(other_merchant, 7)],
  )
}

test after_pull_is_none_beyond_the_list() {
  after_pull([plan()], 1, 0) == None
}

test after_pull_is_none_for_a_negative_index() {
  after_pull([plan()], -1, 0) == None
}

test after_add_appends_at_the_end() {
  after_add([plan_of(merchant, 2)], plan_of(other_merchant, -1)) == [
    plan_of(merchant, 2),
    plan_of(other_merchant, -1),
  ]
}

test after_revoke_removes_that_permission_only() {
  after_revoke([plan_of(merchant, 2), plan_of(other_merchant, 4)], 0) == Some(
    [plan_of(other_merchant, 4)],
  )
}

test after_revoke_is_none_beyond_the_list() {
  after_revoke([plan()], 1) == None
}

test after_revoke_is_none_for_a_negative_index() {
  after_revoke([plan()], -1) == None
}

/// A permission list of 1 to 6 entries and the index of one of them.
fn state_and_index() -> Fuzzer<(List<Permission>, Int)> {
  let state <- fuzz.and_then(
    fuzz.list_between(
      fuzz.map2(
        cardano_fuzz.verification_key_hash(),
        fuzz.int_between(-1, 50),
        plan_of,
      ),
      1,
      6,
    ),
  )
  let index <- fuzz.map(fuzz.int_between(0, list.length(state) - 1))
  (state, index)
}

test prop_after_pull_changes_one_last_period_and_nothing_else(
  ((state, index), period) via fuzz.both(
    state_and_index(),
    fuzz.int_between(0, 100_000),
  ),
) {
  expect Some(charged) = list.at(state, index)
  expect Some(next) = after_pull(state, index, period)
  and {
    list.at(next, index) == Some(Permission { ..charged, last_period: period }),
    // Every other permission is where it was, as it was.
    list.take(next, index) == list.take(state, index),
    list.drop(next, index + 1) == list.drop(state, index + 1),
  }
}

test prop_after_revoke_removes_one_permission_and_keeps_the_rest(
  (state, index) via state_and_index(),
) {
  expect Some(next) = after_revoke(state, index)
  next == list.concat(list.take(state, index), list.drop(state, index + 1))
}

test prop_after_add_then_revoking_the_last_restores_the_state(
  (state, _) via state_and_index(),
) {
  after_revoke(after_add(state, plan()), list.length(state)) == Some(state)
}

test prop_an_index_beyond_the_list_is_none(
  ((state, _), beyond) via fuzz.both(state_and_index(), fuzz.int_between(0, 10)),
) {
  let index = list.length(state) + beyond
  and {
    after_pull(state, index, 0) == None,
    after_revoke(state, index) == None,
  }
}

// ------------------------------------------------------ expected next value

test value_after_pull_takes_the_amount_of_the_asset_and_nothing_else() {
  let value = assets.from_lovelace(10_000_000)
    |> assets.add(wallet_hash, wallet_token, 1)
    |> assets.add(tusdm_policy, tusdm_name, 100_000_000)
    |> assets.add(other_policy, other_name, 5)
  value_after_pull(value, plan()) == (
    assets.from_lovelace(10_000_000)
      |> assets.add(wallet_hash, wallet_token, 1)
      |> assets.add(tusdm_policy, tusdm_name, 80_000_000)
      |> assets.add(other_policy, other_name, 5)
  )
}

test value_after_pull_of_the_whole_balance_leaves_no_entry_for_the_asset() {
  let value = assets.from_lovelace(10_000_000)
    |> assets.add(tusdm_policy, tusdm_name, 20_000_000)
  value_after_pull(value, plan()) == assets.from_lovelace(10_000_000)
}

test prop_value_after_pull_moves_exactly_the_amount(
  (lovelace, balance, other, spare) via fuzz.tuple4(
    fuzz.int_between(1_000_000, 100_000_000),
    fuzz.int_between(1, 1_000_000_000),
    fuzz.int_between(1, 1_000),
    fuzz.int_between(0, 1_000_000_000),
  ),
) {
  // The wallet holds `spare` more of the asset than the charge takes.
  let before = assets.from_lovelace(lovelace)
    |> assets.add(tusdm_policy, tusdm_name, balance + spare)
    |> assets.add(other_policy, other_name, other)
  let after = value_after_pull(before, Permission { ..plan(), amount: balance })
  fuzz.label_when(spare == 0, @"whole balance", @"part of the balance")
  and {
    assets.quantity_of(after, tusdm_policy, tusdm_name) == spare,
    assets.lovelace_of(after) == lovelace,
    assets.quantity_of(after, other_policy, other_name) == other,
    // Giving the amount back restores the value exactly.
    assets.add(after, tusdm_policy, tusdm_name, balance) == before,
  }
}
