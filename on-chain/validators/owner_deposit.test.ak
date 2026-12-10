//// Tests of the `owner_deposit` validator on synthetic transactions.
////
//// `deposit` is a wallet `Deposit` the validator accepts; every rejection test
//// changes one detail of it.

use aiken/crypto.{ScriptHash, VerificationKeyHash}
use cardano/address.{Script, from_script, from_verification_key}
use cardano/assets.{Assets}
use cardano/certificate.{Certificate, RegisterCredential, UnregisterCredential}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/smart_wallet/checks
use contracts_library/smart_wallet/types.{WalletDatum}
use owner_deposit

// ----------------------------------------------------------------- fixture

/// The user who owns the wallet.
const owner = #"01010101010101010101010101010101010101010101010101010101"

const stranger = #"09090909090909090909090909090909090909090909090909090909"

const wallet_hash = #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

const wallet_token = "wallet"

/// The hash of `owner_deposit` itself.
const own_hash = #"f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6f6"

/// The hash of the wallet's `pull_permissions`.
const pull_permissions_hash =
  #"b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2"

const tusdm_policy = #"d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4"

const tusdm_name = "tUSDM"

const wallet_ref =
  OutputReference {
    transaction_id: #"1111111111111111111111111111111111111111111111111111111111111111",
    output_index: 0,
  }

/// What the wallet holds: 10 ADA, its NFT and `tusdm`.
fn wallet_holding(tusdm: Int) -> Assets {
  assets.from_lovelace(10_000_000)
    |> assets.add(wallet_hash, wallet_token, 1)
    |> assets.add(tusdm_policy, tusdm_name, tusdm)
}

/// The wallet UTxO with the given `depositors`, and `pull_permissions` with an
/// empty list as its only spender.
fn wallet_with(depositors: Pairs<ScriptHash, Data>, value: Assets) -> Output {
  let empty_list: List<Data> = []
  let no_permissions: Data = empty_list
  Output {
    address: from_script(wallet_hash),
    value,
    datum: InlineDatum(
      WalletDatum {
        spenders: [Pair(pull_permissions_hash, no_permissions)],
        depositors,
      },
    ),
    reference_script: None,
  }
}

/// The wallet UTxO as the dApp mints it: `owner_deposit` is its only
/// depositor, with the stateless marker `0` as its `Data`.
fn wallet_utxo(value: Assets) -> Output {
  let marker: Data = 0
  wallet_with([Pair(own_hash, marker)], value)
}

fn wallet_input(output: Output) -> Input {
  Input { output_reference: wallet_ref, output }
}

/// A key-locked input holding what gets deposited, and the fee.
fn funds_of(holder: VerificationKeyHash) -> Input {
  Input {
    output_reference: OutputReference {
      transaction_id: #"3333333333333333333333333333333333333333333333333333333333333333",
      output_index: 1,
    },
    output: Output {
      address: from_verification_key(holder),
      value: assets.from_lovelace(5_000_000)
        |> assets.add(tusdm_policy, tusdm_name, 50_000_000),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

/// A wallet `Deposit` signed by `signer`, taking the wallet from `before` to
/// `after`.
fn deposit_tx(
  signer: VerificationKeyHash,
  before: Output,
  after: Output,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [wallet_input(before), funds_of(signer)],
    outputs: [after],
    fee: 300_000,
    withdrawals: [Pair(Script(own_hash), 0)],
    extra_signatories: [signer],
  }
}

/// `signer` deposits 50 tUSDM into a wallet that holds 100.
fn deposit(signer: VerificationKeyHash) -> Transaction {
  deposit_tx(
    signer,
    wallet_utxo(wallet_holding(100_000_000)),
    wallet_utxo(wallet_holding(150_000_000)),
  )
}

/// Run the `withdraw` handler of this wallet's instance.
fn withdraw(self: Transaction) -> Bool {
  let redeemer: Data = Void
  owner_deposit.owner_deposit.withdraw(
    Script(wallet_hash),
    wallet_token,
    owner,
    redeemer,
    Script(own_hash),
    self,
  )
}

/// Run the `publish` handler of this wallet's instance.
fn publish(certificate: Certificate, self: Transaction) -> Bool {
  let redeemer: Data = Void
  owner_deposit.owner_deposit.publish(
    Script(wallet_hash),
    wallet_token,
    owner,
    redeemer,
    certificate,
    self,
  )
}

/// What the Smart Wallet itself requires of a `Deposit` whose continuation is
/// the first output.
fn wallet_core_accepts(self: Transaction) -> Bool {
  checks.validate_deposit(0, wallet_ref, wallet_token, self)
}

// ----------------------------------------------------------------- deposit

test deposit_signed_by_the_owner_passes() {
  let self = deposit(owner)
  wallet_core_accepts(self)? && withdraw(self)?
}

test deposit_without_the_owner_signature_fails() fail {
  withdraw(deposit(stranger))
}

/// A stranger spends the wallet UTxO and recreates it as it was.
fn empty_deposit_by_a_stranger() -> Transaction {
  let wallet = wallet_utxo(wallet_holding(100_000_000))
  deposit_tx(stranger, wallet, wallet)
}

// Attack 6 of the security rationale.
test deposit_that_adds_nothing_fails_without_the_owner_signature() fail {
  withdraw(empty_deposit_by_a_stranger())
}

// The wallet alone has no objection to that transaction: only this script
// stands between a stranger and the wallet UTxO.
test deposit_that_adds_nothing_passes_the_wallet_core_alone() {
  wallet_core_accepts(empty_deposit_by_a_stranger())
}

test deposit_rejects_rewriting_the_data_of_the_script() fail {
  let rewritten: Data = 1
  withdraw(
    deposit_tx(
      owner,
      wallet_utxo(wallet_holding(100_000_000)),
      wallet_with([Pair(own_hash, rewritten)], wallet_holding(150_000_000)),
    ),
  )
}

// ----------------------------------------------------------------- publish

fn register(wallet: Output) -> Bool {
  let certificate = RegisterCredential {
    credential: Script(own_hash),
    deposit: Never,
  }
  publish(
    certificate,
    Transaction {
      ..placeholder,
      outputs: [wallet],
      certificates: [certificate],
      extra_signatories: [owner],
    },
  )
}

test register_with_the_stateless_marker() {
  register(wallet_utxo(wallet_holding(0)))
}

test register_rejects_any_other_data() fail {
  let other: Data = 1
  register(wallet_with([Pair(own_hash, other)], wallet_holding(0)))
}

test register_rejects_a_wallet_that_does_not_list_the_script() fail {
  register(wallet_with([], wallet_holding(0)))
}

fn deregister(after: List<Output>) -> Bool {
  let certificate = UnregisterCredential {
    credential: Script(own_hash),
    refund: Never,
  }
  publish(
    certificate,
    Transaction {
      ..placeholder,
      inputs: [wallet_input(wallet_utxo(wallet_holding(100_000_000)))],
      outputs: after,
      certificates: [certificate],
      extra_signatories: [owner],
    },
  )
}

test deregister_when_the_wallet_drops_the_script() {
  deregister([wallet_with([], wallet_holding(100_000_000))])
}

test deregister_when_the_wallet_closes() {
  deregister([])
}

test deregister_rejects_a_wallet_that_keeps_the_script() fail {
  deregister([wallet_utxo(wallet_holding(100_000_000))])
}
