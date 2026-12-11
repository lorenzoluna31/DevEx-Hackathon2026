//// OneSign — `pull_permissions`, a delegated spender of the ContractsLibrary
//// Smart Wallet (`docs/design.md`, section 3).
////
//// The wallet lists this script in its `spenders` map, so the script runs, as
//// a zero-lovelace withdrawal, on every wallet `Spend`. Its state is the list
//// of permissions, kept as the script's own `Data` in that map: the current
//// state is read from the wallet input and the next one from the wallet
//// output.
////
//// The redeemer says what the spend is for. A merchant charges with `Pull`
//// and nothing else; the three other redeemers need the owner's signature.
////
//// In the same transaction, the wallet's own script checks the M-of-N floor
//// and that the wallet continues at the same address, with the same
//// `depositors` and `spenders` keys, without gaining value. This script adds
//// what the wallet cannot know: who may move how much, when, where to, and how
//// its own state may change.

use aiken/collection/list
use aiken/collection/pairs
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use cardano/address.{Credential, Script}
use cardano/assets.{AssetName, PolicyId}
use cardano/certificate.{Certificate, RegisterCredential, UnregisterCredential}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction,
}
use contracts_library/settings/utils.{get_settings_datum}
use contracts_library/smart_wallet/types.{WalletConfig,
  WalletDatum} as wallet_types
use contracts_library/smart_wallet/withdrawal
use onesign/logic
use onesign/types.{
  AddPermission, OwnerSpend, Permission, Pull, Revoke, WithdrawRedeemer,
}

/// One instance is compiled per wallet.
///
/// - `wallet` and `wallet_token_name` identify the wallet UTxO: the one at
///   this script credential holding the NFT of that name under the wallet's
///   own policy.
/// - `owner_vkh` is the user's key.
/// - `settings_policy` and `settings_token_name` identify the wallet's
///   Settings UTxO, read as a reference input on deregistration.
/// - `min_period_ms` (must be positive) and `max_permissions` bound what the
///   owner can add.
validator pull_permissions(
  wallet: Credential,
  wallet_token_name: AssetName,
  owner_vkh: VerificationKeyHash,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
  min_period_ms: Int,
  max_permissions: Int,
) {
  withdraw(redeemer: WithdrawRedeemer, account: Credential, self: Transaction) {
    expect Script(own_hash) = account
    expect Script(wallet_hash) = wallet
    // Both reads fail unless the wallet UTxO is on that side of the
    // transaction and lists this script among its `spenders`.
    let state_in = withdrawal.own_withdrawal_data_in(
      self,
      wallet,
      wallet_token_name,
      own_hash,
    )
    let state_out = withdrawal.own_withdrawal_data(
      self,
      wallet,
      wallet_token_name,
      own_hash,
    )
    let owner_signed = list.has(self.extra_signatories, owner_vkh)

    when redeemer is {
      // The owner uses the wallet as usual. Value may move; the state may not.
      OwnerSpend -> and {
          owner_signed?,
          (state_out == state_in)?,
        }

      // A merchant charges the current period of permission `index`.
      Pull { index } -> {
        expect state: List<Permission> = state_in
        expect Some(permission) = list.at(state, index)
        // Both validity bounds finite and inside one period, at or after
        // `start` and before `end`.
        expect Some(period) = logic.charge_period(
          permission,
          self.validity_range,
        )
        expect Some(next_state) = logic.after_pull(state, index, period)
        let expected_state: Data = next_state
        // Exactly one wallet input, and its continuation.
        let (wallet_input, wallet_output) = wallet_utxos(
          self,
          wallet_hash,
          wallet_token_name,
        )
        and {
          (!owner_signed)?,
          list.has(self.extra_signatories, permission.puller)?,
          // At most one charge per period, and no going back.
          (period > permission.last_period)?,
          // Nothing changes in the state but that `last_period`.
          (state_out == expected_state)?,
          // The wallet loses exactly `amount` of the asset. Lovelace and every
          // other token stay, so the merchant pays the fee from its own inputs.
          (wallet_output.value == logic.value_after_pull(
            wallet_input.output.value,
            permission,
          ))?,
          charge_paid(self.outputs, permission, wallet_input.output_reference)?,
        }
      }

      // The owner appends one permission. No value moves.
      AddPermission -> {
        expect state: List<Permission> = state_in
        expect next_state: List<Permission> = state_out
        expect Some(added) = list.last(next_state)
        and {
          owner_signed?,
          value_unchanged(self, wallet_hash, wallet_token_name)?,
          (next_state == logic.after_add(state, added))?,
          logic.new_permission_valid(
            added,
            state,
            self.validity_range,
            wallet,
            (wallet_hash, wallet_token_name),
            min_period_ms,
          )?,
          (list.length(next_state) <= max_permissions)?,
        }
      }

      // The owner removes permission `index`. No value moves.
      Revoke { index } -> {
        expect state: List<Permission> = state_in
        expect Some(next_state) = logic.after_revoke(state, index)
        let expected_state: Data = next_state
        and {
          owner_signed?,
          value_unchanged(self, wallet_hash, wallet_token_name)?,
          (state_out == expected_state)?,
        }
      }
    }
  }

  // Written by hand rather than with `withdrawal.reference_publish`, whose
  // only hook is on registration (deviation D4).
  publish(_redeemer: Data, certificate: Certificate, self: Transaction) {
    when certificate is {
      // Registration: the wallet starts with no permissions, and lists this
      // script as a spender only. A script listed in `depositors` as well
      // could later leave `spenders` without a certificate, so without this
      // handler having a say (limitation L1).
      RegisterCredential { credential: Script(own_hash), .. } -> {
        expect Script(wallet_hash) = wallet
        let spender_only = !listed_as_depositor(
          self,
          wallet_hash,
          wallet_token_name,
          own_hash,
        )
        and {
          logic.initial_state_valid(
            withdrawal.own_withdrawal_data(
              self,
              wallet,
              wallet_token_name,
              own_hash,
            ),
          )?,
          spender_only?,
        }
      }

      // Deregistration: only while leaving the wallet, and only once the owner
      // is the sole member with no change pending. Without this script a
      // merchant still in `members` could spend the whole wallet.
      UnregisterCredential { credential: Script(own_hash), .. } -> {
        let settings = get_settings_datum(
          self,
          settings_policy,
          settings_token_name,
        )
        expect config: WalletConfig = settings.current
        and {
          withdrawal.own_withdrawal_removed(
            self,
            wallet,
            wallet_token_name,
            own_hash,
          )?,
          (config.members == [owner_vkh])?,
          (settings.next == None)?,
        }
      }

      _ -> False
    }
  }

  else(_) {
    fail
  }
}

/// Whether `output` is a UTxO of the wallet, identified as the library helpers
/// do: at the wallet's credential, holding the wallet NFT.
fn is_wallet_utxo(
  output: Output,
  wallet_hash: ScriptHash,
  wallet_token_name: AssetName,
) -> Bool {
  output.address.payment_credential == Script(wallet_hash) && assets.has_nft(
    output.value,
    wallet_hash,
    wallet_token_name,
  )
}

/// The wallet UTxO this transaction spends and the one that continues it.
/// Fails unless there is exactly one of each, so a charge can never cover more
/// than one wallet input.
fn wallet_utxos(
  self: Transaction,
  wallet_hash: ScriptHash,
  wallet_token_name: AssetName,
) -> (Input, Output) {
  expect [wallet_input] = list.filter(
    self.inputs,
    fn(input) { is_wallet_utxo(input.output, wallet_hash, wallet_token_name) },
  )
  expect [wallet_output] = list.filter(
    self.outputs,
    fn(output) { is_wallet_utxo(output, wallet_hash, wallet_token_name) },
  )
  (wallet_input, wallet_output)
}

/// Whether a wallet output of this transaction lists `own_hash` among its
/// `depositors`.
fn listed_as_depositor(
  self: Transaction,
  wallet_hash: ScriptHash,
  wallet_token_name: AssetName,
  own_hash: ScriptHash,
) -> Bool {
  list.any(
    self.outputs,
    fn(output) {
      if is_wallet_utxo(output, wallet_hash, wallet_token_name) {
        expect InlineDatum(raw) = output.datum
        expect datum: WalletDatum = raw
        pairs.has_key(datum.depositors, own_hash)
      } else {
        False
      }
    },
  )
}

/// Whether the wallet continues with exactly the value it had.
fn value_unchanged(
  self: Transaction,
  wallet_hash: ScriptHash,
  wallet_token_name: AssetName,
) -> Bool {
  let (wallet_input, wallet_output) = wallet_utxos(
    self,
    wallet_hash,
    wallet_token_name,
  )
  wallet_output.value == wallet_input.output.value
}

/// Whether some output pays the charge: it sits at the permission's `payee`,
/// holds at least `amount` of its asset, and carries an inline datum equal to
/// `wallet_ref`, the reference of the wallet input being charged.
///
/// The datum ties the payment to one wallet. Without it, a transaction that
/// charges several wallets holding the same permission could pay the payee
/// once and keep the rest (double satisfaction).
fn charge_paid(
  outputs: List<Output>,
  permission: Permission,
  wallet_ref: OutputReference,
) -> Bool {
  let (policy, name) = permission.asset
  let tag: Data = wallet_ref
  list.any(
    outputs,
    fn(output) {
      and {
        output.address == permission.payee,
        output.datum == InlineDatum(tag),
        assets.quantity_of(output.value, policy, name) >= permission.amount,
      }
    },
  )
}
