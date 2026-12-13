# OneSign — design specification

Direct debit for Cardano: a merchant pulls a capped amount each period from the
user's wallet, and the user revokes with one signature.

This document is the specification the code is reviewed against, and it
describes OneSign **as built**: what the tag `v1.0-hackathon` of this
repository holds, on 11 December 2026.

- Sections 1–8 state the design, with the deviations applied.
- Section 9 lists the deviations: the points where ContractsLibrary v0.2.0, or
  the demo as it was built, did not allow a rule as it was first written. Each
  entry keeps the original rule next to what was built. Where a deviation and
  sections 1–8 disagree, the deviation is what the code does.
- Section 10 lists the known limitations.
- Section 11 records what was checked in the library and where.
- Section 12 describes the off-chain code, with what its transactions cost,
  and the account deployed on preprod.
- Section 13 describes the web frontend, which sends those transactions from a
  browser.

**Status: as built.** `pull_permissions` and `owner_deposit` are implemented
and unit-tested in `on-chain/` (section 3.6). The off-chain builders are
implemented in `off-chain/`, and the happy path runs end to end on a local
devnet, next to the compiled Smart Wallet and Settings (section 12). So does
the battery of attacks, each one submitted to the node and refused:
[security.md](security.md) lists them. One account is deployed on preprod,
recorded in `deployments/preprod.json` and checked against the source by
`just verify-deployment` (section 12.7); since 13 December 2026 a collector
runs on GitHub Actions every 5 minutes to charge it (section 6). The web frontend reads an account
from preprod and sends every transaction of it from a browser, signed by the
person's CIP-30 wallet; its whole flow ran in a browser against preprod, with
real transactions, on 11 December 2026 (section 13).

## 1. Security rationale

Each rule in this design exists to close one attack or problem.

| # | Attack or problem | Rule |
|---|---|---|
| 1 | The merchant collects past periods by backdating the `lower_bound` | Both bounds of the validity range are finite and fall **in the same period**. Since the ledger requires `lower ≤ now < upper`, the only chargeable period is the current one |
| 2 | An owner-mode "sign-up" that accepts any transition can drain the wallet | Owner mode is split into redeemers with rules: `AddPermission` and `Revoke` move no value and validate the fields; `OwnerSpend` moves value but does not touch the state. The sign-up transaction is built by our dApp, never by the merchant |
| 3 | If `pull_permissions` is removed while merchants are still in `members`, any of them can drain the wallet | `publish` rejects deregistration while `members ≠ [owner]`. The dApp never removes the script without first removing the merchants, and on revocation it also proposes removing the merchant from `members`. Account exit (`buildCloseWallet`, then `buildCloseSettings`, exposed in the CLI as `close-account` and in the web app) enforces this order |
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
   Both comparisons are strict (`<`) when the upper bound is inclusive
   ([D5](#d5-inclusive-upper-bound)).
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
- **Deregistration:** only in a transaction that takes the script out of the
  wallet, and only if the Settings, read as a reference input, has
  `members == [owner]` and no pending change
  ([D4](#d4-deregistration-must-also-be-a-removal-from-the-wallet)). The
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

1. **Create account** (user), two transactions and a deposit:
   1. `launch` the Settings with members = [user], threshold 1.
   2. Mint the Smart Wallet with `spenders = [pull_permissions]` and
      `depositors = [owner_deposit]`, registering both
      (`registerScripts`; [D1](#d1-deposits-gated-by-the-owners-signature)).
   3. Deposit tUSDM and ADA.
2. **Subscribe** (user, built by the dApp), three transactions
   ([D2](#d2-subscribe-and-revoke-in-one-transaction)):
   1. `AddPermission`.
   2. `propose` members = [user, merchant].
   3. Once `apply_delay` has passed, `apply`.
3. **Charge** (merchant): `Pull`.
4. **Revoke** (user), three transactions
   ([D2](#d2-subscribe-and-revoke-in-one-transaction)): `Revoke`, with which
   the permission dies immediately; then `propose` and, after the delay,
   `apply`, which take the merchant out of `members`.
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

As built: steps 1 to 3 are the account deployed on preprod
([section 12.7](#127-deployment-on-preprod)). Of the seven attacks of step 4,
three are sent to preprod by the off-chain CLI,
`just -f off-chain/Justfile attack <double|over|elsewhere>`
([D6](#d6-three-of-the-demos-attacks-are-sent-from-the-cli)); all seven
are submitted to a node and refused in the battery of
[security.md](security.md). Since phase 6g any wallet can also be a merchant
of its own plans, from the app's "Mi negocio"
([D7](#d7-merchants-make-their-own-plans-and-the-app-speaks-plainly)). Steps 6 and 7 ran in a browser on preprod on a
second account, with merchant C and a payment of 5 tUSDM
([section 13.6](#136-tests)), and two merchants charging one wallet (step 5)
is test 16 of that battery.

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

As built, the collector has a first version, for the demo alone, since
13 December 2026. `just -f off-chain/Justfile collect`
(`off-chain/src/collect.ts`, [section 12.6](#126-development-cli)) charges
merchant B's plan on the demo account of `deployments/preprod.json`, and
`.github/workflows/collector.yml` runs it every 5 minutes on GitHub Actions,
with merchant B's key as a secret of the repository
([security.md](security.md#the-collector)). What it does:

- each run charges the current period when it is open, was not charged and the
  wallet holds the amount, and otherwise says when the next charge is due, or
  that the balance is too low;
- it never charges a period that is over: GitHub delays and skips some
  scheduled runs, and a period that no run reaches in time is lost, which is
  what protects the user;
- a second run in the same period does nothing, a charge that another
  transaction made first is detected, and a network error is retried once.

Its first charge from GitHub Actions, in a run started by hand on 13 December
2026, is
[`9fed0253…`](https://preprod.cexplorer.io/tx/9fed02535711b3cc5c85147d1e311d7987b51fcfb032b9a30415e6b2f75eb987),
period 659.

What it does not do, and what the product adds on top: charge more than one
permission of one account, named in a record; find a merchant's customers by
itself; start from My business for any merchant; keep the accounting; send
webhooks; and tell the merchant that a user revoked (a run then ends with
"nothing can be collected" and a failed exit). A balance that is too low is
not tried again within a run: the next run tries again.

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
  Justfiles, the `devnet/` component, and in `off-chain/` the blueprint
  bundling and the environment and provider set-up of `src/node.ts`. Its
  example contract was removed, with its off-chain code, tests and spec.
- The transactions are built, evaluated and signed with
  [MeshJS](https://meshjs.dev) (`@meshsdk/core` 2.0.1), and the local devnet
  is [Yaci DevKit](https://devkit.yaci.xyz).
- The on-chain code builds on the Aiken standard library
  ([`aiken-lang/stdlib`](https://github.com/aiken-lang/stdlib) v4.0.0). The
  property tests use [`aiken-lang/fuzz`](https://github.com/aiken-lang/fuzz)
  v3.0.0, which no validator imports.
- The web frontend is built with React, Vite, Tailwind CSS, Recharts and
  Lucide; [frontend/README.md](../frontend/README.md#third-party-code) lists
  each dependency with its licence.

## 9. Deviations

Points where ContractsLibrary v0.2.0 did not allow a rule as it was first
written. Each entry gives the original rule, what the library does, and the
change that was proposed. D1 to D5 were approved on 10 December 2026 and are
implemented: each proposal is the rule, and sections 1–8 state it. Source
references are explained in
[section 11](#11-library-verification-contractslibrary-v020). D6 to D8 are of
another kind: they are where the demo and the app as built differ from
section 5 and from the references of a phase, and the library has no part in
them. D9 is where the hosted app departs from section 13's provider: it reads
the chain through a proxy of its own. D10 is where it departs from section
13.2's wallet: on preprod, the page can hold a test wallet of its own.

### D1. Deposits gated by the owner's signature

- **Status.** Approved and implemented in
  `on-chain/validators/owner_deposit.ak`.
- **Original rule.** `depositors` = the user's signature (section 2 as first
  written; attack 6 in section 1).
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
  transaction (section 4 as first written, transactions 2 and 4).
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
  member cannot be charged by its puller alone, because the wallet's M-of-N
  floor needs a member's signature. It can be charged from its `start` as soon
  as any member co-signs; the owner cannot be that member, because `Pull`
  refuses the owner's signature. The app sets `start` after the delay, so a
  subscription made from the app without interruption has no early window. A
  member without a permission cannot charge, because `pull_permissions`
  rejects it. Both are tested without a network (`off-chain/src/flow.test.ts`),
  and the second on the devnet too
  (`off-chain/src/happy-path.integration.test.ts`).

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
  `members == [owner]` and no pending change (section 3.4 as first written).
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
- **Original rule.** `upper ≤ start + (p+1)·period_ms` (`Pull`, rule 4, as
  first written).
- **Library.** The reference period script distinguishes an inclusive upper
  bound from an exclusive one and requires a strict `<` when it is inclusive
  (**[A]**
  `smart_wallet/withdrawal_scripts/lovelace_spending_period_limit_logic.ak:86-91`).
- **Proposal.** Do the same: `upper < period_end` when
  `upper_bound.is_inclusive`, `upper ≤ period_end` otherwise. The same applies
  to `upper ≤ end`.

### D6. Three of the demo's attacks are sent from the CLI

- **Status.** As built on 11 December 2026 in the browser; moved to the
  off-chain CLI on 13 December 2026 (phase 6g), when the app's Security view
  was removed. Nothing on chain depends on it.
- **Original rule.** Step 4 of the demo (section 5) shows seven attacks
  rejected on screen.
- **What was built.** `just -f off-chain/Justfile attack <double|over|elsewhere>`
  sends three of them to preprod from merchant B's wallet (or C's, with
  `--merchant c`) against the demo account: a second charge in a period, a
  charge of more than the amount, and a charge to another address
  ([section 13.4](#134-the-attacks-from-the-cli)). It prints who refused each
  and the account's balance before and after.
- **Why.** The app is for people who have never used crypto, and a page of
  attacks is not theirs; the attacks are for whoever checks the contracts,
  who has a terminal. Each of the three is the honest charge with one thing
  changed, so one wallet sends it. The others need more than one wallet has at
  hand: a fee taken from the wallet's ADA is a continuation written by hand, a
  batch of two wallets needs a second account and reference scripts published
  beforehand, a charge by C needs a second merchant's wallet, and a clock set
  back is refused by the ledger before any script runs. All seven, and eight
  more, are submitted to a node and refused in the battery of
  [security.md](security.md).

### D7. Merchants make their own plans, and the app speaks plainly

- **Status.** As built on 13 December 2026 (phase 6g). Nothing on chain
  changed: the validators deployed on preprod are the same
  (`just verify-deployment`).
- **Original rule.** Section 5 has two fixed plans, B's and C's, and a
  merchant view where a merchant picks a customer's account.
- **What was built.** Any wallet can be a merchant. In "Mi negocio" it makes
  a plan (a name, a price in tUSDM or tTEST, and a frequency) and gets a link
  and a QR code. The link carries the plan itself, as base64url JSON, so no
  server keeps it; whoever opens it subscribes to exactly that plan. The
  merchant learns of a customer from the link the app gives the customer once
  subscribed, or by itself when both used the same browser. Before a charge
  the app matches the customer's permission to one of the merchant's plans by
  every term, and passes those terms to `buildPull`, which refuses with
  `TERMS_MISMATCH` when the permission is not that plan (OS-02, OS-23). The
  demo's two plans stay, as "sample plans" of B and C.
- **Test money.** A "Conseguir saldo de prueba" button mints 100 tTEST to the
  connected wallet, on preprod only, under a native policy with no conditions
  (`off-chain/src/tx/faucet.ts`); no validator was redeployed for it.
- **Words.** The interface has no word of the protocol outside a "Más
  detalles" disclosure: a permission is a subscription, a period is "cada
  mes", a revocation is "Cancelar suscripción", tUSDM and tTEST are "dólares
  de prueba". `frontend/src/i18n/copy.test.ts` enforces it.
- **Why.** The goal of the phase: someone who never used crypto understands
  what OneSign is in five seconds and subscribes, charges or cancels without
  reading a technical word, with no server of ours in between.

### D8. The app moves with the hand, and confirms with a slide

- **Status.** As built on 13 December 2026 (phase 6h). No transaction and no
  validator changed: the app builds what it built before, and the validators
  deployed on preprod are the same (`just verify-deployment`). How it looks
  and moves is in [design-system.md](design-system.md).
- **References.** A video of a banking app (a balance with two pills, a sheet
  of transactions, cards that grow into a screen of their own, a modal sheet
  with a large amount and a keypad, a slide to confirm, a circle that fills the
  screen) and a sidebar of glass.
- **Navigation.** On a desktop the four places are a sidebar of glass on the
  left instead of the tabs at the top of phase 6g, as the phase asked. At rest
  it shows only its icons; it opens over the content, without moving it, when
  a mouse rests on it (after 120 ms; it closes 300 ms after the mouse leaves),
  when the keyboard's focus enters it, or at a tap of its logo on a touch
  screen, and Escape closes it. It has no pin to keep it open. On a phone and
  a tablet the bottom bar of 6g is a floating pill.
- **The success comes after the chain.** In the video the circle fills the
  screen as soon as the finger lets go. In OneSign the slide sends the
  transaction to be signed, the dialog stays open and says how it stands, and
  the circle grows from where the slider was let go only once the chain has
  confirmed: a payment that says "enviados" before it is on chain could be
  false. A failure brings the slider back, with no circle.
- **"Pagás por mes".** The video's card of spending is the cost of the running
  subscriptions. It is for a month only when every running plan charges once
  a day or less often: the demo's plan charges 20 dollars every 5 minutes, and
  its month would read as 172,800 dollars, a figure nobody pays. Then the span
  is the longest period among the plans ("Pagás cada 5 minutos $20,00").
- **Enviar.** The keypad of its own is on a phone only, where it keeps the
  phone's keyboard away; on a desktop the keyboard types. It has no + − × ÷,
  which the phase made optional. The people offered first are those the
  account paid lately, read from its history: there is no address book, and
  anyone else is an address typed or pasted.
- **The wallet stays.** The subscriptions peek out of the leather wallet of
  6g on every width, instead of as cards at the right edge of a phone's
  screen; tapping one flies it to its place in Suscripciones, the app's one
  view transition (where a browser has none, the next page fades in). A
  change of tab moves only the page that comes in, under the navigation.
- **The app opens with its mark.** A splash, the mark alone on the canvas,
  from the first paint until the app has drawn itself and the wallet of the
  last visit is back (600 ms to 1.5 s), so the first page is the right one;
  then the balance and the other figures of the home count up from zero, once
  per visit. With reduced motion, neither: the app and its figures at once.
- **Not run.** The browser test on preprod (`e2e-preprod`) presses
  "Continuar" between the two steps of Enviar now, and waits for the splash
  to go after opening a page, and has not been run since:
  the demo account is only charged by B and topped up by the user. The slider
  and the success screens are checked by `just -f frontend/Justfile e2e-ui`
  on the development page; Enviar's two steps and its keypad were tried in a
  headless Chrome on the demo account read from preprod, without signing. A
  browser without View Transitions and a real touch screen were not tried.
- **Why.** The goal of the phase: the app follows the hand, and what moves
  money is a gesture that does not happen by accident and that a keyboard and
  a screen reader can make too.

### D9. The hosted app reads preprod through a proxy of its own

- **Status.** As built on 13 December 2026 (phase 6i). The app is published on
  Cloudflare Pages at <https://onesign.pages.dev> with `just deploy-web`. No
  transaction and no validator changed (`just verify-deployment`).
- **The rule as written.** Section 13: the page reads the chain and submits
  through the provider of `frontend/.env`, with its key, which Vite writes into
  the bundle. Served to the public, that gives the key away (OS-05 in
  [audit.md](audit.md)).
- **What was built.** A third provider, `VITE_PROVIDER=proxy`, takes no key:
  the page reads `/api/chain/<path>` on its own origin with MeshJS's
  `BlockfrostProvider`. A Cloudflare Pages Function
  (`frontend/functions/api/chain/[[path]].ts`, logic in
  `frontend/server/chainProxy.ts`) forwards each request to Demeter's
  Blockfrost-compatible API for preprod, with the key the project holds as the
  secret `DEMETER_API_KEY`, set by its owner with `wrangler pages secret put`.
  The published bundle carries no key, and its policy's `connect-src` is
  `'self'` alone; the same policy goes out as an HTTP header (`dist/_headers`)
  with `frame-ancestors 'none'`.
- **What it lets through.** Only what the app asks Blockfrost for, read from the
  code: `GET` of `blocks/latest`, `epochs/latest/parameters`,
  `addresses/<addr>/utxos[/<unit>]`, `txs/<hash>/utxos`,
  `assets/<unit>/transactions`, `accounts/<stake address>`,
  `scripts/<hash>[/cbor|/json]` (MeshJS reads a UTxO's reference script with
  it), with the query parameters `page`, `count` and `order`, and `POST
  tx/submit` with a body of 32 KiB at most. Addresses must be preprod ones.
  Script evaluation runs in the page (MeshJS's offline evaluator), so no
  evaluation endpoint is served. Anything else is answered 404 without reaching
  Demeter. The provider's answers, errors included, go back with their status
  and body, so the app's messages read them as before; the key is never part
  of an answer and nothing is logged.
- **What it does not do.** It limits what can be asked, not how often: anyone
  can read preprod through it and use up the quota of the key behind it, as
  with any public app that reads a chain for its visitors. Nothing is cached.
  Local development still reads the key of `frontend/.env.local`.
- **Why.** So that anyone can open the app from a link and use it with their
  own wallet, without the project's key in their browser.

### D10. A test wallet kept in the page, on preprod only

- **Status.** As built on 13 December 2026 (phase 6k). No validator and no
  transaction changed (`just verify-deployment`).
- **The rule as written.** Section 13.2: the person's CIP-30 wallet signs, and
  the keys never leave the wallet. A browser with no wallet extension (Safari,
  a phone, any browser where none is installed) was told to install Lace or
  Eternl, and could try nothing.
- **What was built.** Another way to connect, "Use a test wallet in this
  browser", on preprod or preview only (`TEST_WALLET_ENABLED`,
  `frontend/src/lib/testWallet.ts`): anywhere else neither the button nor the
  code that makes the wallet works. The page generates 24 words (BIP-39, 256
  bits), keeps them in its own `localStorage` (`onesign.testWallet.v1`) and
  opens a MeshJS `MeshWallet` with them. Its root key is derived with Web
  Crypto (CIP-3 Icarus: PBKDF2-HMAC-SHA512, 4096 rounds), because MeshJS
  derives it with Node's `pbkdf2Sync`, which a page does not have; a test
  checks that both give the same address. The wallet answers the app through
  `WalletApi` (`lib/wallet.ts`), the calls an extension's `BrowserWallet`
  answers too, so every operation is one code path for both. It is opened
  again on a reload, as an extension is; a private window gets another one.
- **Who confirms a signature.** An extension asks in its own window; the test
  wallet has none, so the page asks. It signs only inside an operation of
  `useTx().run` that the person confirmed with "Slide to confirm"
  (`lib/consent.ts`): the operation's own slider, slid in the 5 seconds before
  it started (send, subscribe, cancel), or the slider of the test wallet's
  sheet, which the page shows for an operation with none (create the account,
  get test money, add money, charge). One slide confirms one operation and the
  transactions it is made of (an extension asks once for each of them), and
  nothing outside an operation is ever signed. It gives the witnesses of the keys the transaction
  asks for and no other (`signTxWitnesses`).
- **Collateral.** Nothing of its own: the builder puts up collateral from the
  payer's UTxOs read on the chain, with a collateral return, as for an
  extension, and the app asks no wallet for collateral. A wallet just funded
  holds one UTxO, which is spent and put up as collateral in the same
  transaction; the run of `frontend/e2e/test-wallet-preprod.mjs` on preprod
  made every operation that way, with no preparing transaction.
- **What it costs.** The key is in the page's storage, where a script running
  in the page could read it: OS-42 in [audit.md](audit.md), accepted for the
  test network. Clearing the browser's data deletes the wallet; the wallet
  dialog shows its 24 words behind a warning, for Lace or Eternl, and deletes
  it behind a confirmation.
- **Why.** So that anyone with the link can try OneSign on preprod from any
  browser, a phone included, without installing anything.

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
removes the script or closes the account in order: it first proposes and
applies `members = [owner]`, then closes the Smart Wallet (`buildCloseWallet`)
before closing Settings (`buildCloseSettings`, guarded against closing while
the wallet still exists).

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
- With deterministic seed selection (such as picking the largest ADA-only
  UTxO), anyone watching the chain could predict the mint's script hashes
  before seeing the mempool. To mitigate this, `pickSeed` chooses randomly
  among eligible ADA-only UTxOs via Web Crypto, and the CLI submits `launch`
  and the chained `mint` consecutively before waiting for block confirmation.
  Note also that once `pull_permissions` is removed from a wallet and
  deregistered, if someone registers its credential afterwards, that script
  instance cannot be re-listed.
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
  stranded (**[A]** `settings/spend.ak:106-112`). A close that stops between
  its two transactions (the wallet closed, its Settings not) is finished by
  closing the Settings alone, and only once no wallet is found on chain: the
  web app's account dialog offers it for an account the chain no longer has.
- **A merchant can charge on its own only after `apply`.** Until the merchant
  is in `members`, the wallet's floor rejects a transaction signed by the
  merchant alone (a co-signature from an existing member would satisfy the
  floor).

## 12. Off-chain implementation

The off-chain code is a TypeScript library, `off-chain/src/`, built on MeshJS 2
and on the library's own MeshJS parts. A development CLI and the tests sit on
top of it; the frontend uses the same functions from a browser
([section 13](#13-web-frontend)).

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
`collect`, `revoke`, `pay` and `status`. They sign with the mnemonics of `off-chain/.env`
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
funds the others. `team` can also pay an `addr_test1…` address of a wallet,
never a script's, which is how the browser test of the test wallet funds the
two wallets its pages make (D10).

`record-deployment` and `verify-deployment` write and check the record of an
account on a public network ([section 12.7](#127-deployment-on-preprod)).

`collect` is the collector of [section 6](#6-business-for-the-pitch). One run
reads the account of a deployment record (by default the demo account of
`deployments/preprod.json`, with merchant B) and charges the current period of
the merchant's permission, with the terms the record keeps for that merchant's
key, or says why not: "nothing due until" a time, "balance too low", or, when
the permission was revoked or is not the one sold, "nothing can be collected".
It decides on the later of two clocks, the chain's latest block and the local
clock, as the web app does ([section 13.3](#133-the-operations)): a block can
be a minute old and its period over, and a charge built for a period that is
over would only be refused. It leaves alone a period with less than a minute
left. When the node refuses a charge because its wallet UTxO was already
spent, it reads the account again: if the period is charged, another
transaction charged it first and the run ends with exit code 0; if the wallet
moved for another reason, a deposit for instance, the charge is built once
more. A network error is retried once, 20 seconds later, and a second one ends
the run with exit code 1. `pull` and `collect` send a charge with the same
function, `chargePeriod`. The collector needs only the merchant's mnemonic and
`DEMETER_API_KEY`, and every line the CLI prints, errors included, is masked
for both (`maskSecrets`). `.github/workflows/collector.yml` runs it every 5
minutes, with those two as secrets of the repository.

Every recipe that submits waits until its transaction is in a block and
indexed, for five minutes at most (`wait.ts`, which the frontend waits with
too). It was three minutes until a gap of 2 min 22 s between two blocks was
seen on preprod.

### 12.7 Deployment on preprod

One account is deployed on preprod, for the demo of
[section 5](#5-demo-preprod-three-team-wallets-user-a-merchant-b-merchant-c).
It was made on 11 December 2026 with the development CLI, signing with the
four test wallets, and left where step 3 of the demo ends: merchant B has
charged period 0 of its plan and the wallet holds 80 tUSDM. Nothing was
revoked, and merchant C has no permission yet. Later that day merchant B
charged it once more, period 36, from the web app
([section 13.6](#136-tests)): it holds 60 tUSDM since.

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

**The transactions that made it,** in order:

| Step | Signed by | Transaction |
|---|---|---|
| Mint 1,000 tUSDM for the user | team | [`b55e6e0e…`](https://preprod.cexplorer.io/tx/b55e6e0e816fe32ccf6f9c551b488a130da2fd288fb6b3d560f908d32285cfb3) |
| Mint 100 tUSDM for merchant B | team | [`6928092f…`](https://preprod.cexplorer.io/tx/6928092f9a52c844174c21b48dac6663818dfef6a42535fe67296779f662cb45) |
| Mint 100 tUSDM for merchant C | team | [`79386b61…`](https://preprod.cexplorer.io/tx/79386b61d0c244420c6f415c9dd0b5149ea99a3601b39626eacf6481d42b8663) |
| Create the account, 1 of 2: launch its Settings | user | [`21505ee5…`](https://preprod.cexplorer.io/tx/21505ee5950ac92509327ec5cbd6396994946aeab0f854db01e8e6e663e23d34) |
| Create the account, 2 of 2: mint its Smart Wallet and register both validators | user | [`1b36dec6…`](https://preprod.cexplorer.io/tx/1b36dec6e2bca5b4235ae56e0cd9dc84f521450830597c0db079f13ff2a148e5) |
| Deposit 100 tUSDM, and the ADA a full list of permissions needs | user | [`f9e92afc…`](https://preprod.cexplorer.io/tx/f9e92afc1b39923b549a19223351e107c81153fce8b32fd860f1e42b01ddf3c3) |
| Subscribe to merchant B, 1 of 3: add its permission | user | [`66a74e14…`](https://preprod.cexplorer.io/tx/66a74e1458cda43634ea09e641fe95eee2b9d5a09270eb80c2461226ab678803) |
| Subscribe to merchant B, 2 of 3: propose it as a member | user | [`df8c662f…`](https://preprod.cexplorer.io/tx/df8c662f8be14387313a1d19d0821e58561c0d17d5ad0cdcde0c1d13df9a9a9c) |
| Subscribe to merchant B, 3 of 3: apply the members, after the delay | user | [`68567ba4…`](https://preprod.cexplorer.io/tx/68567ba40ff91c9df4c2edc97929d2a5bf2a0bdb2590e317d65d8e0384b0c744) |
| Merchant B charges period 0: 20 tUSDM | merchant B | [`b4228e51…`](https://preprod.cexplorer.io/tx/b4228e51cbdfd4b33ba158ee964ef5d8d4a3f6cefa59c279f1cf26096b60af3a) |

The charge of period 36, from the web app, is
[`8b70f9d3…`](https://preprod.cexplorer.io/tx/8b70f9d3be28d2fa628ded8c663f0b6b4e16d278fd61793d5d7617b3ff634878);
it came after the record was written and is not in it.

**For the collector,** on 13 December 2026, the account was topped up so that
the collector of [section 6](#6-business-for-the-pitch) can charge it every 5
minutes for days: team minted 50,000 tUSDM for the user
([`9c4d0097…`](https://preprod.cexplorer.io/tx/9c4d00973523bb7ab93fd148d55da5d81080daaeee25ce3922b93451a7063078)),
the user deposited them
([`a4e08b0b…`](https://preprod.cexplorer.io/tx/a4e08b0bab2711bf9d0133055724cdb493bb2e2a1eb7f2abdb906feca5ac6740)),
and team sent merchant B 300 test ADA for the fees
([`7fc14a00…`](https://preprod.cexplorer.io/tx/7fc14a00e9ca5cafd0c171ebdcfc0285612949d5a71d8044668163970f8ded03)).
50,000 tUSDM are 2,500 charges, a little under 9 days of 5-minute periods;
merchant B pays about 0.78 ADA for each.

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

## 13. Web frontend

`frontend/` is the browser side of OneSign: a Vite and React app with four
places, "Inicio", "Suscripciones", "Actividad" and "Mi negocio", the page of a
plan's link and an onboarding (until phase 6g it had three views, "My
wallet", "Merchant" and "Security"; see
[D7](#d7-merchants-make-their-own-plans-and-the-app-speaks-plainly)). Since
phase 6h they are a sidebar of glass on a desktop and a floating pill on a
phone, and what moves money is confirmed with a slide
([D8](#d8-the-app-moves-with-the-hand-and-confirms-with-a-slide)). It adds no rule of its own. It
reads an account with `fetchAccountState`, asks `pullWindow` what can be
charged, builds every transaction with the builders of
[section 12.1](#121-shape-of-the-api), has the person's CIP-30 wallet sign it,
and submits it through its provider. It imports those functions as source
(`off-chain/src`, through the `@off-chain` alias of its Vite and TypeScript
configuration), so the app and the CLI cannot disagree about a transaction.
`just frontend` starts it from a fresh clone.

### 13.1 What it reads

- **The chain,** through a Blockfrost-compatible provider (Demeter or
  Blockfrost), whose key is in `frontend/.env`. Vite puts that key in the
  bundle, so it has to be a key of a test network.
- **An account** is known by its six parameters
  ([section 12.2](#122-the-account)). A browser that has kept none starts
  with the demo account of `deployments/preprod.json`
  ([section 12.7](#127-deployment-on-preprod)): its scripts are derived again
  from the recorded parameters and this build's validators, and a record
  whose wallet address is another one is refused. Accounts made or pasted in
  the app are kept in the browser's local storage. No key is.
- **Nothing is shown ahead of the chain.** An account is read again every 20
  seconds, and as soon as a transaction of the page is confirmed. Between
  sending a transaction and seeing it in a block the page says "Confirming…"
  with the hash, and the balances stay as they were.
- **The chart** of the wallet view shows the periods of a permission from its
  `start` to now, 24 at most, and beyond that the latest ones, always with the
  last period that was charged. A period that went by uncharged stays at
  zero: it is lost to the merchant (rule 1 of [section 1](#1-security-rationale)),
  and the chart says so.
- **On the demo account,** the home page and the card of merchant B's plan say
  that it charges automatically every 5 minutes, with the last charge, how
  long ago it was and its page on the explorer: the collector of
  [section 6](#6-business-for-the-pitch) charges it. The merchants it charges
  are the ones of the record (`DEMO_COLLECTED`); on any other account the
  same merchant charges only when it chooses to, and the line is not there.

The interface is in English by default, and in Spanish (Spanish was the default until 13 December 2026).

### 13.2 Sending a transaction from a browser

One operation runs at a time, in four steps (`frontend/src/lib/tx.ts`):

1. **The payer** is the connected wallet: its change address, and the UTxOs
   of its addresses read through the provider. They are not taken from the
   wallet, whose own view of the chain can lag the provider's.
2. **The wallet signs,** through CIP-30: `signTx(cbor, true)`. Its witnesses
   are added to the transaction; the keys never leave the wallet. A key that
   is still missing afterwards is an error: the connected wallet is not the
   one that has to sign.
3. **The provider submits,** not the wallet, so that a refusal comes back in
   the node's own words whatever the wallet is.
4. **The transaction is waited for** until it is in a block and the provider
   lists its outputs at the addresses that the next read depends on, for five
   minutes at most (`waitForTx`, the wait of the CLI). A transaction with an
   end of validity that the chain has passed without including it is given
   up on at once: nothing it did happened, and the person is told so.

**A read is checked against what the page saw confirmed.** On 11 December
2026, in the browser test, a proposal built a second after its `AddPermission`
was confirmed was refused by the node with `BadInputsUTxO`: one of its inputs
was already spent. The payer's UTxOs had been read past the builder's cache,
after the provider listed the confirmed transaction at that very address, so
the likeliest cause is a provider that answers from more than one replica,
one of them a block behind; it was not seen again, and was not pinned down.
Whatever the cause, the page no longer depends on it: it keeps the
transactions it saw confirmed for a few minutes (`lib/landed.ts`) and checks
every read against them. A payer's list is brought up to date with what they
spent and what they left, and an account read from before one of them is read
again.

A wallet on another network cannot send anything: every button that would is
disabled and says "Switch your wallet to Preprod". CIP-30 gives a network id
and no more, so preprod cannot be told from preview: a wallet with no UTxO on
preprod is asked to check which one it is on.

### 13.3 The operations

Each is a function over that session (`frontend/src/lib/actions.ts`) that
reads the state, calls a builder and sends what it returns.

| Operation | Builders | What the app adds |
|---|---|---|
| Charge | `buildPull` | `pullWindow` decides first, every second, with the reason on the button when no charge can be made. A charge is sent only with a minute of the period left, or a quarter of a period shorter than four minutes |
| Create an account | `buildLaunchSettings`, then `buildMintWallet` | The second is built once the first is in a block: some wallets do not sign over an output they have not seen confirmed. What it needs is kept in the browser, so an account left between the two is picked up. On [L2](#l2-a-credential-registered-ahead-of-the-wallet-blocks-its-creation) the wallet is minted again from another seed, three times at most |
| Deposit | `buildDeposit` | Without an amount of ADA, `lovelaceToDeposit`: what a full list of permissions needs |
| Pay someone | `buildOwnerPay` | — |
| Subscribe | `buildAddPermission`, `buildProposeMembers`, `buildApplyMembers` | The stepper of [D2](#d2-subscribe-and-revoke-in-one-transaction), and the start of the plan |
| Revoke | `buildRevoke`, `buildProposeMembers`, `buildApplyMembers` | The same stepper. The permission dies with the first transaction, and the page says so then: "Revoked. The merchant can no longer charge." |

**The screen and the chain keep two clocks.** The screen counts on the local
clock, corrected when it is far from the chain's; a builder counts from the
time of the latest block, since a node takes a transaction whose validity
starts at the slot after its tip at the latest. Neither is enough alone. The
latest block can be a minute old, and the period it falls in over: no block
to come will be in that period, so a charge built for it expires, or is
refused as soon as the tip moves on. That happened in the browser test on
11 December 2026, with periods of a minute (`OutsideValidityIntervalUTxO`).
So the later of the two clocks says which period it is, and whether enough of
it is left; when the chain has not reached that period, its first block is
waited for, the account is read again, and the charge is built then. The same
holds for an apply at the end of its delay.

**Where a flow stands is read from the chain** (`frontend/src/lib/flows.ts`).
Subscribing is at its first step while the wallet holds no permission for
the merchant, at the proposal while it holds one and no pending change adds
the merchant, waiting while that change is pending, at the apply once its
delay has passed, and done when the merchant is a member. Revoking reads the
same facts the other way round. Nothing about a flow is kept in the browser:
a tab closed halfway, or another device, goes on from the step that is left.
A merchant that was revoked and is still a member is listed, with the way to
finish taking it out. A proposal stays valid for two minutes, as in the CLI.

**The start of a plan** is the first edge of a period after `now +
apply_delay + 3 minutes`, the edges being the multiples of the period since
the epoch: what [section 12.7](#127-deployment-on-preprod) found a dApp
should do. With the demo's delay of a minute, period 0 starts four to nine
minutes after a five-minute plan is asked for, and is whole when the merchant
becomes a member.

**The demo's plans** are merchant B's, 20 tUSDM every five minutes, as the
demo account holds it, and merchant C's, 10 tUSDM every minute: the shortest
period an account of the demo allows, so that several periods go by while
someone watches.

### 13.4 The attacks, from the CLI

Until phase 6g the app had a Security view that sent three attacks from the
merchant's wallet. They are now a command of the off-chain CLI
([D6](#d6-three-of-the-demos-attacks-are-sent-from-the-cli)):

```bash
just -f off-chain/Justfile attack double      # a second charge of a period that was charged
just -f off-chain/Justfile attack over        # a quarter more than the permission's amount
just -f off-chain/Justfile attack elsewhere   # paid to another address than the payee
```

Each is `pullParts` over the state as read, with that one thing changed; the
permission list written back is the honest one. It is built with
`evaluator: null` and execution units stated by hand, exactly as the battery
builds its attacks, since the ordinary builder would refuse it before a node
could. The merchant's wallet signs it and the provider submits it; the node
runs the scripts and refuses it (`ValidationTagMismatch`): it reaches no
block, and neither a fee nor the collateral is taken. The command reads the
refusal as the battery does (`off-chain/src/refusal.ts`) and prints who
refused, with the account's balance read before and after.

### 13.5 Errors, for people

Whatever goes wrong is said in one sentence, in the language of the
interface, and never as a stack (`frontend/src/lib/errors.ts`):

| What happened | What the page says |
|---|---|
| The library refuses (`OneSignError`) | A sentence per code, with the countdown or the amount the error carries: "This period was already charged. The next one starts in 04:32." |
| The person declines in the wallet (CIP-30 `TxSignError` 2) | "You cancelled the signature", and nothing else |
| The node refuses, a script failed | Which contract refused, by name, and that nothing changed; the node's words as a detail to unfold |
| The node refuses, a ledger rule | A sentence for the rules a person can act on (`OutsideValidityIntervalUTxO`: signed too late; `BadInputsUTxO`: the account or the wallet just changed); otherwise the rule's name |
| The wallet cannot pay | What it is short of, or that nothing of it was found on preprod |
| Not seen on chain in five minutes | That it may still land, and to look it up before repeating it |
| The provider fails | Unreachable, key refused, or rate limited |

A provider's key is left out of every technical detail.

### 13.6 Tests

- **Unit tests** (`just test-frontend`, part of `just test`): the start of a
  plan; the step a subscription and a revocation stand at, from accounts in
  each state; the reading of a node's refusal and the sentence for each error
  of the wallet, the node and the library; the wait for a confirmation, with
  a clock that is moved by hand; the check of every read against what the
  page saw confirmed; the chart's periods; both dictionaries; and, for the
  interface, the slider's and the sidebar's rules, the keypad, the people
  paid lately, the activity's filters and the contrast of the success
  screens.
- **The operations on a chain in memory**
  (`frontend/src/lib/actions.test.ts`, among the unit tests): creating an
  account, depositing, subscribing, charging, revoking and paying run over
  the off-chain library's in-memory chain
  ([section 12.5](#125-tests)), where the builder runs the compiled Smart
  Wallet, Settings, `pull_permissions` and `owner_deposit` on every
  transaction. A subscription and a revocation that are cut short go on from
  where they were. Each of the three attacks is refused there by
  `pull_permissions`, next to a charge of the same state that passes.
- **In a browser, without a wallet** (`just -f frontend/Justfile e2e-ui`, not
  part of `just test`: it needs Chrome). Against a development server the
  script starts itself, it checks that the splash shows the mark from the
  first paint and fades once the app is drawn (with reduced motion, goes
  without fading), that the sidebar opens with the keyboard's
  focus and for a mouse that rests on it and closes with Escape, that a change
  of tab moves only the page that comes in, with no picture over the sidebar
  and within a phone's width, that a phone has the floating pill and an
  activity sheet that opens above the top bar,
  and, on the development page, that the slider confirms with Enter, does not
  confirm when let go early and comes back after a failure. It signs nothing.
- **In a browser, on preprod** (`just -f frontend/Justfile e2e-preprod`, not
  part of `just test`: it needs funded test wallets). The app runs in a
  headless Chrome, untouched. A CIP-30 provider injected by the test stands
  in for a wallet extension: each call of the page is answered in the test's
  own process by a MeshJS wallet made from a mnemonic of `off-chain/.env`,
  which never reaches the page or the bundle, and it signs for real.

**The run of 11 December 2026.** A new account,
`addr_test1wzexvj4lh4pg8f4ls8lmy9vam3efze7kgd6xwl4nnmrjhjstnku4s`, with the
test wallets of the user and of merchant C signing. The balances are read by
the test through the provider, not from the page.

| Step | What happened | Transactions |
|---|---|---|
| A wallet that says it is on mainnet | The Deposit button is disabled, with "Cambiá tu wallet a Preprod" | — |
| Create the account | Two signatures; the second transaction is built once the first is confirmed. 76 s | [`057cc267…`](https://preprod.cexplorer.io/tx/057cc267ab5a12b02d6a0d207a54521f353d9309810c625f7e33d50fbb462227) Settings, [`018755e7…`](https://preprod.cexplorer.io/tx/018755e76a597acd4fba9ebdfb0cf6a20f2b8c392c706e29b498681d0e03efa6) wallet |
| Deposit 50 tUSDM | 0 → 50 tUSDM. 28 s | [`4c7bebe8…`](https://preprod.cexplorer.io/tx/4c7bebe8495a22760ce09a4b8f46cc603f067b5429f4a8fe27a8fe3e253f0e49) |
| Subscribe to merchant C, 10 tUSDM every minute | Three signatures and the wait for the delay, in one go. 247 s | [`679693a9…`](https://preprod.cexplorer.io/tx/679693a9ee7aec024419ac938e093d61f80f02ab679877ecbf0aca2197f8975a) `AddPermission`, [`971a69fa…`](https://preprod.cexplorer.io/tx/971a69fa798b9e476ec1c215443489ab8f29fcf9a375e74842db37e96c16d312) propose, [`0cc8758d…`](https://preprod.cexplorer.io/tx/0cc8758df0c254f10c956fc223cf494eddfb7cdd3151d1c61fcbd6d599412022) apply |
| Merchant C declines a signature | A toast, "Cancelaste la firma", and nothing else | — |
| Merchant C charges | 50 → 40 tUSDM, at the first attempt. 51 s | [`998111e2…`](https://preprod.cexplorer.io/tx/998111e2542a04ca01fbc17b388dcc388442f5352b84aea2502ee2e1161a65a2) |
| Attack: 12.5 tUSDM with a permission of 10 | Refused by the node: `ValidationTagMismatch`, naming the hash of the account's `pull_permissions`. 40 tUSDM before and after | refused |
| Attack: the charge paid to another address | The same refusal. 40 tUSDM before and after | refused |
| Merchant C charges the next period | 40 → 30 tUSDM | [`ab5bcb76…`](https://preprod.cexplorer.io/tx/ab5bcb769d37a346be63eb678a7442b5bf043a4d1b661096c6b630c10f5b96a5) |
| Revoke merchant C | "Revocado. El comercio ya no puede cobrar." once the first transaction is confirmed; three signatures. 242 s | [`9a0e5bbf…`](https://preprod.cexplorer.io/tx/9a0e5bbfc4678c2ac1de093826af41dc083de7bed94f4fcdda6c44d243b4c11e) `Revoke`, [`63d71506…`](https://preprod.cexplorer.io/tx/63d715061b6e53c05f1698018c86170bde80cd7fed22adb140b3e8019fb06577) propose, [`631f0ab0…`](https://preprod.cexplorer.io/tx/631f0ab079e9afdab2741a33824c8e1142ebea9e0e83557d9b5c453871f700bd) apply |
| Merchant C charges after the revocation | No charge is offered, and the operation itself refuses before building anything (`NO_PERMISSION`). 30 tUSDM before and after | — |
| Pay 5 tUSDM to a third party | 30 → 25 tUSDM; the third party holds 5. 56 s | [`07b54613…`](https://preprod.cexplorer.io/tx/07b5461345bb5be561781d9f9d558ecc0b4c2edf0f89b446478f62c1941ee62e) |

The last two steps ran in a second invocation of the test, on the same
account: the first stopped at a wrong expectation of the test itself, the
words the merchant's view shows for an account that has given no permission
to anyone.

**The second charge of a period** could not be tried on that account. With
periods of a minute, the period had closed by the time the first charge was
in a block and listed. It was tried on the demo account, whose periods last
five minutes (`e2e-preprod --only demo`): merchant B charged period 36 from
the merchant view (80 → 60 tUSDM,
[`8b70f9d3…`](https://preprod.cexplorer.io/tx/8b70f9d3be28d2fa628ded8c663f0b6b4e16d278fd61793d5d7617b3ff634878)), and
then sent the three attacks from the security view. The node refused each
with `ValidationTagMismatch` and the hash of the demo account's
`pull_permissions`, `3499b4a7…3950`, and the wallet held 60 tUSDM before and
after each.

**A subscription picked up halfway**, in a browser: an earlier run of that
day, on another account, stopped after its `AddPermission`
([`d985c867…`](https://preprod.cexplorer.io/tx/d985c86757b832534cb9a6c214eedb508d1f404e46fd313f5b7c471095664a50)) at
the refusal that [section 13.2](#132-sending-a-transaction-from-a-browser)
describes. Started again, the stepper opened at its second step and went on
with the proposal and the apply
([`ec8fb18e…`](https://preprod.cexplorer.io/tx/ec8fb18ef14bf9c95957f1c91853ae38f30e4f088ae2e7ff657593864634d80a),
[`1d569571…`](https://preprod.cexplorer.io/tx/1d5695719c6bcaed64b1a6c685394d6faf8dc20405db3b8cc0981dda2a13f574)).

**The production bundle** was put through the same test (`--preview`, which
builds the app and serves `dist/`) for the check of the network and one
deposit on that account, which was built, evaluated and signed in the browser
as in the development build
([`42bab4d8…`](https://preprod.cexplorer.io/tx/42bab4d820e3eca49182e7a263841c725fd73095868a4508a5c88459690f4e14)).

What the browser test does not do is sign with a wallet extension: Lace,
Eternl and the others were not driven by it.
