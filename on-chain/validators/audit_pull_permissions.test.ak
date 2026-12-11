//// Security audit: regression tests for `pull_permissions`.
////
//// Each test builds one attack as a synthetic transaction and asserts that the
//// validator refuses it. A test here passes while the protection works. The
//// fixtures are written from scratch, apart from the project's own tests, so
//// that a mistake in one fixture is not shared by the other.
////
//// The report these tests belong to is `docs/audit.md`; each group names the
//// section of the audit scope it answers (A.1 to A.8).

use aiken/crypto.{ScriptHash, VerificationKeyHash}
use aiken/fuzz
use aiken/interval.{Finite, Interval, IntervalBound}
use cardano/address.{
  Address, Inline, Script, VerificationKey, from_script, from_verification_key,
}
use cardano/assets.{Assets}
use cardano/certificate.{
  Certificate, DelegateBlockProduction, RegisterAndDelegateCredential,
  RegisterCredential, UnregisterCredential,
}
use cardano/transaction.{
  Datum, DatumHash, InlineDatum, Input, NoDatum, Output, OutputReference,
  Transaction, placeholder,
}
use contracts_library/settings/types.{SettingsDatum} as settings_types
use contracts_library/smart_wallet/checks
use contracts_library/smart_wallet/types.{WalletConfig,
  WalletDatum} as wallet_types
use onesign/logic
use onesign/types.{AddPermission, Permission, Pull, Revoke, WithdrawRedeemer}
use pull_permissions

// ---------------------------------------------------------------- fixtures

const owner = #"a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0"

/// A merchant: a member of the wallet, with a permission.
const merchant = #"b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0"

/// The stake key of the merchant's treasury address.
const merchant_stake =
  #"b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1"

/// Someone with no role in the wallet.
const thief = #"c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0"

/// Wallet A and its `pull_permissions`.
const wallet_a = #"1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a"

const pull_a = #"1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b"

/// Wallet A2, of another user, and its `pull_permissions`.
const wallet_a2 = #"2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a2a"

const pull_a2 = #"2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b"

const nft_name = "OneSign"

const settings_policy =
  #"5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e"

const settings_name = "settings"

const token_policy = #"70707070707070707070707070707070707070707070707070707070"

const token_name = "tUSDM"

const dust_policy = #"d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0"

const dust_name = "DUST"

const min_period = 60_000

const max_permissions = 3

const t0 = 1_900_000_000_000

const hour = 3_600_000

const amount = 20_000_000

const ref_a =
  OutputReference {
    transaction_id: #"aa00000000000000000000000000000000000000000000000000000000000000",
    output_index: 0,
  }

const ref_a2 =
  OutputReference {
    transaction_id: #"aa20000000000000000000000000000000000000000000000000000000000000",
    output_index: 3,
  }

/// The merchant's treasury: its payment key and its own stake key.
fn treasury() -> Address {
  Address {
    payment_credential: VerificationKey(merchant),
    stake_credential: Some(Inline(VerificationKey(merchant_stake))),
  }
}

/// `amount` every hour to the merchant's treasury, from `t0`.
fn plan(last_period: Int) -> Permission {
  Permission {
    puller: merchant,
    payee: treasury(),
    asset: (token_policy, token_name),
    amount,
    period_ms: hour,
    start: t0,
    end: None,
    last_period,
  }
}

/// 7 ADA, the wallet NFT, `tokens` of the charged token and 9 of another one.
fn holding(wallet: ScriptHash, tokens: Int) -> Assets {
  assets.from_lovelace(7_000_000)
    |> assets.add(wallet, nft_name, 1)
    |> assets.add(token_policy, token_name, tokens)
    |> assets.add(dust_policy, dust_name, 9)
}

fn wallet_output(
  wallet: ScriptHash,
  pull: ScriptHash,
  state: Data,
  value: Assets,
) -> Output {
  Output {
    address: from_script(wallet),
    value,
    datum: InlineDatum(
      WalletDatum { spenders: [Pair(pull, state)], depositors: [] },
    ),
    reference_script: None,
  }
}

fn tag(wallet_ref: OutputReference) -> Datum {
  let data: Data = wallet_ref
  InlineDatum(data)
}

fn pay(to: Address, tokens: Int, datum: Datum) -> Output {
  Output {
    address: to,
    value: assets.from_lovelace(1_500_000)
      |> assets.add(token_policy, token_name, tokens),
    datum,
    reference_script: None,
  }
}

fn range(lower: Int, upper: Int) -> Interval {
  Interval {
    lower_bound: IntervalBound { bound_type: Finite(lower), is_inclusive: True },
    upper_bound: IntervalBound {
      bound_type: Finite(upper),
      is_inclusive: False,
    },
  }
}

fn settings_input(members: List<VerificationKeyHash>) -> Input {
  let current: Data = WalletConfig { members, threshold: 1 }
  Input {
    output_reference: OutputReference {
      transaction_id: #"5e00000000000000000000000000000000000000000000000000000000000000",
      output_index: 0,
    },
    output: Output {
      address: from_script(settings_policy),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(settings_policy, settings_name, 1),
      datum: InlineDatum(
        SettingsDatum { current, next: None, next_apply: None },
      ),
      reference_script: None,
    },
  }
}

/// A charge of wallet A, reduced to what the tests change.
type Charge {
  state_in: List<Permission>,
  state_out: List<Permission>,
  value_in: Assets,
  value_out: Assets,
  others: List<Output>,
  signers: List<VerificationKeyHash>,
  validity: Interval,
}

/// The merchant charges period 0: the wallet goes from 100 to 80 tokens and the
/// treasury receives 20, tagged with the wallet input.
fn honest() -> Charge {
  Charge {
    state_in: [plan(-1)],
    state_out: [plan(0)],
    value_in: holding(wallet_a, 100_000_000),
    value_out: holding(wallet_a, 80_000_000),
    others: [pay(treasury(), amount, tag(ref_a))],
    signers: [merchant],
    validity: range(t0 + 1_000, t0 + 121_000),
  }
}

fn tx_of(charge: Charge) -> Transaction {
  let state_in: Data = charge.state_in
  let state_out: Data = charge.state_out
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: ref_a,
        output: wallet_output(wallet_a, pull_a, state_in, charge.value_in),
      },
    ],
    reference_inputs: [settings_input([owner, merchant])],
    outputs: [
      wallet_output(wallet_a, pull_a, state_out, charge.value_out),
      ..charge.others
    ],
    withdrawals: [Pair(Script(pull_a), 0)],
    validity_range: charge.validity,
    extra_signatories: charge.signers,
  }
}

/// The `withdraw` handler of wallet A's instance.
fn run_a(redeemer: WithdrawRedeemer, self: Transaction) -> Bool {
  pull_permissions.pull_permissions.withdraw(
    Script(wallet_a),
    nft_name,
    owner,
    settings_policy,
    settings_name,
    min_period,
    max_permissions,
    redeemer,
    Script(pull_a),
    self,
  )
}

/// The `withdraw` handler of wallet A2's instance.
fn run_a2(redeemer: WithdrawRedeemer, self: Transaction) -> Bool {
  pull_permissions.pull_permissions.withdraw(
    Script(wallet_a2),
    nft_name,
    owner,
    settings_policy,
    settings_name,
    min_period,
    max_permissions,
    redeemer,
    Script(pull_a2),
    self,
  )
}

/// What the wallet core of A requires of a `Spend`.
fn core_a(charge: Charge) -> Bool {
  let self = tx_of(charge)
  let state_in: Data = charge.state_in
  let datum = WalletDatum { spenders: [Pair(pull_a, state_in)], depositors: [] }
  and {
    checks.signed_m_of_n(self, settings_policy, settings_name),
    checks.withdrawals_invoked(datum.spenders, self.withdrawals),
    checks.validate_spend_continuation(
      datum,
      charge.value_in,
      from_script(wallet_a),
      wallet_a,
      nft_name,
      self,
    ),
  }
}

fn pull(charge: Charge) -> Bool {
  run_a(Pull { index: 0 }, tx_of(charge))
}

// The control: every rejection below departs from this accepted charge.
test audit_control_the_honest_charge_is_accepted() {
  core_a(honest())? && pull(honest())?
}

// ============================================== A.1 double satisfaction

/// One transaction charging wallet A and wallet A2, which hold the same plan
/// of the same merchant, with `payments` as its outputs to the treasury.
fn two_wallets(payments: List<Output>) -> Transaction {
  let before: Data = [plan(-1)]
  let after: Data = [plan(0)]
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: ref_a,
        output: wallet_output(
          wallet_a,
          pull_a,
          before,
          holding(wallet_a, 100_000_000),
        ),
      },
      Input {
        output_reference: ref_a2,
        output: wallet_output(
          wallet_a2,
          pull_a2,
          before,
          holding(wallet_a2, 100_000_000),
        ),
      },
    ],
    reference_inputs: [settings_input([owner, merchant])],
    outputs: [
      wallet_output(wallet_a, pull_a, after, holding(wallet_a, 80_000_000)),
      wallet_output(wallet_a2, pull_a2, after, holding(wallet_a2, 80_000_000)),
      ..payments
    ],
    withdrawals: [Pair(Script(pull_a), 0), Pair(Script(pull_a2), 0)],
    validity_range: range(t0 + 1_000, t0 + 121_000),
    extra_signatories: [merchant],
  }
}

// The control of the batch: one tagged payment per wallet, both accepted.
test audit_two_wallets_each_with_its_own_tagged_payment_pass() {
  let self = two_wallets(
    [pay(treasury(), amount, tag(ref_a)), pay(treasury(), amount, tag(ref_a2))],
  )
  run_a(Pull { index: 0 }, self)? && run_a2(Pull { index: 0 }, self)?
}

// Both wallets lose 20 and a single output of 20 reaches the treasury: the
// merchant keeps the other 20. Wallet A finds its payment; wallet A2 does not,
// so the transaction as a whole is refused.
test audit_two_wallets_cannot_share_one_payment() {
  let self = two_wallets([pay(treasury(), amount, tag(ref_a))])
  run_a(Pull { index: 0 }, self)? && !run_a2(Pull { index: 0 }, self)
}

// The same with a single output that holds both amounts: the tag names one
// wallet input, so it still pays one charge only.
test audit_one_output_of_twice_the_amount_pays_one_wallet_only() {
  let self = two_wallets([pay(treasury(), 2 * amount, tag(ref_a))])
  run_a(Pull { index: 0 }, self)? && !run_a2(Pull { index: 0 }, self)
}

// A charge cannot ride on a deposit-shaped transaction: the continuation may
// not gain what the merchant brings.
test audit_pull_rejects_a_continuation_that_gains_tokens() fail {
  pull(Charge { ..honest(), value_out: holding(wallet_a, 130_000_000) })
}

// ======================================================== A.2 value

test audit_pull_rejects_a_continuation_that_gains_lovelace() fail {
  pull(
    Charge {
      ..honest(),
      value_out: assets.add(
        holding(wallet_a, 80_000_000),
        assets.ada_policy_id,
        assets.ada_asset_name,
        1,
      ),
    },
  )
}

// A merchant cannot use its charge to put a new token in the wallet UTxO and
// make it larger for everyone else.
test audit_pull_rejects_a_continuation_that_gains_a_new_token() fail {
  pull(
    Charge {
      ..honest(),
      value_out: assets.add(
        holding(wallet_a, 80_000_000),
        token_policy,
        "JUNK",
        1,
      ),
    },
  )
}

test audit_pull_rejects_one_unit_of_another_token_leaving() fail {
  pull(
    Charge {
      ..honest(),
      value_out: assets.add(
        holding(wallet_a, 80_000_000),
        dust_policy,
        dust_name,
        -1,
      ),
    },
  )
}

// The continuation without the NFT is not a wallet output at all.
test audit_pull_rejects_a_continuation_without_the_wallet_nft() fail {
  pull(
    Charge {
      ..honest(),
      value_out: assets.add(
        holding(wallet_a, 80_000_000),
        wallet_a,
        nft_name,
        -1,
      ),
    },
  )
}

// No partial charge: with 15 in the wallet a charge of 20 has no valid
// continuation, whatever the merchant adds to the payment from its own funds.
test audit_pull_rejects_a_charge_the_wallet_cannot_cover() fail {
  pull(
    Charge {
      ..honest(),
      value_in: holding(wallet_a, 15_000_000),
      value_out: holding(wallet_a, 0),
    },
  )
}

// The exact balance can be charged: the asset then leaves the value entirely.
test audit_control_a_charge_of_the_whole_balance_is_accepted() {
  let charge = Charge {
    ..honest(),
    value_in: holding(wallet_a, amount),
    value_out: holding(wallet_a, 0),
  }
  core_a(charge)? && pull(charge)?
}

/// A change to the lovelace, to the charged token and to the other token of
/// the continuation, each usually zero.
fn deltas() -> Fuzzer<(Int, Int, Int)> {
  let small = fuzz.either(fuzz.constant(0), fuzz.int_between(-3, 3))
  fuzz.tuple3(small, small, small)
}

// The continuation is compared whole: a charge is accepted for the exact
// expected value and for no value around it.
test audit_prop_only_the_exact_continuation_value_is_accepted(
  (lovelace, tokens, dust) via deltas(),
) {
  let exact = lovelace == 0 && tokens == 0 && dust == 0
  fuzz.label_when(exact, @"exact", @"off by a little")
  let value_out = holding(wallet_a, 80_000_000)
    |> assets.add(assets.ada_policy_id, assets.ada_asset_name, lovelace)
    |> assets.add(token_policy, token_name, tokens)
    |> assets.add(dust_policy, dust_name, dust)
  pull(Charge { ..honest(), value_out }) == exact
}

// ===================================================== A.2 the payment

// The right payment key under the thief's stake key is another address.
test audit_pull_rejects_the_payee_key_with_another_stake_key() fail {
  let franken = Address {
    payment_credential: VerificationKey(merchant),
    stake_credential: Some(Inline(VerificationKey(thief))),
  }
  pull(Charge { ..honest(), others: [pay(franken, amount, tag(ref_a))] })
}

test audit_pull_rejects_the_payee_key_without_its_stake_key() fail {
  pull(
    Charge {
      ..honest(),
      others: [pay(from_verification_key(merchant), amount, tag(ref_a))],
    },
  )
}

// The tag must be inline: its hash is not enough.
test audit_pull_rejects_a_tag_given_as_a_datum_hash() fail {
  pull(
    Charge {
      ..honest(),
      others: [
        pay(
          treasury(),
          amount,
          DatumHash(
            #"abababababababababababababababababababababababababababababababab",
          ),
        ),
      ],
    },
  )
}

// The tag is the whole reference: the right transaction with another output
// index names another UTxO.
test audit_pull_rejects_a_tag_with_another_output_index() fail {
  let other = OutputReference { ..ref_a, output_index: 1 }
  pull(Charge { ..honest(), others: [pay(treasury(), amount, tag(other))] })
}

// Two outputs that add up to the amount do not make a payment.
test audit_pull_rejects_a_payment_split_in_two_outputs() fail {
  pull(
    Charge {
      ..honest(),
      others: [
        pay(treasury(), amount / 2, tag(ref_a)),
        pay(treasury(), amount / 2, tag(ref_a)),
      ],
    },
  )
}

// ========================================================= A.3 time

// The first instant of period 1 belongs to period 1, not to period 0.
test audit_control_the_first_instant_of_period_1_charges_period_1() {
  let charge = Charge {
    ..honest(),
    state_in: [plan(0)],
    state_out: [plan(1)],
    value_in: holding(wallet_a, 80_000_000),
    value_out: holding(wallet_a, 60_000_000),
    validity: range(t0 + hour, t0 + hour + 1_000),
  }
  core_a(charge)? && pull(charge)?
}

// Period 0 was charged. One slot before period 1 opens, nothing is due yet.
test audit_pull_rejects_a_second_charge_one_slot_before_the_next_period() fail {
  pull(
    Charge {
      ..honest(),
      state_in: [plan(0)],
      state_out: [plan(1)],
      value_in: holding(wallet_a, 80_000_000),
      value_out: holding(wallet_a, 60_000_000),
      validity: range(t0 + hour - 1_000, t0 + hour),
    },
  )
}

// A range that reaches one millisecond into period 1 is in neither period.
test audit_pull_rejects_a_range_one_ms_into_the_next_period() fail {
  pull(Charge { ..honest(), validity: range(t0 + 1_000, t0 + hour + 1) })
}

// The period written to the state is the one the range lies in. Writing a
// later one would skip periods that were not paid for; writing an earlier
// one would leave this period chargeable again.
test audit_pull_rejects_recording_a_later_period() fail {
  pull(Charge { ..honest(), state_out: [plan(7)] })
}

test audit_pull_rejects_recording_an_earlier_period() fail {
  pull(
    Charge {
      ..honest(),
      state_in: [plan(3)],
      state_out: [plan(4)],
      validity: range(t0 + 5 * hour, t0 + 5 * hour + 60_000),
    },
  )
}

/// A permission's `start`, period length and optional `end`, and a validity
/// range anywhere around them, with either kind of upper bound.
fn any_plan_and_range() -> Fuzzer<(Int, Int, Option<Int>, Int, Int, Bool)> {
  let period_ms <- fuzz.and_then(fuzz.int_between(1, 5_000))
  let end <- fuzz.and_then(fuzz.option(fuzz.int_between(t0 + 1, t0 + 20_000)))
  let lower <- fuzz.and_then(fuzz.int_between(t0 - 3_000, t0 + 20_000))
  // Narrow ranges are the ones that can fit in a period; wide ones mostly
  // cannot. Both are tried.
  let width <- fuzz.and_then(
    fuzz.either(fuzz.int_between(1, 40), fuzz.int_between(1, 6_000)),
  )
  let inclusive <- fuzz.map(fuzz.bool())
  (t0, period_ms, end, lower, lower + width, inclusive)
}

// Soundness of the period rule, on the pure function. Whenever a range is
// given a period, every instant of the range lies in that period, at or after
// `start` and before `end`. The ledger only accepts a transaction at an
// instant of its range, so the period charged is the current one.
test audit_prop_a_charged_range_lies_in_one_period_and_before_end(
  (start, period_ms, end, lower, upper, inclusive) via any_plan_and_range(),
) {
  let permission = Permission { ..plan(-1), start, period_ms, end }
  let validity = Interval {
    lower_bound: IntervalBound { bound_type: Finite(lower), is_inclusive: True },
    upper_bound: IntervalBound {
      bound_type: Finite(upper),
      is_inclusive: inclusive,
    },
  }
  // The last instant the range holds.
  let last = if inclusive {
    upper
  } else {
    upper - 1
  }
  when logic.charge_period(permission, validity) is {
    Some(period) -> {
      fuzz.label(@"charged")
      let period_start = start + period * period_ms
      let before_end = when end is {
        Some(end) -> last < end
        None -> True
      }
      and {
        period >= 0,
        lower >= start,
        period_start <= lower,
        last < period_start + period_ms,
        ( lower - start ) / period_ms == period,
        ( last - start ) / period_ms == period,
        before_end,
      }
    }
    None -> {
      fuzz.label(@"refused")
      True
    }
  }
}

// Completeness, so that the property above is not vacuous: a range that does
// lie in one period, at or after `start` and before `end`, is charged.
test audit_prop_a_range_inside_one_period_is_charged(
  (start, period_ms, end, lower, upper, inclusive) via any_plan_and_range(),
) {
  let permission = Permission { ..plan(-1), start, period_ms, end }
  let validity = Interval {
    lower_bound: IntervalBound { bound_type: Finite(lower), is_inclusive: True },
    upper_bound: IntervalBound {
      bound_type: Finite(upper),
      is_inclusive: inclusive,
    },
  }
  let last = if inclusive {
    upper
  } else {
    upper - 1
  }
  let fits = and {
    lower >= start,
    ( lower - start ) / period_ms == ( last - start ) / period_ms,
    when end is {
      Some(end) -> last < end
      None -> True
    },
  }
  fuzz.label_when(fits, @"fits", @"does not fit")
  logic.charge_period(permission, validity) != None == fits
}

// ====================================================== A.4 indices

fn owner_tx(
  state_in: List<Permission>,
  state_out: List<Permission>,
) -> Transaction {
  tx_of(
    Charge {
      state_in,
      state_out,
      value_in: holding(wallet_a, 100_000_000),
      value_out: holding(wallet_a, 100_000_000),
      others: [],
      signers: [owner],
      validity: range(t0, t0 + 180_000),
    },
  )
}

fn plan_of(puller: VerificationKeyHash) -> Permission {
  Permission { ..plan(-1), puller }
}

test audit_control_the_owner_revokes_the_second_of_two() {
  run_a(Revoke { index: 1 }, owner_tx([plan(2), plan_of(thief)], [plan(2)]))
}

test audit_revoke_rejects_a_negative_index() fail {
  run_a(Revoke { index: -1 }, owner_tx([plan(2), plan_of(thief)], [plan(2)]))
}

// The index names one permission and the state drops the other.
test audit_revoke_rejects_dropping_the_permission_the_index_does_not_name() fail {
  run_a(Revoke { index: 0 }, owner_tx([plan(2), plan_of(thief)], [plan(2)]))
}

// The merchant points its charge at the permission of someone else: the
// signature that counts is the one of that permission's puller.
test audit_pull_rejects_the_index_of_another_puller() fail {
  let charge = Charge {
    ..honest(),
    state_in: [plan_of(thief), plan(-1)],
    state_out: [Permission { ..plan_of(thief), last_period: 0 }, plan(-1)],
  }
  pull(charge)
}

// A permission that was revoked and added again starts as never charged: the
// owner cannot be made to sign one that already carries a period.
test audit_add_permission_rejects_a_permission_that_carries_a_period() fail {
  run_a(AddPermission, owner_tx([], [plan(41)]))
}

test audit_control_the_owner_adds_a_permission() {
  run_a(AddPermission, owner_tx([], [plan(-1)]))
}

// ============================================= A.5 to A.7 publish

/// The state of a wallet that holds no permissions: the empty list.
fn empty_state() -> Data {
  let none: List<Permission> = []
  let state: Data = none
  state
}

fn publish_a(certificate: Certificate, self: Transaction) -> Bool {
  let redeemer: Data = Void
  pull_permissions.pull_permissions.publish(
    Script(wallet_a),
    nft_name,
    owner,
    settings_policy,
    settings_name,
    min_period,
    max_permissions,
    redeemer,
    certificate,
    self,
  )
}

const register =
  RegisterCredential { credential: Script(pull_a), deposit: Never }

const unregister =
  UnregisterCredential { credential: Script(pull_a), refund: Never }

/// The wallet with `pull_permissions` holding `state`.
fn with_script(state: Data) -> Output {
  wallet_output(wallet_a, pull_a, state, holding(wallet_a, 100_000_000))
}

/// The wallet once the script is out of its `spenders`.
fn without_script() -> Output {
  Output {
    ..with_script(Void),
    datum: InlineDatum(WalletDatum { spenders: [], depositors: [] }),
  }
}

fn spent(output: Output) -> Input {
  Input { output_reference: ref_a, output }
}

// The control: the owner, sole member, takes the script out of the wallet.
test audit_control_deregistration_while_leaving_the_wallet() {
  let no_permissions = empty_state()
  publish_a(
    unregister,
    Transaction {
      ..placeholder,
      inputs: [spent(with_script(no_permissions))],
      reference_inputs: [settings_input([owner])],
      outputs: [without_script()],
      certificates: [unregister],
      extra_signatories: [owner],
    },
  )
}

// A deregistration that the same transaction undoes with a new registration
// is refused. The library's reference delegates accept that pair; here it
// would be a way to run the registration again on a wallet in use.
test audit_deregistration_followed_by_a_registration_is_refused() fail {
  let no_permissions = empty_state()
  publish_a(
    unregister,
    Transaction {
      ..placeholder,
      inputs: [spent(with_script(no_permissions))],
      reference_inputs: [settings_input([owner])],
      outputs: [with_script(no_permissions)],
      certificates: [unregister, register],
      extra_signatories: [owner],
    },
  )
}

// Reading the wallet UTxO as a reference input is not spending it: the
// script is not leaving any wallet, so anyone could send this transaction.
test audit_deregistration_rejects_the_wallet_as_a_reference_input() fail {
  let no_permissions = empty_state()
  publish_a(
    unregister,
    Transaction {
      ..placeholder,
      reference_inputs: [
        settings_input([owner]),
        spent(with_script(no_permissions)),
      ],
      outputs: [],
      certificates: [unregister],
      extra_signatories: [thief],
    },
  )
}

// A UTxO that only looks like the Settings (same token name, another policy,
// the owner as its sole member) is not the Settings.
test audit_deregistration_rejects_a_forged_settings() fail {
  let forged_policy = #"f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0"
  let current: Data = WalletConfig { members: [owner], threshold: 1 }
  let forged = Input {
    output_reference: OutputReference {
      transaction_id: #"f000000000000000000000000000000000000000000000000000000000000000",
      output_index: 0,
    },
    output: Output {
      address: from_script(settings_policy),
      value: assets.from_lovelace(2_000_000)
        |> assets.add(forged_policy, settings_name, 1),
      datum: InlineDatum(
        SettingsDatum { current, next: None, next_apply: None },
      ),
      reference_script: None,
    },
  }
  let no_permissions = empty_state()
  publish_a(
    unregister,
    Transaction {
      ..placeholder,
      inputs: [spent(with_script(no_permissions))],
      reference_inputs: [forged],
      outputs: [without_script()],
      certificates: [unregister],
      extra_signatories: [owner],
    },
  )
}

// A merchant that is still a member stops the deregistration even when the
// owner signs: the rule does not depend on who sends the transaction.
test audit_deregistration_rejects_a_member_besides_the_owner() fail {
  let no_permissions = empty_state()
  publish_a(
    unregister,
    Transaction {
      ..placeholder,
      inputs: [spent(with_script(no_permissions))],
      reference_inputs: [settings_input([owner, merchant])],
      outputs: [without_script()],
      certificates: [unregister],
      extra_signatories: [owner],
    },
  )
}

// The script approves a plain registration only. A registration that also
// delegates the credential is another certificate, and is refused.
test audit_publish_rejects_a_registration_that_also_delegates() {
  let no_permissions = empty_state()
  let certificate = RegisterAndDelegateCredential {
    credential: Script(pull_a),
    delegate: DelegateBlockProduction {
      stake_pool: #"99999999999999999999999999999999999999999999999999999999",
    },
    deposit: 2_000_000,
  }
  !publish_a(
    certificate,
    Transaction {
      ..placeholder,
      outputs: [with_script(no_permissions)],
      certificates: [certificate],
      extra_signatories: [owner],
    },
  )
}

// The initial state is the empty list. An empty map, the stateless marker of
// the library's own delegates, and a list that is not of permissions are not.
test audit_registration_rejects_an_empty_map_as_the_state() fail {
  let empty_map: Pairs<Int, Int> = []
  let state: Data = empty_map
  publish_a(
    register,
    Transaction {
      ..placeholder,
      outputs: [with_script(state)],
      certificates: [register],
    },
  )
}

test audit_registration_rejects_the_stateless_marker_as_the_state() fail {
  let state: Data = 0
  publish_a(
    register,
    Transaction {
      ..placeholder,
      outputs: [with_script(state)],
      certificates: [register],
    },
  )
}

test audit_control_registration_with_the_empty_list() {
  let no_permissions = empty_state()
  publish_a(
    register,
    Transaction {
      ..placeholder,
      outputs: [with_script(no_permissions)],
      certificates: [register],
    },
  )
}

// =========================================== A.7 another instance

// The instance of wallet A2 finds nothing of its own in a transaction of
// wallet A: a charge approved for one wallet says nothing about another.
test audit_the_instance_of_another_wallet_rejects_this_charge() fail {
  run_a2(Pull { index: 0 }, tx_of(honest()))
}

// An output at the wallet's address that does not hold the NFT is not the
// wallet: its datum is never read as the state.
test audit_pull_ignores_a_lookalike_output_without_the_nft() fail {
  let forged_state: Data = [plan(0)]
  let lookalike = wallet_output(
    wallet_a,
    pull_a,
    forged_state,
    assets.from_lovelace(2_000_000),
  )
  let stale: Data = [plan(-1)]
  // The real continuation leaves the charge unrecorded; the lookalike output
  // carries the state a charge should leave.
  let self = Transaction {
    ..tx_of(honest()),
    outputs: [
      lookalike,
      wallet_output(wallet_a, pull_a, stale, holding(wallet_a, 80_000_000)),
      pay(treasury(), amount, tag(ref_a)),
    ],
  }
  run_a(Pull { index: 0 }, self)
}

// NoDatum on the payment, for completeness of the payment group.
test audit_pull_rejects_a_payment_without_a_tag() fail {
  pull(Charge { ..honest(), others: [pay(treasury(), amount, NoDatum)] })
}
