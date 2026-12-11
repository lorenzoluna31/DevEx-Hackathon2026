//// Tests of the `pull_permissions` validator on synthetic transactions.
////
//// Each group starts from a transaction the validator accepts
//// (`charge_period_0`, `subscribe_to_b`, `revoke_b`, `pay_third_party`,
//// `removal`). Every rejection test changes one detail of that transaction
//// and nothing else, so the detail named by the test is what gets rejected.
////
//// The transactions that must pass are also run through the Smart Wallet's
//// own `Spend` checks (`wallet_core_accepts`), to make sure they are spends
//// the wallet itself would allow.

use aiken/crypto.{ScriptHash, VerificationKeyHash}
use aiken/fuzz
use aiken/interval.{
  Finite, Interval, IntervalBound, IntervalBoundType, NegativeInfinity,
  PositiveInfinity,
}
use cardano/address.{Script, from_script, from_verification_key}
use cardano/assets.{Assets}
use cardano/certificate.{
  AlwaysAbstain, Certificate, DelegateCredential, DelegateVote,
  RegisterCredential, UnregisterCredential,
}
use cardano/transaction.{
  Datum, InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
  placeholder,
}
use contracts_library/settings/types.{SettingsDatum} as settings_types
use contracts_library/smart_wallet/checks
use contracts_library/smart_wallet/types.{WalletConfig,
  WalletDatum} as wallet_types
use onesign/types.{
  AddPermission, OwnerSpend, Permission, Pull, Revoke, WithdrawRedeemer,
}
use pull_permissions

// ------------------------------------------------------------------ actors

/// The user who owns the wallet.
const owner = #"01010101010101010101010101010101010101010101010101010101"

/// Merchant B, a member of the wallet with a plan.
const merchant_b = #"02020202020202020202020202020202020202020202020202020202"

/// Merchant C, another member of the wallet.
const merchant_c = #"03030303030303030303030303030303030303030303030303030303"

/// Merchant D, who would be one permission too many.
const merchant_d = #"04040404040404040404040404040404040404040404040404040404"

/// Someone the owner pays by hand.
const third_party = #"05050505050505050505050505050505050505050505050505050505"

// ----------------------------------------------------------------- scripts

const wallet_hash = #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

const wallet_token = "wallet"

/// The hash of `pull_permissions` itself.
const own_hash = #"b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2"

const settings_policy =
  #"c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3"

const settings_token = "settings"

const tusdm_policy = #"d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4"

const tusdm_name = "tUSDM"

const other_policy = #"e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5"

const other_name = "OTHER"

const min_period = 60_000

const max_permissions = 2

// -------------------------------------------------------------------- time

/// Start of period 0 of every plan.
const start = 1_800_000_000_000

const five_minutes = 300_000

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

// ------------------------------------------------------------- permissions

/// Merchant B's plan: 20 tUSDM every 5 minutes, last charged in `last_period`.
fn plan_b(last_period: Int) -> Permission {
  Permission {
    puller: merchant_b,
    payee: from_verification_key(merchant_b),
    asset: (tusdm_policy, tusdm_name),
    amount: 20_000_000,
    period_ms: five_minutes,
    start,
    end: None,
    last_period,
  }
}

/// Merchant C's plan: 5 tUSDM every 5 minutes, last charged in `last_period`.
fn plan_c(last_period: Int) -> Permission {
  Permission {
    ..plan_b(last_period),
    puller: merchant_c,
    payee: from_verification_key(merchant_c),
    amount: 5_000_000,
  }
}

// ------------------------------------------------------------------- utxos

const wallet_ref =
  OutputReference {
    transaction_id: #"1111111111111111111111111111111111111111111111111111111111111111",
    output_index: 0,
  }

/// The UTxO of some other wallet.
const another_wallet_ref =
  OutputReference {
    transaction_id: #"2222222222222222222222222222222222222222222222222222222222222222",
    output_index: 0,
  }

/// What the wallet holds: 10 ADA, its NFT, `tusdm` and 5 of another token.
fn wallet_holding(tusdm: Int) -> Assets {
  assets.from_lovelace(10_000_000)
    |> assets.add(wallet_hash, wallet_token, 1)
    |> assets.add(tusdm_policy, tusdm_name, tusdm)
    |> assets.add(other_policy, other_name, 5)
}

/// The wallet UTxO, with `pull_permissions` as its only spender.
fn wallet_utxo(state: List<Permission>, value: Assets) -> Output {
  let own_data: Data = state
  Output {
    address: from_script(wallet_hash),
    value,
    datum: InlineDatum(
      WalletDatum { spenders: [Pair(own_hash, own_data)], depositors: [] },
    ),
    reference_script: None,
  }
}

/// A key-locked input that pays the fee, so the wallet never has to.
fn fee_input() -> Input {
  Input {
    output_reference: OutputReference {
      transaction_id: #"3333333333333333333333333333333333333333333333333333333333333333",
      output_index: 1,
    },
    output: Output {
      address: from_verification_key(merchant_b),
      value: assets.from_lovelace(5_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

/// The inline datum that ties a payment to the wallet UTxO it charges.
fn charge_of(wallet: OutputReference) -> Datum {
  let tag: Data = wallet
  InlineDatum(tag)
}

/// An output of `tusdm` and 2 ADA to a key address.
fn payment(to: VerificationKeyHash, tusdm: Int, datum: Datum) -> Output {
  Output {
    address: from_verification_key(to),
    value: assets.from_lovelace(2_000_000)
      |> assets.add(tusdm_policy, tusdm_name, tusdm),
    datum,
    reference_script: None,
  }
}

/// The wallet's Settings UTxO: `members` with threshold 1, and the members of
/// a change that was proposed but not applied yet, if any.
fn settings_utxo(
  members: List<VerificationKeyHash>,
  proposed: Option<List<VerificationKeyHash>>,
) -> Input {
  let current: Data = WalletConfig { members, threshold: 1 }
  let (next, next_apply) = when proposed is {
    Some(next_members) -> {
      let config: Data = WalletConfig { members: next_members, threshold: 1 }
      (Some(config), Some(start + 60_000))
    }
    None -> (None, None)
  }
  Input {
    output_reference: OutputReference {
      transaction_id: #"4444444444444444444444444444444444444444444444444444444444444444",
      output_index: 0,
    },
    output: Output {
      address: from_script(settings_policy),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(settings_policy, settings_token, 1),
      datum: InlineDatum(SettingsDatum { current, next, next_apply }),
      reference_script: None,
    },
  }
}

// --------------------------------------------------------------- scenarios

/// A wallet `Spend`, reduced to what a test may want to change.
type Scenario {
  /// The permissions in the wallet input.
  state_in: List<Permission>,
  /// The permissions in the wallet output.
  state_out: List<Permission>,
  /// The value of the wallet input.
  value_in: Assets,
  /// The value of the wallet output.
  value_out: Assets,
  /// Every output other than the wallet's.
  payments: List<Output>,
  signatories: List<VerificationKeyHash>,
  validity_range: Interval,
  /// Inputs besides the wallet's and the one paying the fee.
  extra_inputs: List<Input>,
}

fn transaction(scenario: Scenario) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: wallet_ref,
        output: wallet_utxo(scenario.state_in, scenario.value_in),
      },
      fee_input(),
      ..scenario.extra_inputs
    ],
    reference_inputs: [settings_utxo([owner, merchant_b, merchant_c], None)],
    outputs: [
      wallet_utxo(scenario.state_out, scenario.value_out),
      ..scenario.payments
    ],
    fee: 400_000,
    withdrawals: [Pair(Script(own_hash), 0)],
    validity_range: scenario.validity_range,
    extra_signatories: scenario.signatories,
  }
}

/// Run the `withdraw` handler of this wallet's instance.
fn withdraw(redeemer: WithdrawRedeemer, scenario: Scenario) -> Bool {
  pull_permissions.pull_permissions.withdraw(
    Script(wallet_hash),
    wallet_token,
    owner,
    settings_policy,
    settings_token,
    min_period,
    max_permissions,
    redeemer,
    Script(own_hash),
    transaction(scenario),
  )
}

/// What the Smart Wallet itself requires of a `Spend`, as its reference
/// validator does: the M-of-N floor, every spender invoked, and a valid
/// continuation.
fn wallet_core_accepts(scenario: Scenario) -> Bool {
  let self = transaction(scenario)
  let own_data: Data = scenario.state_in
  let datum = WalletDatum {
    spenders: [Pair(own_hash, own_data)],
    depositors: [],
  }
  and {
    checks.signed_m_of_n(self, settings_policy, settings_token),
    checks.withdrawals_invoked(datum.spenders, self.withdrawals),
    checks.validate_spend_continuation(
      datum,
      scenario.value_in,
      from_script(wallet_hash),
      wallet_hash,
      wallet_token,
      self,
    ),
  }
}

/// Accepted by the wallet and by `pull_permissions`.
fn accepted(redeemer: WithdrawRedeemer, scenario: Scenario) -> Bool {
  wallet_core_accepts(scenario)? && withdraw(redeemer, scenario)?
}

// ==================================================================== Pull

/// Merchant B charges period 0 of its plan. The owner signs nothing, and the
/// wallet goes from 100 to 80 tUSDM.
fn charge_period_0() -> Scenario {
  Scenario {
    state_in: [plan_b(-1)],
    state_out: [plan_b(0)],
    value_in: wallet_holding(100_000_000),
    value_out: wallet_holding(80_000_000),
    payments: [payment(merchant_b, 20_000_000, charge_of(wallet_ref))],
    signatories: [merchant_b],
    validity_range: range(start + 10_000, start + 70_000),
    extra_inputs: [],
  }
}

/// The same charge, one period later.
fn charge_period_1() -> Scenario {
  Scenario {
    ..charge_period_0(),
    state_in: [plan_b(0)],
    state_out: [plan_b(1)],
    value_in: wallet_holding(80_000_000),
    value_out: wallet_holding(60_000_000),
    validity_range: range(
      start + five_minutes + 10_000,
      start + five_minutes + 70_000,
    ),
  }
}

test pull_charges_period_0() {
  accepted(Pull { index: 0 }, charge_period_0())
}

test pull_charges_period_1_after_period_0() {
  accepted(Pull { index: 0 }, charge_period_1())
}

// Periods 1 to 4 were never charged. The charge of period 5 still takes one
// `amount`: missed periods do not accumulate.
test pull_after_missed_periods_charges_a_single_amount() {
  accepted(
    Pull { index: 0 },
    Scenario {
      ..charge_period_1(),
      state_out: [plan_b(5)],
      validity_range: range(
        start + 5 * five_minutes,
        start + 5 * five_minutes + 60_000,
      ),
    },
  )
}

test pull_by_merchant_c_leaves_the_plan_of_merchant_b_alone() {
  accepted(
    Pull { index: 1 },
    Scenario {
      ..charge_period_0(),
      state_in: [plan_b(0), plan_c(-1)],
      state_out: [plan_b(0), plan_c(0)],
      value_out: wallet_holding(95_000_000),
      payments: [payment(merchant_c, 5_000_000, charge_of(wallet_ref))],
      signatories: [merchant_c],
    },
  )
}

test pull_may_pay_the_payee_more_than_the_amount() {
  accepted(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      payments: [payment(merchant_b, 23_000_000, charge_of(wallet_ref))],
    },
  )
}

// ---- once per period, and only the amount

test pull_rejects_a_second_charge_in_the_same_period() fail {
  // Period 0 is already recorded as charged.
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      state_in: [plan_b(0)],
      value_in: wallet_holding(80_000_000),
      value_out: wallet_holding(60_000_000),
    },
  )
}

test pull_rejects_a_period_before_the_last_one_charged() fail {
  withdraw(
    Pull { index: 0 },
    Scenario { ..charge_period_1(), state_in: [plan_b(3)] },
  )
}

test pull_rejects_more_than_the_amount() fail {
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      value_out: wallet_holding(75_000_000),
      payments: [payment(merchant_b, 25_000_000, charge_of(wallet_ref))],
    },
  )
}

// The wallet gives 15 and the merchant tops the payment up to 20. A charge is
// the exact amount or nothing.
test pull_rejects_less_than_the_amount() fail {
  withdraw(
    Pull { index: 0 },
    Scenario { ..charge_period_0(), value_out: wallet_holding(85_000_000) },
  )
}

// ---- nothing else leaves the wallet

test pull_rejects_a_continuation_that_loses_lovelace() fail {
  // 1 ADA short: the merchant made the wallet pay the fee.
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      value_out: assets.add(
        wallet_holding(80_000_000),
        assets.ada_policy_id,
        assets.ada_asset_name,
        -1_000_000,
      ),
    },
  )
}

test pull_rejects_a_continuation_that_loses_another_token() fail {
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      value_out: assets.add(
        wallet_holding(80_000_000),
        other_policy,
        other_name,
        -1,
      ),
    },
  )
}

// ---- the payment

// The wallet gives the full amount, but only part of it reaches the payee.
test pull_rejects_a_payment_below_the_amount() fail {
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      payments: [
        payment(merchant_b, 15_000_000, charge_of(wallet_ref)),
        payment(merchant_c, 5_000_000, NoDatum),
      ],
    },
  )
}

test pull_rejects_a_payment_to_another_address() fail {
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      payments: [payment(merchant_c, 20_000_000, charge_of(wallet_ref))],
    },
  )
}

test pull_rejects_a_payment_without_a_datum() fail {
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      payments: [payment(merchant_b, 20_000_000, NoDatum)],
    },
  )
}

// Double satisfaction: this output already pays the charge of another wallet.
test pull_rejects_a_payment_tagged_with_another_wallet() fail {
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      payments: [payment(merchant_b, 20_000_000, charge_of(another_wallet_ref))],
    },
  )
}

test pull_rejects_two_wallet_inputs() fail {
  let scenario = charge_period_0()
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..scenario,
      extra_inputs: [
        Input {
          output_reference: another_wallet_ref,
          output: wallet_utxo(scenario.state_in, scenario.value_in),
        },
      ],
    },
  )
}

test pull_rejects_two_wallet_outputs() fail {
  let scenario = charge_period_0()
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..scenario,
      payments: [
        wallet_utxo(scenario.state_out, scenario.value_out),
        ..scenario.payments
      ],
    },
  )
}

// ---- time

test pull_rejects_a_range_across_two_periods() fail {
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      validity_range: range(
        start + five_minutes - 30_000,
        start + five_minutes + 30_000,
      ),
    },
  )
}

test pull_rejects_a_range_without_a_lower_bound() fail {
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      validity_range: bounds(NegativeInfinity, Finite(start + 70_000), False),
    },
  )
}

test pull_rejects_a_range_without_an_upper_bound() fail {
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      validity_range: bounds(Finite(start + 10_000), PositiveInfinity, False),
    },
  )
}

test pull_rejects_a_range_that_begins_before_start() fail {
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      validity_range: range(start - 1_000, start + 59_000),
    },
  )
}

/// `charge_period_0` on a plan that ends 60 seconds after it starts, within
/// `validity_range`.
fn charge_plan_ending_after_one_minute(validity_range: Interval) -> Scenario {
  let ending = fn(last_period) {
    Permission { ..plan_b(last_period), end: Some(start + 60_000) }
  }
  Scenario {
    ..charge_period_0(),
    state_in: [ending(-1)],
    state_out: [ending(0)],
    validity_range,
  }
}

test pull_charges_a_plan_before_its_end() {
  accepted(
    Pull { index: 0 },
    charge_plan_ending_after_one_minute(range(start, start + 30_000)),
  )
}

test pull_rejects_a_range_that_passes_end() fail {
  withdraw(
    Pull { index: 0 },
    charge_plan_ending_after_one_minute(range(start, start + 60_001)),
  )
}

// Deviation D5: an exclusive upper bound may sit on the limit; an inclusive
// one must stay strictly below it.

test pull_accepts_an_exclusive_upper_bound_on_the_period_end() {
  accepted(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      validity_range: range(start + 10_000, start + five_minutes),
    },
  )
}

test pull_rejects_an_inclusive_upper_bound_on_the_period_end() fail {
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      validity_range: inclusive_range(start + 10_000, start + five_minutes),
    },
  )
}

test pull_accepts_an_exclusive_upper_bound_on_end() {
  accepted(
    Pull { index: 0 },
    charge_plan_ending_after_one_minute(range(start, start + 60_000)),
  )
}

test pull_rejects_an_inclusive_upper_bound_on_end() fail {
  withdraw(
    Pull { index: 0 },
    charge_plan_ending_after_one_minute(inclusive_range(start, start + 60_000)),
  )
}

// ---- who may charge

test pull_rejects_a_signer_who_is_not_the_puller() fail {
  withdraw(
    Pull { index: 0 },
    Scenario { ..charge_period_0(), signatories: [third_party] },
  )
}

// Merchant C is a member of the wallet, but permission 0 is merchant B's.
test pull_rejects_a_member_charging_the_permission_of_another() fail {
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      state_in: [plan_b(-1), plan_c(-1)],
      state_out: [plan_b(0), plan_c(-1)],
      signatories: [merchant_c],
    },
  )
}

test pull_rejects_an_index_beyond_the_list() fail {
  withdraw(Pull { index: 1 }, charge_period_0())
}

test pull_rejects_a_negative_index() fail {
  withdraw(Pull { index: -1 }, charge_period_0())
}

test pull_rejects_the_signature_of_the_owner() fail {
  withdraw(
    Pull { index: 0 },
    Scenario { ..charge_period_0(), signatories: [merchant_b, owner] },
  )
}

// ---- the state

test pull_rejects_raising_the_amount_of_the_permission() fail {
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      state_out: [Permission { ..plan_b(0), amount: 90_000_000 }],
    },
  )
}

test pull_rejects_redirecting_the_payee_of_the_permission() fail {
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      state_out: [
        Permission { ..plan_b(0), payee: from_verification_key(merchant_c) },
      ],
    },
  )
}

test pull_rejects_dropping_the_permission_of_another_merchant() fail {
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      state_in: [plan_b(-1), plan_c(-1)],
      state_out: [plan_b(0)],
    },
  )
}

test pull_rejects_leaving_the_state_as_it_was() fail {
  // The charge is not recorded, so it could be repeated.
  withdraw(
    Pull { index: 0 },
    Scenario { ..charge_period_0(), state_out: [plan_b(-1)] },
  )
}

// ---- properties

/// A period number and a non-empty range `[from, until)` inside one period of
/// the plan, as offsets from the start of that period.
fn range_inside_a_period() -> Fuzzer<(Int, Int, Int)> {
  let period <- fuzz.and_then(fuzz.int_between(0, 100_000))
  let from <- fuzz.and_then(fuzz.int_between(0, five_minutes - 1))
  let until <- fuzz.map(fuzz.int_between(from + 1, five_minutes))
  (period, from, until)
}

test prop_pull_accepts_any_range_inside_the_current_period(
  (period, from, until) via range_inside_a_period(),
) {
  let period_start = start + period * five_minutes
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      state_in: [plan_b(period - 1)],
      state_out: [plan_b(period)],
      validity_range: range(period_start + from, period_start + until),
    },
  )
}

fn period_not_after_the_last_charged() -> Fuzzer<(Int, Int)> {
  let last_period <- fuzz.and_then(fuzz.int_between(0, 1_000))
  let period <- fuzz.map(fuzz.int_between(0, last_period))
  (last_period, period)
}

test prop_pull_rejects_any_period_not_after_the_last_charged(
  (last_period, period) via period_not_after_the_last_charged(),
) {
  let period_start = start + period * five_minutes
  fuzz.label_when(period == last_period, @"same period", @"earlier period")
  !withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      state_in: [plan_b(last_period)],
      state_out: [plan_b(period)],
      validity_range: range(period_start, period_start + 60_000),
    },
  )
}

/// What a merchant tries to take: any quantity up to the whole balance, and
/// the permitted amount itself now and then.
fn taken() -> Fuzzer<Int> {
  fuzz.either(fuzz.int_between(0, 100_000_000), fuzz.constant(20_000_000))
}

test prop_pull_accepts_the_amount_and_no_other_quantity(taken via taken()) {
  fuzz.label_when(taken == 20_000_000, @"the amount", @"another quantity")
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      value_out: wallet_holding(100_000_000 - taken),
      payments: [payment(merchant_b, taken, charge_of(wallet_ref))],
    },
  ) == ( taken == 20_000_000 )
}

// =========================================================== AddPermission

/// The owner subscribes to merchant B's plan. Nothing leaves the wallet.
fn subscribe_to_b() -> Scenario {
  Scenario {
    state_in: [],
    state_out: [plan_b(-1)],
    value_in: wallet_holding(100_000_000),
    value_out: wallet_holding(100_000_000),
    payments: [],
    signatories: [owner],
    validity_range: range(start, start + 60_000),
    extra_inputs: [],
  }
}

/// `subscribe_to_b`, but with `permission` as the permission being added.
fn subscribe_with(permission: Permission) -> Scenario {
  Scenario { ..subscribe_to_b(), state_out: [permission] }
}

test add_permission_to_an_empty_list() {
  accepted(AddPermission, subscribe_to_b())
}

// The second permission also fills the list: `max_permissions` is 2 here.
test add_permission_appends_after_the_existing_ones() {
  accepted(
    AddPermission,
    Scenario {
      ..subscribe_to_b(),
      state_in: [plan_b(4)],
      state_out: [plan_b(4), plan_c(-1)],
    },
  )
}

test add_permission_rejects_moving_value() fail {
  withdraw(
    AddPermission,
    Scenario {
      ..subscribe_to_b(),
      value_out: wallet_holding(99_000_000),
      payments: [payment(merchant_b, 1_000_000, NoDatum)],
    },
  )
}

test add_permission_rejects_an_amount_of_zero() fail {
  withdraw(
    AddPermission,
    subscribe_with(Permission { ..plan_b(-1), amount: 0 }),
  )
}

test add_permission_rejects_a_negative_amount() fail {
  withdraw(
    AddPermission,
    subscribe_with(Permission { ..plan_b(-1), amount: -20_000_000 }),
  )
}

test add_permission_rejects_a_period_below_the_minimum() fail {
  withdraw(
    AddPermission,
    subscribe_with(Permission { ..plan_b(-1), period_ms: min_period - 1 }),
  )
}

test add_permission_rejects_a_last_period_other_than_never_charged() fail {
  withdraw(AddPermission, subscribe_with(plan_b(0)))
}

test add_permission_rejects_the_wallet_nft_as_the_asset() fail {
  withdraw(
    AddPermission,
    subscribe_with(
      Permission { ..plan_b(-1), asset: (wallet_hash, wallet_token), amount: 1 },
    ),
  )
}

test add_permission_rejects_ada_as_the_asset() fail {
  withdraw(
    AddPermission,
    subscribe_with(
      Permission {
        ..plan_b(-1),
        asset: (assets.ada_policy_id, assets.ada_asset_name),
      },
    ),
  )
}

test add_permission_rejects_the_wallet_as_the_payee() fail {
  withdraw(
    AddPermission,
    subscribe_with(Permission { ..plan_b(-1), payee: from_script(wallet_hash) }),
  )
}

test add_permission_rejects_a_puller_that_already_has_one() fail {
  withdraw(
    AddPermission,
    Scenario {
      ..subscribe_to_b(),
      state_in: [plan_b(4)],
      state_out: [plan_b(4), Permission { ..plan_b(-1), amount: 1_000_000 }],
    },
  )
}

test add_permission_rejects_exceeding_max_permissions() fail {
  withdraw(
    AddPermission,
    Scenario {
      ..subscribe_to_b(),
      state_in: [plan_b(4), plan_c(2)],
      state_out: [
        plan_b(4),
        plan_c(2),
        Permission { ..plan_b(-1), puller: merchant_d },
      ],
    },
  )
}

test add_permission_rejects_an_end_equal_to_start() fail {
  withdraw(
    AddPermission,
    subscribe_with(Permission { ..plan_b(-1), end: Some(start) }),
  )
}

test add_permission_rejects_an_end_before_start() fail {
  withdraw(
    AddPermission,
    subscribe_with(Permission { ..plan_b(-1), end: Some(start - 1) }),
  )
}

// ---- `start` is anchored to the upper bound of the validity range

test add_permission_accepts_a_start_10_minutes_before_the_upper_bound() {
  accepted(
    AddPermission,
    Scenario {
      ..subscribe_to_b(),
      validity_range: range(start + 540_000, start + 600_000),
    },
  )
}

test add_permission_rejects_a_start_more_than_10_minutes_before_the_upper_bound() fail {
  withdraw(
    AddPermission,
    Scenario {
      ..subscribe_to_b(),
      validity_range: range(start + 540_000, start + 600_001),
    },
  )
}

test add_permission_rejects_a_range_without_an_upper_bound() fail {
  withdraw(
    AddPermission,
    Scenario {
      ..subscribe_to_b(),
      validity_range: bounds(Finite(start), PositiveInfinity, False),
    },
  )
}

// The lower bound plays no part in the rule.
test add_permission_accepts_a_range_without_a_lower_bound() {
  accepted(
    AddPermission,
    Scenario {
      ..subscribe_to_b(),
      validity_range: bounds(NegativeInfinity, Finite(start + 60_000), False),
    },
  )
}

// The range begins when the plan starts, so the plan is not backdated at all
// with respect to its lower bound. It stays open for an hour, though, and the
// transaction may land at any point of it: up to 50 minutes too late.
test add_permission_rejects_an_old_start_behind_the_lower_bound() fail {
  withdraw(
    AddPermission,
    Scenario {
      ..subscribe_to_b(),
      validity_range: range(start, start + 3_600_000),
    },
  )
}

test add_permission_rejects_a_missing_owner_signature() fail {
  withdraw(
    AddPermission,
    Scenario { ..subscribe_to_b(), signatories: [merchant_b] },
  )
}

test add_permission_rejects_inserting_before_the_existing_ones() fail {
  withdraw(
    AddPermission,
    Scenario {
      ..subscribe_to_b(),
      state_in: [plan_b(4)],
      state_out: [plan_c(-1), plan_b(4)],
    },
  )
}

test add_permission_rejects_rewriting_an_existing_permission() fail {
  withdraw(
    AddPermission,
    Scenario {
      ..subscribe_to_b(),
      state_in: [plan_b(4)],
      state_out: [Permission { ..plan_b(4), amount: 90_000_000 }, plan_c(-1)],
    },
  )
}

test add_permission_rejects_two_permissions_at_once() fail {
  withdraw(
    AddPermission,
    Scenario { ..subscribe_to_b(), state_out: [plan_b(-1), plan_c(-1)] },
  )
}

test add_permission_rejects_adding_nothing() fail {
  withdraw(AddPermission, Scenario { ..subscribe_to_b(), state_out: [] })
}

// ================================================================== Revoke

/// The owner revokes merchant B and keeps merchant C. Nothing leaves the
/// wallet.
fn revoke_b() -> Scenario {
  Scenario {
    state_in: [plan_b(4), plan_c(2)],
    state_out: [plan_c(2)],
    value_in: wallet_holding(100_000_000),
    value_out: wallet_holding(100_000_000),
    payments: [],
    signatories: [owner],
    validity_range: interval.everything,
    extra_inputs: [],
  }
}

test revoke_removes_the_permission() {
  accepted(Revoke { index: 0 }, revoke_b())
}

test revoke_of_the_last_permission_empties_the_list() {
  accepted(
    Revoke { index: 0 },
    Scenario { ..revoke_b(), state_in: [plan_b(4)], state_out: [] },
  )
}

test revoke_rejects_moving_value() fail {
  withdraw(
    Revoke { index: 0 },
    Scenario {
      ..revoke_b(),
      value_out: wallet_holding(99_000_000),
      payments: [payment(third_party, 1_000_000, NoDatum)],
    },
  )
}

test revoke_rejects_a_missing_owner_signature() fail {
  // Merchant C would like to be rid of merchant B.
  withdraw(
    Revoke { index: 0 },
    Scenario { ..revoke_b(), signatories: [merchant_c] },
  )
}

test revoke_rejects_an_index_beyond_the_list() fail {
  withdraw(
    Revoke { index: 2 },
    Scenario { ..revoke_b(), state_out: revoke_b().state_in },
  )
}

test revoke_rejects_removing_another_permission_than_the_indexed_one() fail {
  // The redeemer names merchant C, but merchant B is the one removed.
  withdraw(Revoke { index: 1 }, revoke_b())
}

test revoke_rejects_removing_two_permissions() fail {
  withdraw(Revoke { index: 0 }, Scenario { ..revoke_b(), state_out: [] })
}

test revoke_rejects_changing_a_permission_that_stays() fail {
  withdraw(
    Revoke { index: 0 },
    Scenario {
      ..revoke_b(),
      state_out: [Permission { ..plan_c(2), amount: 1 }],
    },
  )
}

// After the revocation only merchant C's plan is left, at index 0.
test pull_rejects_a_puller_whose_permission_was_revoked() fail {
  let after_revocation = revoke_b().state_out
  withdraw(
    Pull { index: 0 },
    Scenario {
      ..charge_period_0(),
      state_in: after_revocation,
      state_out: after_revocation,
    },
  )
}

// ============================================================== OwnerSpend

/// The owner pays 10 tUSDM to a third party. The permissions stay as they are.
fn pay_third_party() -> Scenario {
  Scenario {
    state_in: [plan_b(4)],
    state_out: [plan_b(4)],
    value_in: wallet_holding(100_000_000),
    value_out: wallet_holding(90_000_000),
    payments: [payment(third_party, 10_000_000, NoDatum)],
    signatories: [owner],
    validity_range: interval.everything,
    extra_inputs: [],
  }
}

test owner_spend_pays_a_third_party_and_keeps_the_state() {
  accepted(OwnerSpend, pay_third_party())
}

test owner_spend_rejects_a_change_of_state() fail {
  withdraw(
    OwnerSpend,
    Scenario { ..pay_third_party(), state_out: [plan_b(4), plan_c(-1)] },
  )
}

test owner_spend_rejects_a_dropped_permission() fail {
  withdraw(OwnerSpend, Scenario { ..pay_third_party(), state_out: [] })
}

/// Merchant B, a member of the wallet, pays itself as if it were the owner.
fn merchant_spends_at_will() -> Scenario {
  Scenario {
    ..pay_third_party(),
    payments: [payment(merchant_b, 10_000_000, NoDatum)],
    signatories: [merchant_b],
  }
}

test owner_spend_rejects_a_missing_owner_signature() fail {
  withdraw(OwnerSpend, merchant_spends_at_will())
}

// The wallet alone would let that spend through: a member signed, which meets
// its M-of-N floor. `pull_permissions` is what stops it.
test owner_spend_by_a_merchant_passes_the_wallet_core_alone() {
  wallet_core_accepts(merchant_spends_at_will())
}

// ================================================================= publish

/// Run the `publish` handler of this wallet's instance.
fn publish(certificate: Certificate, self: Transaction) -> Bool {
  let redeemer: Data = Void
  pull_permissions.pull_permissions.publish(
    Script(wallet_hash),
    wallet_token,
    owner,
    settings_policy,
    settings_token,
    min_period,
    max_permissions,
    redeemer,
    certificate,
    self,
  )
}

// ---- registration

/// The transaction that puts the script in the wallet, as seen by `publish`:
/// the wallet output lists it with `state`.
fn register(state: List<Permission>) -> Bool {
  let certificate = RegisterCredential {
    credential: Script(own_hash),
    deposit: Never,
  }
  publish(
    certificate,
    Transaction {
      ..placeholder,
      outputs: [wallet_utxo(state, wallet_holding(0))],
      certificates: [certificate],
      extra_signatories: [owner],
    },
  )
}

test register_with_no_permissions() {
  register([])
}

test register_rejects_a_wallet_that_starts_with_a_permission() fail {
  register([plan_b(-1)])
}

test register_rejects_a_wallet_that_does_not_list_the_script() fail {
  let certificate = RegisterCredential {
    credential: Script(own_hash),
    deposit: Never,
  }
  publish(
    certificate,
    Transaction {
      ..placeholder,
      outputs: [wallet_without_the_script()],
      certificates: [certificate],
    },
  )
}

// ---- registration: a spender only (limitation L1)

/// The hash of the wallet's `owner_deposit`.
const owner_deposit_hash =
  #"f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6"

/// The wallet UTxO with `pull_permissions` as its only spender, holding no
/// permissions, and with the given `depositors`.
fn wallet_with_depositors(depositors: Pairs<ScriptHash, Data>) -> Output {
  let no_permissions: List<Permission> = []
  let own_data: Data = no_permissions
  Output {
    ..wallet_utxo([], wallet_holding(0)),
    datum: InlineDatum(
      WalletDatum { spenders: [Pair(own_hash, own_data)], depositors },
    ),
  }
}

/// The transaction that registers the script, as seen by `publish`, with
/// `outputs` as its outputs.
fn register_with_outputs(outputs: List<Output>) -> Bool {
  let certificate = RegisterCredential {
    credential: Script(own_hash),
    deposit: Never,
  }
  publish(
    certificate,
    Transaction {
      ..placeholder,
      outputs,
      certificates: [certificate],
      extra_signatories: [owner],
    },
  )
}

// The wallet as the dApp mints it: `owner_deposit` is its only depositor.
test register_in_a_wallet_with_another_depositor() {
  let marker: Data = 0
  register_with_outputs(
    [wallet_with_depositors([Pair(owner_deposit_hash, marker)])],
  )
}

test register_rejects_a_wallet_that_also_lists_the_script_as_a_depositor() fail {
  let marker: Data = 0
  register_with_outputs([wallet_with_depositors([Pair(own_hash, marker)])])
}

// Whatever `Data` the entry carries, and wherever it sits in the map.
test register_rejects_the_script_among_other_depositors() fail {
  let marker: Data = 0
  let no_permissions: List<Permission> = []
  let own_data: Data = no_permissions
  register_with_outputs(
    [
      wallet_with_depositors(
        [Pair(owner_deposit_hash, marker), Pair(own_hash, own_data)],
      ),
    ],
  )
}

// An `UpdatePermissions` that adds the script to `depositors` of a wallet
// where it is already a spender has to register it again, so this handler
// runs then too: the wallet input lists it as a spender only, the output in
// both maps.
test register_rejects_being_added_as_a_depositor_later() fail {
  let marker: Data = 0
  let certificate = RegisterCredential {
    credential: Script(own_hash),
    deposit: Never,
  }
  publish(
    certificate,
    Transaction {
      ..placeholder,
      inputs: [
        Input {
          output_reference: wallet_ref,
          output: wallet_with_depositors([Pair(owner_deposit_hash, marker)]),
        },
      ],
      outputs: [
        wallet_with_depositors(
          [Pair(owner_deposit_hash, marker), Pair(own_hash, marker)],
        ),
      ],
      certificates: [certificate],
      extra_signatories: [owner],
    },
  )
}

// An output that only looks like the wallet (no NFT) is not read.
test register_ignores_depositors_of_an_output_without_the_wallet_nft() {
  let marker: Data = 0
  let lookalike = Output {
    ..wallet_with_depositors([Pair(own_hash, marker)]),
    value: assets.from_lovelace(2_000_000),
  }
  register_with_outputs([wallet_utxo([], wallet_holding(0)), lookalike])
}

// ---- deregistration

/// The wallet UTxO once `pull_permissions` is out of its `spenders`.
fn wallet_without_the_script() -> Output {
  Output {
    ..wallet_utxo([], wallet_holding(100_000_000)),
    datum: InlineDatum(WalletDatum { spenders: [], depositors: [] }),
  }
}

/// The transaction that takes the script out of the wallet, reduced to what a
/// test may want to change.
type Removal {
  /// The wallet's Settings, as reference inputs.
  settings: List<Input>,
  inputs: List<Input>,
  outputs: List<Output>,
}

/// An `UpdatePermissions` that removes the script, once the owner is the only
/// member of the wallet. Merchant B's permission is still in the list: with
/// merchant B out of `members`, it can no longer be used.
fn removal() -> Removal {
  Removal {
    settings: [settings_utxo([owner], None)],
    inputs: [
      Input {
        output_reference: wallet_ref,
        output: wallet_utxo([plan_b(4)], wallet_holding(100_000_000)),
      },
    ],
    outputs: [wallet_without_the_script()],
  }
}

fn deregister(removal: Removal) -> Bool {
  let certificate = UnregisterCredential {
    credential: Script(own_hash),
    refund: Never,
  }
  publish(
    certificate,
    Transaction {
      ..placeholder,
      inputs: removal.inputs,
      reference_inputs: removal.settings,
      outputs: removal.outputs,
      certificates: [certificate],
      extra_signatories: [owner],
    },
  )
}

test deregister_once_the_owner_is_the_only_member() {
  deregister(removal())
}

// On `Close` there is no wallet output at all.
test deregister_when_the_wallet_closes() {
  deregister(Removal { ..removal(), outputs: [] })
}

test deregister_rejects_a_merchant_still_in_members() fail {
  deregister(
    Removal {
      ..removal(),
      settings: [settings_utxo([owner, merchant_b], None)],
    },
  )
}

test deregister_rejects_members_without_the_owner() fail {
  deregister(
    Removal { ..removal(), settings: [settings_utxo([merchant_b], None)] },
  )
}

// The proposal would bring merchant B back once applied.
test deregister_rejects_a_pending_settings_change() fail {
  deregister(
    Removal {
      ..removal(),
      settings: [settings_utxo([owner], Some([owner, merchant_b]))],
    },
  )
}

test deregister_rejects_a_missing_settings_reference() fail {
  deregister(Removal { ..removal(), settings: [] })
}

// Deviation D4: the script stays in the wallet, so this deregistration would
// only make every later spend fail.
test deregister_rejects_a_wallet_that_keeps_the_script() fail {
  let removal = removal()
  expect [wallet_input] = removal.inputs
  deregister(Removal { ..removal, outputs: [wallet_input.output] })
}

// Deviation D4: anyone could send this transaction and collect the deposit.
test deregister_rejects_a_transaction_that_does_not_spend_the_wallet() fail {
  deregister(Removal { ..removal(), inputs: [fee_input()], outputs: [] })
}

// ---- other certificates

test publish_rejects_a_delegation() {
  let certificate = DelegateCredential {
    credential: Script(own_hash),
    delegate: DelegateVote { delegate_representative: AlwaysAbstain },
  }
  !publish(
    certificate,
    Transaction { ..placeholder, certificates: [certificate] },
  )
}
