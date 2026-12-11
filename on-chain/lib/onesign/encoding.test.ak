//// The CBOR of the data the off-chain code has to produce and read: the
//// permission list, the withdraw redeemers, the tag of a payment, and the
//// library's wallet datum and wallet configuration around them.
////
//// Each test pins the bytes Aiken serialises a value to. The off-chain tests
//// (`off-chain/src/codec.test.ts`) pin their encoders to the same bytes, for
//// the same values: if either side changes its layout, its own test fails.

use aiken/cbor
use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/transaction.{OutputReference}
use contracts_library/smart_wallet/types.{WalletConfig,
  WalletDatum} as wallet_types
use onesign/types.{AddPermission, OwnerSpend, Permission, Pull, Revoke}

// ----------------------------------------------------------------- fixture

const owner = #"01010101010101010101010101010101010101010101010101010101"

const merchant_b = #"02020202020202020202020202020202020202020202020202020202"

const merchant_c = #"03030303030303030303030303030303030303030303030303030303"

const stake_key = #"07070707070707070707070707070707070707070707070707070707"

const payee_script = #"a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9"

const tusdm_policy = #"d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4"

const pull_permissions_hash =
  #"b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2"

const owner_deposit_hash =
  #"f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6"

/// Merchant B's plan: 20 tUSDM every 5 minutes, paid to B's key address, with
/// no end, never charged.
fn plan_b() -> Permission {
  Permission {
    puller: merchant_b,
    payee: Address {
      payment_credential: VerificationKey(merchant_b),
      stake_credential: None,
    },
    asset: (tusdm_policy, "tUSDM"),
    amount: 20_000_000,
    period_ms: 300_000,
    start: 1_800_000_000_000,
    end: None,
    last_period: -1,
  }
}

/// Merchant C's plan: paid to a script address with a stake key, in a token
/// with an empty name, with an end, last charged in period 7.
fn plan_c() -> Permission {
  Permission {
    puller: merchant_c,
    payee: Address {
      payment_credential: Script(payee_script),
      stake_credential: Some(Inline(VerificationKey(stake_key))),
    },
    asset: (tusdm_policy, ""),
    amount: 5_000_000,
    period_ms: 60_000,
    start: 1_800_000_300_000,
    end: Some(1_900_000_000_000),
    last_period: 7,
  }
}

/// Merchant B's plan, paid to B's key address with a script stake credential,
/// last charged in period 1000.
fn plan_d() -> Permission {
  Permission {
    ..plan_b(),
    payee: Address {
      payment_credential: VerificationKey(merchant_b),
      stake_credential: Some(Inline(Script(payee_script))),
    },
    last_period: 1_000,
  }
}

// ------------------------------------------------------------------- state

// The empty state is the empty list, not an empty map.
test encoding_of_the_empty_state() {
  let no_permissions: List<Permission> = []
  cbor.serialise(no_permissions) == #"80"
}

test encoding_of_a_permission_never_charged_and_without_an_end() {
  cbor.serialise(plan_b()) == #"d8799f581c02020202020202020202020202020202020202020202020202020202d8799fd8799f581c02020202020202020202020202020202020202020202020202020202ffd87a80ff9f581cd4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d445745553444dff1a01312d001a000493e01b000001a3185c5000d87a8020ff"
}

test encoding_of_a_permission_with_an_end_and_a_script_payee() {
  cbor.serialise(plan_c()) == #"d8799f581c03030303030303030303030303030303030303030303030303030303d8799fd87a9f581ca9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9ffd8799fd8799fd8799f581c07070707070707070707070707070707070707070707070707070707ffffffff9f581cd4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d440ff1a004c4b4019ea601b000001a31860e3e0d8799f1b000001ba60d33800ff07ff"
}

test encoding_of_a_permission_with_a_script_stake_credential() {
  cbor.serialise(plan_d()) == #"d8799f581c02020202020202020202020202020202020202020202020202020202d8799fd8799f581c02020202020202020202020202020202020202020202020202020202ffd8799fd8799fd87a9f581ca9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9ffffffff9f581cd4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d445745553444dff1a01312d001a000493e01b000001a3185c5000d87a801903e8ff"
}

test encoding_of_a_state_of_one_permission() {
  cbor.serialise([plan_b()]) == #"9fd8799f581c02020202020202020202020202020202020202020202020202020202d8799fd8799f581c02020202020202020202020202020202020202020202020202020202ffd87a80ff9f581cd4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d445745553444dff1a01312d001a000493e01b000001a3185c5000d87a8020ffff"
}

test encoding_of_a_state_of_three_permissions() {
  cbor.serialise([plan_b(), plan_c(), plan_d()]) == #"9fd8799f581c02020202020202020202020202020202020202020202020202020202d8799fd8799f581c02020202020202020202020202020202020202020202020202020202ffd87a80ff9f581cd4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d445745553444dff1a01312d001a000493e01b000001a3185c5000d87a8020ffd8799f581c03030303030303030303030303030303030303030303030303030303d8799fd87a9f581ca9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9ffd8799fd8799fd8799f581c07070707070707070707070707070707070707070707070707070707ffffffff9f581cd4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d440ff1a004c4b4019ea601b000001a31860e3e0d8799f1b000001ba60d33800ff07ffd8799f581c02020202020202020202020202020202020202020202020202020202d8799fd8799f581c02020202020202020202020202020202020202020202020202020202ffd8799fd8799fd87a9f581ca9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9a9ffffffff9f581cd4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d445745553444dff1a01312d001a000493e01b000001a3185c5000d87a801903e8ffff"
}

// --------------------------------------------------------------- redeemers

// `Constr 0 []`: the redeemer the library's builders send to every spender.
test encoding_of_owner_spend() {
  cbor.serialise(OwnerSpend) == #"d87980"
}

test encoding_of_pull() {
  and {
    cbor.serialise(Pull { index: 0 }) == #"d87a9f00ff",
    cbor.serialise(Pull { index: 9 }) == #"d87a9f09ff",
  }
}

test encoding_of_add_permission() {
  cbor.serialise(AddPermission) == #"d87b80"
}

test encoding_of_revoke() {
  cbor.serialise(Revoke { index: 1 }) == #"d87c9f01ff"
}

// ------------------------------------------------------------- payment tag

// The inline datum of the output that pays a charge.
test encoding_of_the_wallet_reference_that_tags_a_payment() {
  let wallet_ref = OutputReference {
    transaction_id: #"1111111111111111111111111111111111111111111111111111111111111111",
    output_index: 3,
  }
  cbor.serialise(wallet_ref) == #"d8799f5820111111111111111111111111111111111111111111111111111111111111111103ff"
}

// ------------------------------------------------------------ wallet datum

// The wallet as the dApp mints it: `pull_permissions` with no permissions as
// its only spender, `owner_deposit` with the stateless marker as its only
// depositor.
test encoding_of_the_wallet_datum_at_mint() {
  let no_permissions: List<Permission> = []
  let state: Data = no_permissions
  let marker: Data = 0
  cbor.serialise(
    WalletDatum {
      spenders: [Pair(pull_permissions_hash, state)],
      depositors: [Pair(owner_deposit_hash, marker)],
    },
  ) == #"d8799fa1581cb2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b280a1581cf6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f600ff"
}

test encoding_of_the_wallet_datum_with_a_permission() {
  let state: Data = [plan_b()]
  let marker: Data = 0
  cbor.serialise(
    WalletDatum {
      spenders: [Pair(pull_permissions_hash, state)],
      depositors: [Pair(owner_deposit_hash, marker)],
    },
  ) == #"d8799fa1581cb2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b29fd8799f581c02020202020202020202020202020202020202020202020202020202d8799fd8799f581c02020202020202020202020202020202020202020202020202020202ffd87a80ff9f581cd4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d445745553444dff1a01312d001a000493e01b000001a3185c5000d87a8020ffffa1581cf6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f600ff"
}

// The value of the wallet's Settings: who may sign a spend at all.
test encoding_of_the_wallet_config() {
  cbor.serialise(WalletConfig { members: [owner, merchant_b], threshold: 1 }) == #"d8799f9f581c01010101010101010101010101010101010101010101010101010101581c02020202020202020202020202020202020202020202020202020202ff01ff"
}
