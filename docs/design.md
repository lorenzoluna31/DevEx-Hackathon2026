# OneSign — design specification

Direct debit for Cardano: a merchant pulls a capped amount each period from the
user's wallet, and the user revokes with one signature.

This document is the specification the code is reviewed against. Sections 1–8
state the intended design. Section 9 lists the points where ContractsLibrary
v0.2.0 forces a change. Every deviation there is approved: where a deviation
and sections 1–8 disagree, the deviation is the rule. Section 10 lists the
known limitations. Section 11 records what was checked in the library and
where. Section 12 describes the off-chain code as built, with what its
transactions cost, and the account deployed on preprod.

Status: `pull_permissions` and `owner_deposit` are implemented and unit-tested
in `on-chain/` (section 3.6). The off-chain builders are implemented in
`off-chain/`, and the happy path runs end to end on a local devnet, next to
the compiled Smart Wallet and Settings (section 12). So does the battery of
attacks, each one submitted to the node and refused: [security.md](security.md)
lists them. One account is deployed on preprod, recorded in
`deployments/preprod.json` and checked against the source by
`just verify-deployment` (section 12.7). The frontend comes next.

## 1. Security rationale

Each rule in this design exists to close one attack or problem.

| # | Attack or problem | Rule |
|---|---|---|
| 1 | The merchant collects past periods by backdating the `lower_bound` | Both bounds of the validity range are finite and fall **in the same period**. Since the ledger requires `lower ≤ now < upper`, the only chargeable period is the current one |
| 2 | An owner-mode "sign-up" that accepts any transition can drain the wallet | Owner mode is split into redeemers with rules: `AddPermission` and `Revoke` move no value and validate the fields; `OwnerSpend` moves value but does not touch the state. The sign-up transaction is built by our dApp, never by the merchant |
| 3 | If `pull_permissions` is removed while merchants are still in `members`, any of them can drain the wallet | `publish` rejects deregistration while `members ≠ [owner]`. The dApp never removes the script without first removing the merchants, and on revocation it also proposes removing the merchant from `members` |
| 4 | Double satisfaction: a bot batches the charges of several wallets into one transaction | The output to the `payee` carries an **inline datum with the `OutputReference` of the charged wallet**, and the script requires that tag |
| 5 | A 1% on-chain fee competes against something free and cannot be enforced | **There is no on-chain fee.** The contract is open and free. The business is the hosted collector for merchants (monthly subscription). This also removes the fee output and its min-UTxO from every charge |
| 6 | Anyone can consume the wallet with an empty `Deposit` | `depositors` requires the owner's signature |
| 7 | Unbounded state | Maximum number of permissions per wallet (a parameter; 3 in the demo, and 10 at most in practice: [section 12.4](#124-what-the-transactions-cost)) |
| 8 | Pay-per-use and agents (the territory of Subbit and x402) | Out of scope. Flat-rate plans only |

## 2. Components

- **ContractsLibrary Smart Wallet (used as is, no fork).** The user's wallet.
  - `admin` = the user's key.
  - `spenders` = [`pull_permissions`].
  - `depositors` = [`owner_deposit`], which requires the user's signature
    (see [D1](#d1-deposits-gated-by-the-owners-signature)).
- **ContractsLibrary Settings (used as is).** The wallet's M-of-N floor.
  - `members` = [user, merchants…], threshold 1.
  - `propose_auth` and `apply_auth` = the user's key.
  - `apply_delay` = 60 s in the demo.
  - Being a member gives a merchant no power of its own: `pull_permissions`
    decides everything.
- **`pull_permissions` (our own validator, Aiken).** A withdraw-0 + publish
  script, delegated by the Smart Wallet. It keeps its state in the delegate's
  `Data`, using the `contracts_library/smart_wallet/withdrawal` helpers.
- **`owner_deposit` (our own validator, Aiken).** A stateless withdraw-0 +
  publish script, delegated by the Smart Wallet as its only depositor: a
  `Deposit` needs the user's signature
  (see [D1](#d1-deposits-gated-by-the-owners-signature)).
- **tUSDM.** A test token minted by the team, for preprod and Yaci. Its
  policy is a native script that one team key signs: no validator of ours is
  behind it.

## 3. `pull_permissions`

### 3.1 Parameters (one instance is compiled per wallet)

In this order, with the shapes approved in [D3](#d3-parameter-shapes):

| Parameter | Type | Purpose |
|---|---|---|
| `wallet` | `Credential` | Script credential of this user's Smart Wallet. The policy of the wallet NFT is this same script hash |
| `wallet_token_name` | `AssetName` | Name of the NFT that identifies the wallet UTxO. `wallet_nft` below means this name under the wallet's policy |
| `owner_vkh` | `VerificationKeyHash` | The user's key. The script cannot see the wallet's `admin`, so it is passed again here |
| `settings_policy` | `PolicyId` | Policy of the NFT of this user's Settings, to read it as a reference input |
| `settings_token_name` | `AssetName` | Name of that NFT |
| `min_period_ms` | `Int` | Minimum period of a permission. Must be positive. 60,000 in the demo; hours in production |
| `max_permissions` | `Int` | Cap on the list. 3 in the demo; 10 is the practical ceiling ([section 12.4](#124-what-the-transactions-cost)) |

### 3.2 State

A list of permissions:

```
Permission {
  puller: VerificationKeyHash,   -- who may charge
  payee: Address,                -- where the money goes
  asset: (PolicyId, AssetName),  -- which token (tUSDM in the demo)
  amount: Int,                   -- how much per period, in base units
  period_ms: Int,
  start: POSIXTime,
  end: Option<POSIXTime>,
  last_period: Int,              -- -1 if it has never been charged
}
```

Periods are the half-open buckets
`[start + p·period_ms, start + (p+1)·period_ms)`, for `p = 0, 1, 2…`, and
`end` is the first instant at which the permission no longer holds.

The state is stored as this script's `Data` in the `spenders` map of the wallet
datum. As Plutus data:

- The state is a list of permissions. The empty state is the empty **list**
  (CBOR `80`), not an empty map.
- A `Permission` is `Constr 0` with the eight fields in the order above.
- `payee` is a Plutus `Address`; `asset` is the two-element list
  `[policy, name]`.
- `end` is `Constr 0 [time]` when present and `Constr 1 []` when absent.

### 3.3 Withdraw redeemers

The redeemer type has four constructors, in this order:

| Constructor | Redeemer | Signed by |
|---|---|---|
| 0 | `OwnerSpend` | the user |
| 1 | `Pull { index }` | the merchant |
| 2 | `AddPermission` | the user |
| 3 | `Revoke { index }` | the user |

`OwnerSpend` is constructor 0 so that it encodes as `Constr 0 []`, the fixed
redeemer that the library's `walletSpendParts` builder sends to every spender
(see [Q8](#q8-which-meshjs-builders-can-be-used-as-they-are)). The user can
therefore pay from the wallet with the library builder unchanged.

**`Pull { index }`: the merchant charges. The user does not sign.**

1. `owner_vkh` did **not** sign.
2. The `puller` of permission `index` is among the signers.
3. There is exactly one wallet input (the one holding `wallet_nft`) and
   exactly one wallet output.
4. Validity range: `lower` and `upper` are finite, `lower ≥ start`, and both
   lie in the same period: `p = (lower − start) / period_ms` and
   `upper ≤ start + (p+1)·period_ms`. If there is an `end`, `upper ≤ end`.
   (See [D5](#d5-inclusive-upper-bound).)
5. `p > last_period`.
6. The new state is identical except for `last_period := p` in that permission.
7. The wallet continuation holds exactly `input − amount` of the asset.
   Everything else (lovelace included) stays the same. The transaction fee is
   paid by the merchant from its own inputs.
8. There is an output to `payee` with at least `amount` of the asset and an
   inline datum equal to the `OutputReference` of the wallet input.

**`AddPermission`: the user adds a permission.**

1. `owner_vkh` signed.
2. The wallet continuation holds exactly the same value as the input.
3. The new state is the old one plus one permission appended at the end, which
   satisfies:
   - `amount > 0` and `period_ms ≥ min_period_ms`;
   - `start ≥ upper − 10 min`, where `upper` is the upper bound of the
     validity range, which must be finite. The ledger accepts the transaction
     only while `now < upper`, so `start` is never more than 10 minutes in the
     past. The lower bound plays no part;
   - `end`, if present, `> start`;
   - `last_period = -1`;
   - the asset is neither `wallet_nft` nor ADA;
   - `payee` is not the wallet;
   - the `puller` has no other permission.
4. The length of the new list is `≤ max_permissions`.

The `start` rule was `start ≥ lower − 10 min` until 11 December 2026. The
ledger lets `lower` be as old as the sender likes, so that rule did not tie
`start` to the present: with a backdated `start`, the end of the first period
could fall minutes after the sign-up, and the merchant could charge twice in a
row.

**`Revoke { index }`: the user revokes.**

1. `owner_vkh` signed.
2. The wallet continuation holds the same value as the input.
3. The new state is the old one without permission `index`, which must
   exist.

**`OwnerSpend`: the user uses the wallet normally.**

1. `owner_vkh` signed.
2. The state does not change.
3. Value may move freely.

### 3.4 Publish

- **Registration:** the initial state is the empty list. It is read from the
  wallet output of the registering transaction, which must list the script in
  `spenders` and must not list it in `depositors`
  (see [L1](#l1-pull_permissions-cannot-veto-an-updatepermissions)).
- **Deregistration:** only if the Settings, read as a reference input, has
  `members == [owner]` and no pending change. (See
  [D4](#d4-deregistration-must-also-be-a-removal-from-the-wallet).) The
  library's reference scripts also accept a deregistration that the same
  transaction undoes with a new registration; this script does not.
- **Any other certificate** (a delegation, for example) is rejected.

### 3.5 Invariants (each one is a test)

1. No charge takes more than `amount` per period and per permission.
2. No charge leaves the current period: there is no accumulation, and no charge
   before `start` or after `end`.
3. A charge moves only the permission's asset, only to `payee`, and only from
   one wallet per transaction.
4. Without the owner's signature, the state changes only in the `last_period`
   of the charged permission.
5. After `Revoke`, the revoked `puller` cannot charge anything.
6. Adding or revoking a permission moves no funds.
7. The script cannot be deregistered while merchants are in `members`, and it
   is never registered in a wallet that also lists it in `depositors`, so
   taking it out of `spenders` always needs that deregistration.

The same invariants are attacked on a devnet, with whole transactions that
the node refuses: see [security.md](security.md). The unit tests that hold
each invariant, all in `on-chain/validators/pull_permissions.test.ak`:

| # | Tests |
|---|---|
| 1 | `pull_rejects_more_than_the_amount`, `pull_rejects_a_second_charge_in_the_same_period`, `pull_rejects_a_period_before_the_last_one_charged`, `pull_after_missed_periods_charges_a_single_amount`, `prop_pull_accepts_the_amount_and_no_other_quantity`, `prop_pull_rejects_any_period_not_after_the_last_charged` |
| 2 | `pull_rejects_a_range_across_two_periods`, `pull_rejects_a_range_without_a_lower_bound`, `pull_rejects_a_range_without_an_upper_bound`, `pull_rejects_a_range_that_begins_before_start`, `pull_rejects_a_range_that_passes_end`, `pull_rejects_an_inclusive_upper_bound_on_the_period_end`, `pull_rejects_an_inclusive_upper_bound_on_end`, `prop_pull_accepts_any_range_inside_the_current_period` |
| 3 | `pull_rejects_a_continuation_that_loses_lovelace`, `pull_rejects_a_continuation_that_loses_another_token`, `pull_rejects_a_payment_below_the_amount`, `pull_rejects_a_payment_to_another_address`, `pull_rejects_a_payment_without_a_datum`, `pull_rejects_a_payment_tagged_with_another_wallet`, `pull_rejects_two_wallet_inputs`, `pull_rejects_two_wallet_outputs` |
| 4 | `pull_rejects_raising_the_amount_of_the_permission`, `pull_rejects_redirecting_the_payee_of_the_permission`, `pull_rejects_dropping_the_permission_of_another_merchant`, `pull_rejects_leaving_the_state_as_it_was`, `pull_rejects_a_signer_who_is_not_the_puller`, `pull_rejects_a_member_charging_the_permission_of_another`, `add_permission_rejects_a_missing_owner_signature`, `revoke_rejects_a_missing_owner_signature`, `owner_spend_rejects_a_missing_owner_signature` |
| 5 | `revoke_removes_the_permission`, `pull_rejects_a_puller_whose_permission_was_revoked` |
| 6 | `add_permission_rejects_moving_value`, `revoke_rejects_moving_value` |
| 7 | `deregister_rejects_a_merchant_still_in_members`, `deregister_rejects_members_without_the_owner`, `deregister_rejects_a_pending_settings_change`, `deregister_rejects_a_wallet_that_keeps_the_script`, `deregister_rejects_a_transaction_that_does_not_spend_the_wallet`, `register_rejects_a_wallet_that_also_lists_the_script_as_a_depositor`, `register_rejects_the_script_among_other_depositors`, `register_rejects_being_added_as_a_depositor_later` |

### 3.6 Implementation

| File (under `on-chain/`) | Contents |
|---|---|
| `lib/onesign/types.ak` | `Permission` and the withdraw redeemer, `WithdrawRedeemer` |
| `lib/onesign/logic.ak` | The rules that need no transaction: the period a charge falls in, the validity of a new permission, and the state and value that must follow each action |
| `lib/onesign/logic.test.ak` | Unit and property tests of those rules |
| `lib/onesign/encoding.test.ak` | The CBOR of the state, the redeemers and the data around them, pinned; the off-chain encoders are tested against the same bytes |
| `validators/pull_permissions.ak` | The validator: it reads the transaction and applies the rules |
| `validators/pull_permissions.test.ak` | Tests on synthetic transactions: one case per test, each rejection differing from an accepted transaction in one detail |
| `validators/owner_deposit.ak`, `validators/owner_deposit.test.ak` | The depositor of [D1](#d1-deposits-gated-by-the-owners-signature) and its tests |

The tests run with `just test-on-chain` (`aiken check`). The transactions that
must pass are also run through the Smart Wallet's own `Spend` and `Deposit`
checks, taken from the library (**[A]** `smart_wallet/checks.ak`), so that the
accepted cases are spends the wallet itself would allow. They do not run the
compiled wallet validator or a ledger: that is the job of the end-to-end tests.

Compiled sizes (`aiken build`, traces removed), to weigh against the 16,384-byte
transaction limit and the 5,926 bytes of the wallet script
([Q9](#q9-compiled-size-of-smart_wallet)):

| Script | Unparameterised | With sample parameters |
|---|---|---|
| `pull_permissions` | 5,047 bytes | 5,193 bytes |
| `owner_deposit` | 1,689 bytes | 1,774 bytes |

## 4. Transactions

1. **Create account** (user):
   1. `launch` the Settings with members = [user], threshold 1.
   2. Mint the Smart Wallet with `registerScripts: [pull_permissions]`.
   3. Deposit tUSDM and ADA.
2. **Subscribe** (user, built by the dApp):
   1. `propose` members = [user, merchant] + `AddPermission`, in one
      transaction. (See [D2](#d2-subscribe-and-revoke-in-one-transaction).)
   2. Once `apply_delay` has passed, `apply`.
3. **Charge** (merchant): `Pull`.
4. **Revoke** (user): `Revoke` + `propose` to remove the merchant from
   `members`. The permission dies immediately; the removal from `members` is
   applied after the delay. (See
   [D2](#d2-subscribe-and-revoke-in-one-transaction).)
5. **Pay a third party** (user): `OwnerSpend`.

## 5. Demo (preprod, three team wallets: user A, merchant B, merchant C)

1. A creates an account and deposits 100 tUSDM.
2. A subscribes to B's plan, "20 tUSDM every 5 minutes".
3. B charges period 0 from the merchant view. A signs nothing. The wallet is
   left with 80.
4. Attacks rejected on screen:
   - B charges twice in the same period;
   - B charges 25;
   - B charges to another address;
   - B pays the transaction fee with the wallet's ADA;
   - B sets the clock back to charge an old period;
   - B batches two wallets into one transaction;
   - C, a member without a permission, tries to charge.
5. A also subscribes to C. Both merchants charge from the same wallet.
6. A revokes B. B tries to charge the next period and fails.
7. A pays 10 tUSDM to a third party with their own signature.

## 6. Business (for the pitch)

- **The contract is open and free,** like Coinbase's Spend Permissions and the
  Solana Foundation's Subscriptions.
- **What is charged for is the hosted collector for merchants,** at a
  subscription of USD 49–199 per month. It includes:
  - triggering the charges;
  - retrying when there is no balance;
  - the accounting;
  - webhooks;
  - cutting access when the user revokes.
- **Pilot to pursue: Demeter (TxPipe), Pro I plan in USDM.** There is no signal
  today. Getting a message before 15 December is the only thing that
  strengthens the business case and does not depend on the code.

## 7. Out of scope

- Pay-per-use and agents.
- Several assets per permission.
- Reference scripts shared between wallets.
- Mainnet.

## 8. Third-party code

- The Smart Wallet and Settings validators, their Aiken library
  (`input-output-hk/contracts-library-aiken` v0.2.0) and their MeshJS builders
  (`@contracts-library/meshjs` 0.2.0) are IOG's
  [ContractsLibrary](https://github.com/input-output-hk/contracts-library),
  used unmodified.
- The project scaffold was generated by
  [cardano-init](https://github.com/input-output-hk/cardano-init): the
  Justfiles, the devnet scripts, and in `off-chain/` the blueprint bundling
  and the environment and provider set-up of `src/node.ts`. Its gift-card
  example was removed.
- The transactions are built, evaluated and signed with
  [MeshJS](https://meshjs.dev) (`@meshsdk/core` 2.0.1), and the local devnet
  is [Yaci DevKit](https://devkit.yaci.xyz).
- The on-chain code builds on the Aiken standard library
  ([`aiken-lang/stdlib`](https://github.com/aiken-lang/stdlib) v4.0.0). The
  property tests use [`aiken-lang/fuzz`](https://github.com/aiken-lang/fuzz)
  v3.0.0, which no validator imports.

## 9. Deviations

Points where ContractsLibrary v0.2.0 does not allow the rule as written above.
Each entry gives the original rule, what the library does, and the change that
was proposed. All five were approved on 10 December 2026, so each proposal is
now the rule. Source references are explained in
[section 11](#11-library-verification-contractslibrary-v020).

### D1. Deposits gated by the owner's signature

- **Status.** Approved and implemented in
  `on-chain/validators/owner_deposit.ak`.
- **Original rule.** `depositors` = the user's signature (section 2; attack 6
  in section 1).
- **Library.** `depositors` is not a credential. It is a map of withdraw-0
  scripts, `Pairs<ScriptHash, Data>` (**[A]** `smart_wallet/types.ak:28`), and
  a `Deposit` only checks that each of them was invoked
  (**[A]** `smart_wallet/checks.ak:417`). With an empty map anyone can deposit,
  including a no-op deposit that only replaces the wallet UTxO
  (**[A]** `smart_wallet/checks.ak:380-381`; **[C]**
  `docs/smart-wallet/usage.md:270-274`). The only reference depositor scripts
  are `asset_deposit_allow_list` and `asset_deposit_deny_list`; none checks a
  signature.
- **Proposal.** Add a second, minimal validator of our own, `owner_deposit`
  (withdraw-0 + publish), with parameters `wallet`, `wallet_token_name` and
  `owner_vkh`. It is stateless (`Data = 0`) and is built from the library's
  own helpers: `withdrawal.reference_publish(.., Depositor,
  stateless_data_valid)` and `withdrawal.reference_withdraw(.., Depositor,
  rule)` where `rule` is "`owner_vkh` signed" (**[A]**
  `smart_wallet/withdrawal.ak:332-366`). The wallet is minted with
  `depositors = [owner_deposit]` and `registerScripts: [pull_permissions,
  owner_deposit]`. Cost: one more stake-credential deposit (2 ADA on preprod
  and Yaci) and one more script in deposit transactions only.
- **Alternative considered.** Listing `pull_permissions` itself in both maps
  with an extra redeemer. The library allows a hash in both maps but warns
  that a single-role `publish` leaves the other side's initial `Data`
  unvalidated (**[C]** `docs/smart-wallet/spec.md:95-103`), and it would make
  our main validator larger and its `publish` more complex.

### D2. Subscribe and revoke in one transaction

- **Status.** Approved, and final: the single-transaction form was tried on
  the devnet and cannot work. It changes the off-chain transactions only; no
  on-chain rule depends on it.
- **Original rule.** Subscribe: `propose` of the new `members` plus
  `AddPermission` in one transaction. Revoke: `Revoke` plus `propose` in one
  transaction (section 4, transactions 2 and 4).
- **Library.** `AddPermission` and `Revoke` run inside a wallet `Spend`, which
  reads the Settings UTxO as a **reference input** (**[C]**
  `onchain/validators/smart_wallet/smart_wallet.ak:51` → **[A]**
  `smart_wallet/checks.ak:31-42` → `smart_wallet/utils.ak:18-30` →
  `settings/utils.ak:32-38`). `propose` **spends** that same UTxO (**[A]**
  `settings/spend.ak:30-61`; **[C]**
  `offchain/meshjs/lib/src/settings/settings.ts:158-181`). So the single
  transaction needs one UTxO both as an input and as a reference input.
- **What the ledger does.** Tried on the Yaci devnet at protocol version 11,
  on 11 December 2026
  (`off-chain/src/limitations.integration.test.ts`):
  - A plain payment that lists a UTxO it spends among its reference inputs is
    accepted: the check the ledger applied under protocol versions 9 and 10
    no longer applies.
  - The same overlap in a transaction that runs Plutus V3 scripts is refused,
    before any script runs: `BadTranslation
    (ReferenceInputsNotDisjointFromInputs …)`. The Smart Wallet, the Settings
    and both of our validators are Plutus V3.
  - The MeshJS builder does not write such a transaction at all: it keeps a
    UTxO that is spent out of the reference inputs, and the wallet's `Spend`
    then fails for lack of its Settings.
- **Rule.** Separate transactions:
  - Subscribe = `AddPermission`, then `propose`, then `apply` after the delay.
  - Revoke = `Revoke` (takes effect immediately), then `propose`, then `apply`.

  Splitting is safe in either order. A permission whose `puller` is not yet a
  member cannot be charged, because the wallet's M-of-N floor fails. A member
  without a permission cannot charge, because `pull_permissions` rejects it.
  Both are tested without a network (`off-chain/src/flow.test.ts`), and the
  second on the devnet too (`off-chain/src/happy-path.integration.test.ts`).

### D3. Parameter shapes

- **Status.** Approved. Section 3.1 lists the parameters in their final order.
- **Original rule.** `wallet_credential` (script hash) plus `wallet_nft`
  (policy and name); `settings_nft` (policy only).
- **Library.** The delegate helpers take `wallet: Credential` and
  `wallet_token_name: AssetName` and derive the NFT policy from the credential
  (**[A]** `smart_wallet/withdrawal.ak:39-44`, `236-261`), because the wallet
  NFT policy is the wallet script hash itself (**[A]**
  `smart_wallet/mint.ak:68`). Reading the Settings needs both the policy and
  the token name (**[A]** `settings/utils.ak:27-31`).
- **Proposal.** Parameters become `wallet: Credential`,
  `wallet_token_name: AssetName`, `owner_vkh`, `settings_policy: PolicyId`,
  `settings_token_name: AssetName`, `min_period_ms`, `max_permissions`. No rule
  changes.

### D4. Deregistration must also be a removal from the wallet

- **Status.** Approved.
- **Original rule.** Deregistration is allowed only if the Settings has
  `members == [owner]` and no pending change (section 3.4).
- **Library.** A delegate's `publish` is expected to accept
  `UnregisterCredential` only when the script is actually leaving the wallet
  in that transaction (**[A]** `smart_wallet/withdrawal.ak:73-93`; **[C]**
  `docs/smart-wallet/spec.md:242-249`, `363-366`). With the original rule
  alone, whenever `members == [owner]` anyone could deregister
  `pull_permissions` in a transaction that does not touch the wallet. The
  wallet could then no longer spend (the ledger rejects a withdrawal from an
  unregistered credential), and the 2 ADA stake deposit would be refunded to
  whoever sent that transaction.
- **Proposal.** Deregistration requires **both** conditions:
  `withdrawal.own_withdrawal_removed(self, wallet, wallet_token_name,
  own_hash)` is true, and the Settings read as a reference input has
  `current.members == [owner_vkh]` and `next == None` (**[A]**
  `settings/types.ak:14-18`). Our `publish` is written by hand, because
  `reference_publish` offers a hook for registration only (**[A]**
  `smart_wallet/withdrawal.ak:332-350`).

### D5. Inclusive upper bound

- **Status.** Approved.
- **Original rule.** `upper ≤ start + (p+1)·period_ms` (`Pull`, rule 4).
- **Library.** The reference period script distinguishes an inclusive upper
  bound from an exclusive one and requires a strict `<` when it is inclusive
  (**[A]**
  `smart_wallet/withdrawal_scripts/lovelace_spending_period_limit_logic.ak:86-91`).
- **Proposal.** Do the same: `upper < period_end` when
  `upper_bound.is_inclusive`, `upper ≤ period_end` otherwise. The same applies
  to `upper ≤ end`.

## 10. Known limitations

### L1. `pull_permissions` cannot veto an `UpdatePermissions`

Delegated `spenders` run on a wallet `Spend` only
([Q1](#q1-on-which-wallet-redeemers-do-delegated-spenders-run)). An
`UpdatePermissions` needs the `admin` alone, so the `withdraw` handler never
sees the owner taking `pull_permissions` out of `spenders`. If that happened
while merchants were still in `members`, the wallet would be left with nothing
but its M-of-N floor, and any of those merchants could drain it.

The only hook the script has on its own removal is `publish`. It uses it
twice:

- **On the way out.** The wallet core demands an `UnregisterCredential`
  certificate for every script that leaves **both** of its maps, on an
  `UpdatePermissions` (**[C]**
  `onchain/validators/smart_wallet/smart_wallet.ak:153-157`) and on a `Close`
  (**[A]** `smart_wallet/checks.ak:369-370`). `publish` rejects that
  certificate while `members ≠ [owner]`
  ([D4](#d4-deregistration-must-also-be-a-removal-from-the-wallet)).
- **On the way in.** A script listed in `depositors` as well could leave
  `spenders` with no certificate, and no code of ours would run. So `publish`
  refuses to register the script in a wallet whose output lists it in
  `depositors`. The wallet core has every script that is added to either map
  registered in the same transaction, with its `publish` handler run, both at
  mint (**[A]** `smart_wallet/mint.ak:77-78`) and on an `UpdatePermissions`
  (**[C]** `onchain/validators/smart_wallet/smart_wallet.ak:138-148`; **[A]**
  `smart_wallet/checks.ak:112-127`, `250-269`). The script can therefore never
  sit in `depositors`: not at mint, and not through a later update.

Together: while merchants are in `members`, no transaction that the wallet
accepts takes `pull_permissions` out of `spenders`. The second rule was added
on 11 December 2026; until then the dApp was trusted never to list the script
in `depositors`.

What is left of the limitation is where the protection lives: in the
certificate rules of the wallet core, not in a check of our own on the
`UpdatePermissions`. It holds for the reference `smart_wallet` validator of
ContractsLibrary v0.2.0, which is the one the dApp deploys. The dApp still
removes the script in order: it first proposes and applies
`members = [owner]`.

### L2. A credential registered ahead of the wallet blocks its creation

The wallet's mint must register each delegated script itself (**[A]**
`smart_wallet/mint.ak:77-78`). The library notes that the older registration
certificate, the one without a deposit field, needs no approval from the
script (**[A]** `withdraw_zero.ak:5-8`). Where the ledger still accepts that
certificate, anyone who learns a script hash before the wallet exists can
register that credential first, at the cost of the stake deposit, and the mint
transaction is then rejected.

This was tried on the Yaci devnet at protocol version 11, on 11 December 2026
(`off-chain/src/limitations.integration.test.ts`): a stranger registered the
credential of `owner_deposit` with the older certificate and no script ran,
and the ledger then refused the mint with `StakeKeyRegisteredDELEG`. It has
not been tried on preprod.

The library's reference scripts recover by deregistering and registering again
in the mint transaction. `pull_permissions` cannot: it accepts a
deregistration only while leaving a wallet
([D4](#d4-deregistration-must-also-be-a-removal-from-the-wallet)). The way out
is to mint from another seed UTxO, which changes the wallet hash and with it
the hash of both delegates. No funds are at risk: the wallet does not exist
yet.

Decided on 11 December 2026: this stays a known limitation and
`pull_permissions` is not changed for it. The off-chain code handles it
(`off-chain/src/tx/account.ts`):

- Where the provider says whether a stake credential is registered, the
  builder checks both credentials and refuses to build the mint. The Yaci
  indexer does not say, so there the refusal comes from the ledger when the
  mint is submitted, and `mintRefusedAsRegistered` recognises it.
- Either way the error (`CREDENTIAL_ALREADY_REGISTERED`) names the script and
  the seed that gave it its hash. The wallet is then minted again from another
  seed (`avoidSeeds`), which changes all three hashes. The Settings that was
  already launched is kept: it does not depend on the wallet's seed. The
  `account-create` command does this by itself.
- Each attempt costs the stranger a stake deposit that it cannot get back: a
  script credential is deregistered only with the script's approval.

## 11. Library verification (ContractsLibrary v0.2.0)

Source references:

- **[A]** = `input-output-hk/contracts-library-aiken` at tag `v0.2.0`, paths
  under `lib/contracts_library/`. After `just build` the same files are in
  `on-chain/build/packages/input-output-hk-contracts-library-aiken/lib/contracts_library/`.
- **[C]** = `input-output-hk/contracts-library` at tag `v0.2.0`. Its
  `offchain/meshjs/lib/src/` is shipped in
  `off-chain/node_modules/@contracts-library/meshjs/src/`. Both local copies
  were compared with the tags and are identical.

### Q1. On which wallet redeemers do delegated `spenders` run?

Only on `Spend`.

- `Spend` requires the M-of-N floor, every `spenders` script invoked, and a
  valid continuation (**[C]**
  `onchain/validators/smart_wallet/smart_wallet.ak:50-61`; the invocation
  check is line 52).
- `UpdatePermissions` requires only the `admin` (same file, `63-64` and
  `99-160`).
- `Deposit` invokes the `depositors`, not the `spenders` (**[A]**
  `smart_wallet/checks.ak:417`; **[C]** `docs/smart-wallet/spec.md:213`).
- `Close` requires the `admin`, the NFT burn and the deregistration of every
  delegate (**[A]** `smart_wallet/checks.ak:347-372`).

A delegate's `publish` handler does run on mint, on `UpdatePermissions` when
it is added or removed, and on `Close`.

### Q2. How does a delegate read and write its own `Data`?

- Current state, from the wallet input:
  `withdrawal.own_withdrawal_data_in(self: Transaction, wallet: Credential,
  wallet_token_name: AssetName, own_hash: ScriptHash) -> Data` (**[A]**
  `smart_wallet/withdrawal.ak:58-71`).
- Next state, from the wallet output: `withdrawal.own_withdrawal_data(..)`
  with the same signature (**[A]** `smart_wallet/withdrawal.ak:39-52`).
- The state changes **inside a wallet `Spend`**: the core only fixes the
  `spenders` key set and leaves each `Data` to its own script (**[A]**
  `smart_wallet/checks.ak:281-282`, `323`). Usage example: **[A]**
  `smart_wallet/withdrawal_scripts/spending_window_logic.ak:53-66`.
- It **cannot** change through `UpdatePermissions`: a kept script must carry
  byte-identical `Data` (**[A]** `smart_wallet/checks.ak:229-242`; **[C]**
  `onchain/validators/smart_wallet/smart_wallet.ak:143`,
  `docs/smart-wallet/spec.md:187-188`).

### Q3. How are `depositors` configured? Can a deposit require the owner's signature?

They are entries of the wallet datum, set at mint (**[A]**
`smart_wallet/mint.ak:72-82`) or by the `admin` through `UpdatePermissions`
(**[C]** `onchain/validators/smart_wallet/smart_wallet.ak:144-152`). Each one
must be invoked on every `Deposit` (**[A]** `smart_wallet/checks.ak:417`). A
signature can be required only by a depositor script that checks it; the
library ships none. See [D1](#d1-deposits-gated-by-the-owners-signature).

### Q4. Exact types

```aiken
// [A] smart_wallet/types.ak:21-29
pub type WalletDatum {
  spenders: Pairs<ScriptHash, Data>,
  depositors: Pairs<ScriptHash, Data>,
}

// [A] smart_wallet/types.ak:32-46
pub type SpendRedeemer {
  Spend                              // Constr 0 []
  UpdatePermissions { out_ix: Int }  // Constr 1 [out_ix]
  Deposit { out_ix: Int }            // Constr 2 [out_ix]
  Close                              // Constr 3 []
}

// [A] smart_wallet/types.ak:11-16, stored in the Settings `current` field
pub type WalletConfig {
  members: List<VerificationKeyHash>,
  threshold: Int,
}
```

The redeemer of a withdraw-0 delegate has no type imposed by the wallet. The
core only checks that a withdrawal keyed by the script exists (**[A]**
`smart_wallet/checks.ak:78-86`); the reference delegates declare
`_redeemer: Data` and ignore it (**[C]**
`onchain/validators/smart_wallet/withdrawal_scripts/spending_window.ak:31`).
The delegate defines its own redeemer type, and whoever builds the transaction
chooses the value. The library's builders always send `Constr 0 []` (**[C]**
`offchain/meshjs/lib/src/smart_wallet/withdrawal_scripts.ts:212-218`).

### Q5. Can a delegate's `publish` read reference inputs such as the Settings?

Yes. `publish` receives the whole `Transaction` (**[C]**
`onchain/validators/smart_wallet/withdrawal_scripts/spending_window.ak:20`),
and `get_settings_datum(self, settings_policy, settings_token_name)` reads
`self.reference_inputs` (**[A]** `settings/utils.ak:27-42`). Neither
`UpdatePermissions` nor `Close` restricts reference inputs. The read fails the
transaction if the Settings UTxO is missing, so the deregistering transaction
must add it as a reference input.

### Q6. What type are the Settings `members`?

Verification key hashes only: `members: List<VerificationKeyHash>` (**[A]**
`smart_wallet/types.ak:13`; **[C]** `docs/smart-wallet/spec.md:73-75`). The
Settings contract itself stores opaque `Data` (**[A]**
`settings/types.ak:14-18`); the wallet casts `current` to `WalletConfig`
(**[A]** `smart_wallet/utils.ak:28`).

### Q7. How does the `spending_window` e2e handle time on Yaci?

- Slot config is derived from the devnet tip: 1,000 ms slots, `zeroSlot = 0`,
  `zeroTime = tip.time·1000 − tip.slot·1000` (**[C]**
  `offchain/meshjs/e2e/src/devnet.ts:255-262`). "Now" is the tip's block time
  (`247-249`).
- The builder is created with `customNetwork({ systemStart: zeroTime,
  slotLengthMs, .. })`, so millisecond bounds convert to the devnet's slots
  (`419-432`).
- The test converts between slots and time with `startMs(slot) = zeroTime +
  (slot − zeroSlot)·slotLength` (**[C]**
  `offchain/meshjs/e2e/test/smart_wallet.e2e.test.ts:515-517`), takes
  `slot1 = unixTimeToEnclosingSlot(now)` (`559`), and builds the spend with
  `validFrom: startMs(slot1)` and `validUntil: startMs(slot1 + 30)`
  (`575-576`). The new state written to the datum is that same
  `startMs(slot1 + 30)` (`561`): bounds sit on slot starts so that the value
  the validator sees equals the value in the datum.
- Waiting for chain time is a poll on the tip (**[C]**
  `offchain/meshjs/e2e/src/devnet.ts:268-282`).

This project derives the same devnet clock in `off-chain/src/node.ts:150-180`
(`resolveNetwork`, from the scaffold), and its own range for a charge in
`off-chain/src/time.ts` (`pullWindow`): see
[section 12.3](#123-time).

### Q8. Which MeshJS builders can be used as they are?

Usable as they are (all in **[C]** `offchain/meshjs/lib/src/`):

| Need | Builder |
|---|---|
| Settings script and launch | `settingsScript`, `launchParts` (`settings/settings.ts:49-52`, `90-109`) |
| Propose and apply | `proposeParts`, `applyParts`, `proposalTiming` (`settings/settings.ts:134-225`) |
| Wallet script and mint, registering delegates | `smartWalletScript`, `walletMintParts` with `registerScripts` (`smart_wallet/smart_wallet.ts:53-62`, `129-156`) |
| Deposit | `walletDepositParts` with `depositorScripts` (`smart_wallet/smart_wallet.ts:173-191`) |
| Remove a delegate, close | `walletUpdatePermissionsParts`, `walletCloseParts` (`smart_wallet/smart_wallet.ts:271-336`), plus a `referenceInput` for the Settings |
| Register, deregister, invoke with a unit redeemer | `registerWithdrawalScript`, `deregisterWithdrawalScript` (`withdraw_zero.ts:37-60`), `invokeWithdrawalScript` (`smart_wallet/withdrawal_scripts.ts:212-218`) |
| Encoders | `walletDatumToData`, `walletConfigToData`, `walletSpendRedeemer` (`smart_wallet/datum.ts:52-72`), `addressToData`, `slotStart` (`common.ts:36-98`) |

Written by hand (all under `off-chain/src/`, see
[section 12](#12-off-chain-implementation)):

- Applying parameters to `pull_permissions` (and `owner_deposit`) from this
  project's own blueprint, and the encoders for `Permission`, the state list
  and the withdraw redeemers.
- The parts for `Pull`, `AddPermission` and `Revoke`. `walletSpendParts`
  invokes every spender with the fixed redeemer `Constr 0 []` and emits a
  single payout output with no datum (`smart_wallet/smart_wallet.ts:223-244`),
  so it cannot send `Pull { index }` or tag the `payee` output. The parts are
  plain lists, so the hand-written ones reuse the library's encoders and the
  MeshJS primitives (`spend.plutus`, `withdrawal.plutus`, `referenceInput`,
  `output`, `guard.pubKey`, `validity`).
- `OwnerSpend` can use `walletSpendParts` unchanged **if** it is declared as
  the first constructor of our redeemer type, so that it encodes as
  `Constr 0 []`.

### Q9. Compiled size of `smart_wallet`

5,780 bytes unparameterised (`smartWalletCode` in **[C]**
`offchain/meshjs/lib/src/smart_wallet/blueprint.ts:14`, and the same value for
`smart_wallet.smart_wallet.spend` in **[C]** `onchain/plutus.json`); 5,926
bytes after applying sample parameters with `smartWalletScript`. The Settings
script is 2,495 bytes. The transaction size limit on preprod and Yaci is
16,384 bytes.

### Implementation notes from the review

These do not change any rule, but the off-chain code has to respect them.

- **ADA headroom in the wallet.** A wallet `Spend` cannot add value to the
  continuation (**[A]** `smart_wallet/checks.ak:324`). `AddPermission` grows
  the datum and `Pull` can grow it by a few bytes, which raises the min-UTxO.
  The wallet must therefore already hold enough ADA for a full list of
  `max_permissions` entries. ADA can be added only by a `Deposit` or by the
  top-up of `UpdatePermissions` (**[C]**
  `onchain/validators/smart_wallet/smart_wallet.ak:132-135`). The library
  mints the wallet with 1.5 ADA, so the first deposit also brings that ADA.
  `lovelaceToDeposit` works out how much, each permission counted at its
  largest: about 2.8 ADA more for a list of 3 and 9.7 ADA more for a list of
  10. The minimum also grows with what the UTxO holds, so the tokens of the
  deposit itself are counted: a token the wallet does not hold yet adds its
  policy id, its name and its quantity (42 bytes for tUSDM, 0.18 ADA), and
  more of a token it holds can make the quantity take more bytes.
  `AddPermission` and `Pull` refuse, with the missing amount, when the wallet
  is short.
- **ADA headroom in the Settings.** The library's `proposeParts` and
  `applyParts` keep the value of the Settings UTxO, and its datum grows with
  every member and holds a second list while a change is pending. The launch
  therefore locks the ADA of the largest datum: the owner and
  `max_permissions` merchants, with a change of the same size pending.
- **A new proposal overwrites a pending one** without warning (**[A]**
  `settings/spend.ak:25-29`). When a change is already pending, the dApp must
  build the next `members` list from `next`, not from `current`.
- **`apply_delay` is in milliseconds** and counts from the upper bound of the
  proposing transaction (**[A]** `settings/spend.ak:52`): 60,000 in the demo.
- **Use the plain `settings` validator**, not `settings_typed`: the typed fork
  accepts only single-field values (**[A]** `settings/typed.ak:15-21`) and
  `WalletConfig` has two fields.
- **Never close the Settings before the wallet.** Every wallet `Spend` and the
  deregistration of `pull_permissions` read it; without it the funds are
  stranded (**[A]** `settings/spend.ak:106-112`).
- **A merchant can charge only after `apply`.** Until the merchant is in
  `members`, the wallet's floor rejects its signature.

## 12. Off-chain implementation

The off-chain code is a TypeScript library, `off-chain/src/`, built on MeshJS 2
and on the library's own MeshJS parts. A development CLI and the tests sit on
top of it; the frontend will use the same functions from a browser.

### 12.1 Shape of the API

Every operation is a function that builds an **unsigned** transaction from
data. It takes:

- a MeshJS `TxBuilder`, which carries everything that depends on the network:
  its slot clock (a `customNetwork` on a devnet), its protocol parameters and
  cost models (read through its provider, or given to it), and its script
  evaluator. Nothing about a network is fixed in the code;
- the payer as data: an address and its UTxOs, in any form a provider, a Mesh
  wallet or a CIP-30 wallet returns them;
- the parameters of the operation;
- the state of the account, as read from the chain.

It returns the transaction's CBOR with its hash, fee, size, execution units
and the key hashes that must sign it. No builder takes a mnemonic or a wallet
object, and with fixed parameters a build needs no network at all: the unit
tests build a whole account flow in memory.

Signing and submitting are a separate layer (`sign.ts`). The same call signs
with a mnemonic wallet in Node and with the CIP-30 API of the user's wallet in
a browser, which is asked for a partial signature. A transaction can also be
handed over as CBOR and signed elsewhere (`restoreTx`).

What cannot be done is refused before anything is built, with an error
(`OneSignError`) that carries a code and, where it helps, the time or the
amount that would make it possible.

| Operation | Function | Signed by | Transaction parts |
|---|---|---|---|
| Derive an account | `instantiate(params, networkId)` | none: pure | — |
| Read the state | `fetchAccountState(fetcher, instance, clock)`; `decodeAccountState` from two UTxOs | none | — |
| Create the account | `buildCreateAccount`: `buildLaunchSettings`, then `buildMintWallet` | owner | library: `launchParts`, `walletMintParts` |
| Deposit | `buildDeposit` | owner | library: `walletDepositParts`, plus the owner as a required signer |
| Add a permission | `buildAddPermission` | owner | written here |
| Change the members | `buildProposeMembers`, `buildApplyMembers` | owner | library: `proposeParts`, `applyParts` |
| Charge | `buildPull` (the parts alone: `pullParts`) | merchant | written here |
| Revoke | `buildRevoke` | owner | written here |
| Pay a third party | `buildOwnerPay` | owner | library: `walletSpendParts` |
| Mint the test token | `buildMintTusdm` | team | a native-script mint |

`Pull`, `AddPermission` and `Revoke` share one hand-written assembly
(`tx/common.ts`, `walletSpendParts`): the wallet input with the library's
`Spend` redeemer, the zero-lovelace withdrawal of `pull_permissions` with our
redeemer, the Settings UTxO as a reference input, the required signer, and
the wallet's continuation. A charge adds the output to the `payee`, whose
inline datum is the `OutputReference` of the wallet input, and a validity
range inside the current period. The fee, the collateral and the ADA of the
payee's output come from the merchant's own inputs.

### 12.2 The account

An account is defined by six values, `AccountParams`: the owner's key hash,
the seed UTxO of its Settings, the apply delay, the seed UTxO of its wallet,
`min_period_ms` and `max_permissions`. `instantiate` derives everything else
from them: the four scripts, their hashes, the wallet and Settings addresses
and the reward addresses of the two delegates. The wallet's NFT is named
`OneSign`. These values are public; whoever builds a transaction for the
account, a merchant included, needs them.

The state of `pull_permissions` is read from the wallet datum and written back
from the same data: a charge changes one integer of one entry and re-encodes
nothing else. The encoders are tested against the bytes Aiken serialises the
same values to (`codec.test.ts`, `on-chain/lib/onesign/encoding.test.ak`).

### 12.3 Time

"Now" is the time of the chain's latest block, never the local clock: a
validity range that starts ahead of the node's slot is rejected.

- **Charge.** `pullWindow` (`time.ts`) decides, from the permission and the
  time alone, whether the current period can be charged and with which range.
  The range starts at the slot holding "now" and lasts two minutes by default
  (one slot at least), cut short at the end of the period and at `end`. Both
  bounds are finite and sit on slot starts, so the script reads exactly the
  values the builder chose. A period already charged, a permission that has
  not started or has ended, and a period with less than a slot left are
  refusals, each with the first slot of the next period that can be charged.
  A caller can also ask that a minimum of the period be left (`minWindowMs`),
  so that a transaction is not built only to expire on its way to a block.
- **The collector charges at the start of each period.** A charge is valid
  only inside its own period, and a period that went by without one cannot be
  collected later (rule 1 of section 1): being late costs the merchant that
  period. So a collector schedules each charge for the moment its period
  opens, not for some time within it. The state read from the chain says when
  that is: for each permission, the next period that can be charged and its
  first slot (`charge.chargeableFrom`). A collector that arrives with less
  than `minWindowMs` of the period left does not send a transaction that
  would expire on its way to a block: the builder refuses with
  `PERIOD_ENDING` and names the start of the next period. The CLI's `pull`
  asks for 5 seconds on a devnet and 60 seconds on a public network.
- **Add a permission.** The transaction is valid for three minutes by
  default, and `start` defaults to the current slot, well within the ten
  minutes the script allows before the upper bound.
- **Members.** The delay before an apply counts from the end of the
  proposal's validity, so a proposal is kept short: with `apply_delay = 0`,
  the apply has to wait for that window alone. The library accepts any
  `apply_delay`, negative ones included; the demo uses 60 s and the tests 0.

### 12.4 What the transactions cost

Measured on the Yaci devnet (protocol version 11, 16,384-byte transactions)
by `happy-path.integration.test.ts`, on 11 December 2026. Sizes are of the
signed transactions. No reference scripts are used: every transaction carries
the scripts it runs. Execution units and fees move by a few percent from one
run to the next, with the hashes involved.

| Transaction | Bytes | Fee (lovelace) | Memory | CPU steps |
|---|---|---|---|---|
| Create account 1/2: launch the Settings | 3,251 | 308,189 | 115,919 | 42,645,299 |
| Create account 2/2: mint the wallet | 13,654 | 800,427 | 548,803 | 174,809,957 |
| Deposit | 8,506 | 577,782 | 593,314 | 192,814,815 |
| Add a permission | 12,062 | 758,468 | 886,030 | 294,522,372 |
| Propose members | 3,330 | 313,383 | 133,113 | 52,719,499 |
| Apply members | 3,278 | 309,226 | 112,288 | 43,457,798 |
| Charge (`Pull`) | 12,225 | 776,225 | 1,014,594 | 338,441,548 |
| Revoke | 11,886 | 747,967 | 859,139 | 277,790,986 |
| Pay a third party | 11,993 | 741,946 | 725,975 | 235,559,697 |

A charge uses about 6% of the memory and 3.4% of the CPU a transaction may
use on that network (16,500,000 and 10,000,000,000), and three quarters of
its size. The mint of the wallet also pays two stake deposits of 2 ADA, one
per delegate. These figures are for a wallet that holds one permission; each
further permission adds its own bytes to the wallet datum, which every wallet
transaction carries once, in its output.

**How many permissions a wallet can hold.** `max_permissions` is a parameter
of each account. The CLI, the demo and the preprod deployment use 3
(`DEFAULT_MAX_PERMISSIONS`), and 10 is the most that is practical. What
bounds it is the size of a transaction: every transaction that spends the
wallet carries the two scripts it runs (11,119 of the 16,384 bytes it may
take) and writes the whole list back, in the inline datum of the wallet's
continuation. Measured on 11 December 2026 with the builder of the unit tests
(no network, a payer with a single input, one signature):

| Permissions in the wallet | Charge, permissions like the demo's | Add one, permissions at their largest |
|---|---|---|
| 1 | 12,232 bytes | 12,122 bytes |
| 3 | 12,583 bytes | 12,564 bytes |
| 10 | 13,808 bytes | 14,111 bytes |
| 19 | 15,383 bytes | 16,100 bytes |
| 24 | 16,258 bytes | does not fit |

- A permission like the demo's (a base address as `payee`, tUSDM, no `end`)
  adds 175 bytes to every wallet transaction; one at its largest (an asset
  name of 32 bytes, an `end`, amounts and times of 8 bytes) adds 221.
- The limit is hit at the 25th permission of the first kind (a charge would
  take 16,437 bytes) and at the 20th of the second (a payment by the owner
  would take 16,428).
- With 10 permissions a charge takes about 14 KB. The 2 KB left are for what a
  real payer adds and these measurements do not have: more inputs, tokens in
  its change, a second signature. That margin is why 10, and not 19, is the
  ceiling to stay under without reference scripts.
- Execution units are not what bounds the list: adding the 24th permission
  uses 3.2 M of the 16.5 M memory units a transaction may use.
- The wallet also has to hold the ADA of its largest datum: about 4.3 ADA for
  a list of 3 and 11.2 ADA for a list of 10, and 0.18 ADA more once it holds
  tUSDM ([section 11](#implementation-notes-from-the-review)).

A longer list calls for reference scripts, which take the two scripts out of
every transaction. They are out of scope (section 7).

### 12.5 Tests

- **Types.** `npm test`, which every `just test` runs, first type-checks
  everything under `off-chain/src/`, the tests and their support included
  (`tsconfig.test.json`): the build leaves the tests out and the test runner
  does not check types. A type error fails the run before any test starts.
- **Without a network** (`just test-off-chain`): the encoders against Aiken's
  bytes; the validity range of a charge at the start, the middle and the last
  slot of a period, and for a period already charged; `instantiate`; the
  decoding of an account; and `flow.test.ts`, which builds every transaction
  of an account in memory. The builder runs the compiled Smart Wallet,
  Settings, `pull_permissions` and `owner_deposit` with its local evaluator,
  so a charge by a merchant that is not a member, a second charge in a period,
  a charge after a revocation and a deposit the owner did not sign fail to
  build there, each by the script that should reject it. `deposit.test.ts`
  fills a wallet with permissions at their largest after a deposit that
  brings its first token, and shows that the list ends one permission short
  when the ADA is worked out without counting that token.
- **On a devnet** (`just test`, which starts a throwaway Yaci devnet):
  `happy-path.integration.test.ts` creates an account, mints and deposits
  tUSDM, subscribes to a merchant, charges periods 0 and 1, revokes, and pays
  a third party, with a 20-second period. The second charge in a period and
  the charge after the revocation are refused twice: by the scripts when the
  builder evaluates them, and by the node (`ValidationTagMismatch`) for a
  transaction built without evaluating. `limitations.integration.test.ts`
  checks [D2](#d2-subscribe-and-revoke-in-one-transaction) and
  [L2](#l2-a-credential-registered-ahead-of-the-wallet-blocks-its-creation).
- **The battery of attacks**, on the same devnet:
  `attacks.integration.test.ts` sets up a wallet subscribed to two merchants
  and a second wallet subscribed to one of them, and submits one transaction
  per attack. Each is built without evaluating its scripts, so that it reaches
  the node, and the test checks that the node refuses it, which script or
  which rule of the ledger refused it, and that the wallet UTxO is still the
  same. [security.md](security.md) lists the attacks, the rule that closes
  each and what refused it.

### 12.6 Development CLI

`off-chain/Justfile` has one recipe per operation, each a thin layer over the
builders: `account-create`, `mint-tusdm`, `deposit`, `subscribe`, `pull`,
`revoke`, `pay` and `status`. They sign with the mnemonics of `off-chain/.env`
(`MNEMONIC_USER`, `MNEMONIC_MERCHANT_B`, `MNEMONIC_MERCHANT_C` and
`MNEMONIC_TEAM`, the key of the tUSDM policy), which is not committed, and
keep the account's parameters in `off-chain/account.json`.

`subscribe` takes an optional start for period 0 of the plan: a number of
milliseconds from now, or a time. By default period 0 starts with the
permission. That suits a devnet, where the apply follows in seconds, and not
a public network: the merchant can charge only after the apply, which comes
after the proposal's validity (two minutes there) and the delay, so a period
of a few minutes that started with the permission is over, or nearly, before
its first charge.

Three more recipes look after those four wallets. `wallets` makes a test-only
mnemonic for every role that has none, writes it to `off-chain/.env` once
`git check-ignore` has confirmed that git ignores the file, and prints the
address of each wallet, never a mnemonic. `balances` shows the ADA and the
tUSDM each one holds on preprod, read through Demeter with the
`DEMETER_API_KEY` of the same file. `send-ada` pays ADA from one of them to
another: the preprod faucet funds one address a day, so the wallet it funded
funds the others.

`record-deployment` and `verify-deployment` write and check the record of an
account on a public network ([section 12.7](#127-deployment-on-preprod)).

### 12.7 Deployment on preprod

One account is deployed on preprod, for the demo of
[section 5](#5-demo-preprod-three-team-wallets-user-a-merchant-b-merchant-c).
It was made on 11 December 2026 with the development CLI, signing with the
four test wallets, and left where step 3 of the demo ends: merchant B has
charged period 0 of its plan and the wallet holds 80 tUSDM. Nothing was
revoked, and merchant C has no permission yet.

| Parameter | Value |
|---|---|
| `apply_delay` | 60,000 ms |
| `min_period_ms` | 60,000 |
| `max_permissions` | 3 |
| Merchant B's plan | 20 tUSDM every 300,000 ms (5 minutes), with no end; period 0 started on 11 December 2026 at 03:10:00 UTC |

**There is no single protocol address.** `pull_permissions` and
`owner_deposit` take the wallet's credential and the owner's key as
parameters ([section 3.1](#31-parameters-one-instance-is-compiled-per-wallet)),
and the Smart Wallet and its Settings are each made unique by a seed UTxO, as
the library designs them. Every account therefore has its own four script
hashes and its own addresses: what is deployed is an account, not a contract
that all users share.

**The record.** `deployments/preprod.json` holds the six parameters of the
account, the hash and the reward address of its `pull_permissions` and
`owner_deposit`, the address and the NFT of its wallet and of its Settings,
the tUSDM policy with the key hash that signs it, the permission as it was
added, and the hash of each transaction with a link to an explorer. It also
holds the hash of each validator as the blueprint states it, before any
parameter, and the compiler that made the blueprint.
`just record-deployment` (in `off-chain/`) writes it from
`off-chain/account.json`, after reading the account and each transaction
from the chain. It holds public chain data only.

**The check.** `just verify-deployment` builds the validators, applies the
recorded parameters to the blueprint, and compares every script hash, policy
and address with the recorded ones (`checkDeployment`). Once the
dependencies are installed it uses no network, and it needs no key and no
mnemonic, so anyone with the repository can run it, and then look the same
values up on an explorer. It fails when a validator or a parameter is not
the one the account was made from: after a change to a validator, the
account has to be deployed again. It was tried both ways on 11 December
2026: with IP networking denied by a sandbox it passes, and with one constant
of `pull_permissions` changed it fails on that validator's hashes alone. The
same source can compile to other bytes under another version of Aiken
(`on-chain/aiken.toml` names v1.1.24), so on a failure the check names both
compilers when they differ.

**What the transactions cost there.** Sizes and fees as the chain records
them, read back through Demeter. Preprod was at protocol version 11, with the
limits of the devnet except for memory (17,500,000 units for a transaction):

| Transaction | Bytes | Fee (ADA) |
|---|---|---|
| Mint tUSDM for one recipient | 408 to 414 | 0.173641 |
| Create account 1/2: launch the Settings | 3,254 | 0.308629 |
| Create account 2/2: mint the wallet | 13,661 | 0.800779 |
| Deposit (100 tUSDM and 3.01257 ADA) | 8,513 | 0.579073 |
| Add a permission | 12,161 | 0.763817 |
| Propose members | 3,431 | 0.317461 |
| Apply members | 3,377 | 0.313626 |
| Charge (`Pull`) | 12,230 | 0.778000 |

The charge used 1,033,672 memory units and 344,123,126 CPU steps, within 2%
of what it used on the devnet
([section 12.4](#124-what-the-transactions-cost)).

**Time on a public network.** Most transactions were in a block within a
minute of being submitted; one waited more than two minutes for the next
block. Subscribing took about four minutes:
the permission was in a block at 03:00:01 UTC and the proposal at 03:00:28;
the proposal could be applied from 03:03:11 (its two minutes of validity,
then the delay of one), and the apply was in a block at 03:03:42. A
five-minute period that had started with the permission would have had about
a minute left by then, too little for a charge to be built and land. So the
plan was given a start, 03:10:00 UTC, on a round five minutes: its periods
open at :00, :05, :10 and so on, which is also easier to follow in a live
demo. The charge of period 0 was in a block at 03:10:16. A dApp should do the
same and start a plan when the merchant can first charge it, not when the
user signs.
