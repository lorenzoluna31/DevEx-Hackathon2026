//// Security audit: regression tests for `owner_deposit`.
////
//// Each test builds one attack as a synthetic transaction and asserts that the
//// validator refuses it. A test here passes while the protection works. The
//// report these tests belong to is `docs/audit.md` (scope A.6 and A.8).

use aiken/crypto.{ScriptHash, VerificationKeyHash}
use cardano/address.{Script, from_script, from_verification_key}
use cardano/assets.{Assets}
use cardano/certificate.{
  Certificate, DelegateBlockProduction, DelegateCredential,
  RegisterAndDelegateCredential, UnregisterCredential,
}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use contracts_library/smart_wallet/checks
use contracts_library/smart_wallet/types.{WalletDatum}
use owner_deposit

// ---------------------------------------------------------------- fixtures

const owner = #"a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0"

/// A merchant: a member of the wallet, which gives it no right to deposit.
const merchant = #"b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0"

const wallet = #"1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a"

const pull = #"1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b"

/// The hash of `owner_deposit` itself.
const deposit_script =
  #"1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d"

const nft_name = "OneSign"

const token_policy = #"70707070707070707070707070707070707070707070707070707070"

const junk_policy = #"d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0"

const wallet_ref =
  OutputReference {
    transaction_id: #"aa00000000000000000000000000000000000000000000000000000000000000",
    output_index: 0,
  }

fn holding(tokens: Int) -> Assets {
  assets.from_lovelace(7_000_000)
    |> assets.add(wallet, nft_name, 1)
    |> assets.add(token_policy, "tUSDM", tokens)
}

/// The wallet UTxO with the given `depositors`; `pull_permissions` holds no
/// permissions.
fn wallet_with(depositors: Pairs<ScriptHash, Data>, value: Assets) -> Output {
  let none: List<Data> = []
  let state: Data = none
  Output {
    address: from_script(wallet),
    value,
    datum: InlineDatum(
      WalletDatum { spenders: [Pair(pull, state)], depositors },
    ),
    reference_script: None,
  }
}

/// The wallet as the dApp mints it: `owner_deposit` is its only depositor.
fn wallet_utxo(value: Assets) -> Output {
  let marker: Data = 0
  wallet_with([Pair(deposit_script, marker)], value)
}

/// A wallet `Deposit` from `before` to `after`, signed by `signers`.
fn deposit_tx(
  signers: List<VerificationKeyHash>,
  before: Output,
  after: Output,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      Input { output_reference: wallet_ref, output: before },
      Input {
        output_reference: OutputReference {
          transaction_id: #"fe00000000000000000000000000000000000000000000000000000000000000",
          output_index: 0,
        },
        output: Output {
          address: from_verification_key(merchant),
          value: assets.from_lovelace(9_000_000),
          datum: NoDatum,
          reference_script: None,
        },
      },
    ],
    outputs: [after],
    withdrawals: [Pair(Script(deposit_script), 0)],
    extra_signatories: signers,
  }
}

fn withdraw(self: Transaction) -> Bool {
  let redeemer: Data = Void
  owner_deposit.owner_deposit.withdraw(
    Script(wallet),
    nft_name,
    owner,
    redeemer,
    Script(deposit_script),
    self,
  )
}

fn publish(certificate: Certificate, self: Transaction) -> Bool {
  let redeemer: Data = Void
  owner_deposit.owner_deposit.publish(
    Script(wallet),
    nft_name,
    owner,
    redeemer,
    certificate,
    self,
  )
}

/// What the wallet core requires of a `Deposit` whose continuation is the
/// first output.
fn core(self: Transaction) -> Bool {
  checks.validate_deposit(0, wallet_ref, nft_name, self)
}

// The control: the owner deposits 50 tokens.
test audit_control_the_owner_deposits() {
  let self = deposit_tx(
    [owner],
    wallet_utxo(holding(100)),
    wallet_utxo(holding(150)),
  )
  core(self)? && withdraw(self)?
}

// ================================================= A.8 who may deposit

// A merchant is a member of the wallet. That lets it meet the M-of-N floor of
// a spend; it does not let it deposit.
test audit_deposit_by_a_member_who_is_not_the_owner_is_refused() fail {
  withdraw(
    deposit_tx([merchant], wallet_utxo(holding(100)), wallet_utxo(holding(150))),
  )
}

/// A merchant adds one unit of a new token to the wallet UTxO: one more asset
/// in every later transaction of the wallet.
fn junk_deposit(signers: List<VerificationKeyHash>) -> Transaction {
  deposit_tx(
    signers,
    wallet_utxo(holding(100)),
    wallet_utxo(holding(100) |> assets.add(junk_policy, "JUNK", 1)),
  )
}

// The wallet core alone accepts that deposit: only this script stops it.
test audit_control_the_wallet_core_alone_accepts_a_junk_token() {
  core(junk_deposit([merchant]))
}

// Nor does this script object to the token itself: signed by the owner, the
// same deposit passes. What it refuses below is the signer.
test audit_control_the_owner_may_deposit_a_new_token() {
  let self = junk_deposit([owner])
  core(self)? && withdraw(self)?
}

test audit_deposit_of_a_junk_token_by_a_merchant_is_refused() fail {
  withdraw(junk_deposit([merchant]))
}

// The script approves a wallet transaction, not a signature on its own: with
// no wallet UTxO in the transaction there is nothing to approve.
test audit_withdraw_without_the_wallet_is_refused() fail {
  withdraw(
    Transaction {
      ..placeholder,
      withdrawals: [Pair(Script(deposit_script), 0)],
      extra_signatories: [owner],
    },
  )
}

// ============================================= A.6 the stake credential

const unregister =
  UnregisterCredential { credential: Script(deposit_script), refund: Never }

// A deregistration in a transaction that does not spend the wallet: anyone
// could send it, and every later deposit would fail at the ledger.
test audit_deregistration_outside_a_wallet_transaction_is_refused() fail {
  publish(
    unregister,
    Transaction {
      ..placeholder,
      certificates: [unregister],
      extra_signatories: [merchant],
    },
  )
}

// The same, with the wallet UTxO only read as a reference input.
test audit_deregistration_rejects_the_wallet_as_a_reference_input() fail {
  publish(
    unregister,
    Transaction {
      ..placeholder,
      reference_inputs: [
        Input {
          output_reference: wallet_ref,
          output: wallet_utxo(holding(100)),
        },
      ],
      certificates: [unregister],
      extra_signatories: [merchant],
    },
  )
}

// A deregistration alone, inside a transaction that spends the wallet and
// keeps the script: the credential would end unregistered while still listed.
test audit_lone_deregistration_while_the_wallet_keeps_the_script_is_refused() fail {
  publish(
    unregister,
    Transaction {
      ..deposit_tx(
        [owner],
        wallet_utxo(holding(100)),
        wallet_utxo(holding(150)),
      ),
      certificates: [unregister],
    },
  )
}

// Nobody can delegate the script's stake credential.
test audit_publish_rejects_a_delegation() fail {
  let certificate = DelegateCredential {
    credential: Script(deposit_script),
    delegate: DelegateBlockProduction {
      stake_pool: #"99999999999999999999999999999999999999999999999999999999",
    },
  }
  publish(
    certificate,
    Transaction {
      ..deposit_tx(
        [owner],
        wallet_utxo(holding(100)),
        wallet_utxo(holding(150)),
      ),
      certificates: [certificate],
    },
  )
}

test audit_publish_rejects_a_registration_that_also_delegates() fail {
  let certificate = RegisterAndDelegateCredential {
    credential: Script(deposit_script),
    delegate: DelegateBlockProduction {
      stake_pool: #"99999999999999999999999999999999999999999999999999999999",
    },
    deposit: 2_000_000,
  }
  publish(
    certificate,
    Transaction {
      ..placeholder,
      outputs: [wallet_utxo(holding(0))],
      certificates: [certificate],
      extra_signatories: [owner],
    },
  )
}
