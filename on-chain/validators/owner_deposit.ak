//// OneSign — `owner_deposit`, a delegated depositor of the ContractsLibrary
//// Smart Wallet (`docs/design.md`, deviation D1).
////
//// The wallet lists this script in its `depositors` map, so the script runs,
//// as a zero-lovelace withdrawal, on every wallet `Deposit`. It has one rule:
//// the owner signed.
////
//// A wallet with no depositor accepts a `Deposit` from anyone, even one that
//// adds nothing and only replaces the wallet UTxO. A stranger could then keep
//// consuming that UTxO and invalidate the transactions of the owner and of
//// the merchants.
////
//// The script is stateless and built from the library's own reference
//// helpers: its `Data` in the wallet datum is the canonical marker `0`.

use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use cardano/address.{Credential, Script}
use cardano/assets.{AssetName}
use cardano/certificate.{Certificate}
use cardano/transaction.{Transaction}
use contracts_library/smart_wallet/withdrawal.{Depositor}

/// One instance is compiled per wallet: `wallet` and `wallet_token_name`
/// identify the wallet UTxO, and `owner_vkh` is the user's key.
validator owner_deposit(
  wallet: Credential,
  wallet_token_name: AssetName,
  owner_vkh: VerificationKeyHash,
) {
  withdraw(_redeemer: Data, account: Credential, self: Transaction) {
    expect Script(own_hash) = account
    withdrawal.reference_withdraw(
      self,
      wallet,
      wallet_token_name,
      own_hash,
      Depositor,
      fn(tx) { list.has(tx.extra_signatories, owner_vkh) },
    )
  }

  publish(_redeemer: Data, certificate: Certificate, self: Transaction) {
    withdrawal.reference_publish(
      certificate,
      self,
      wallet,
      wallet_token_name,
      Depositor,
      withdrawal.stateless_data_valid,
    )
  }

  else(_) {
    fail
  }
}
