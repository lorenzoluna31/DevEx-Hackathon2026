# OneSign — security

What a merchant, a stranger or a thief with a merchant's key can try against a
OneSign wallet, the rule that stops each attempt, and the test that shows it
stopped on a real node. The rules themselves are specified in
[design.md](design.md); this page is the map from attacks to rules to tests.

## What protects a wallet

A user's funds never leave their own Smart Wallet until the moment they are
charged. A merchant holds a permission, not the money: once per period it may
move one capped amount of one token to one address. Three layers stand between
a transaction and the wallet, and each of them refuses on its own:

| Layer | Whose | What it checks |
|---|---|---|
| `pull_permissions`, `owner_deposit` | Ours ([design.md, section 3](design.md#3-pull_permissions)) | Who may move how much, when, where to, and how the list of permissions may change. Deposits need the owner's signature |
| The Smart Wallet and its Settings | IOG's ContractsLibrary v0.2.0, used as it is | That a member of the wallet signed (the M-of-N floor), that every delegated script was run, and that the wallet continues at its address without gaining value |
| The ledger | Cardano | Signatures, the validity interval against the current slot, that every input exists and is spent once |

## How the attacks are tested

`off-chain/src/attacks.integration.test.ts` runs the whole battery on a local
devnet (Yaci DevKit, protocol version 11), against the compiled Smart Wallet
and Settings and our two validators. `just test` starts the devnet, runs the
battery and tears the devnet down.

- **Every attack is a whole transaction, signed and submitted.** It is built
  without running its scripts, so that the builder cannot refuse it and the
  node has to.
- For each one the test checks **(a)** that the node refuses it, **(b)** what
  refused it, in the node's own words, and **(c)** that the wallet UTxO is
  still the same one, with the same value and the same datum.
- **The node says who refused.** A transaction whose scripts fail comes back
  with `ValidationTagMismatch` and the hash of every script that failed. One
  that breaks a rule of the ledger is refused before any script runs, with the
  name of the rule.
- **Each attack differs from an accepted transaction in one detail**, which is
  how a refusal points at one rule: the scripts are compiled without traces
  and do not say which check failed. Wherever it can, the test first runs the
  transaction the attack departs from through the scripts, on the same state,
  and the legitimate charges are part of the battery, accepted by the node.
- The scenario: user A's wallet holds 100 tUSDM and is subscribed to merchant
  B (20 tUSDM per period, paid to B's treasury address) and to merchant C (10
  tUSDM per period, with an `end`). User A2 has another wallet, subscribed to
  B with the same plan. D is a stranger. Periods last 20 seconds and a wallet
  holds at most 3 permissions.

The battery was also turned against a weakened contract once, on 11 December
2026: with the tag check of rule 8 removed from `pull_permissions`, the node
accepted attacks 4a and 8, and the battery failed on both.

**Three of the attacks can be sent against preprod, from the off-chain
CLI.** `just -f off-chain/Justfile attack <double|over|elsewhere>` sends
attacks 1, 2 and 3 from merchant B's wallet (or C's, with `--merchant c`)
against the demo account: each is built as the battery builds it (the charge
of `pullParts` with one thing changed, built without running its scripts),
signed by the merchant's wallet and submitted, and the command prints who
refused it and the account's balance before and after. Until phase 6g the
same three were buttons of the web app's Security view: on 11 December 2026
merchant B sent them from there against the demo account of
[the README](../README.md#deployed-on-preprod), right after charging it, and
the preprod node refused each with `ValidationTagMismatch` and the hash of
that account's `pull_permissions`; the wallet held 60 tUSDM before and after.
[design.md, section 13.4](design.md#134-the-attacks-from-the-cli) says how
they are built and read, and [section 13.6](design.md#136-tests) records the
run.

## The attacks

"Invariant" is the numbered list of
[design.md, section 3.5](design.md#35-invariants-each-one-is-a-test); "rule"
is a rule of the redeemer in
[section 3.3](design.md#33-withdraw-redeemers). The tests are in
`off-chain/src/attacks.integration.test.ts`, by name. The last column is what
the node answered on the devnet.

| # | Attack | What closes it | Test | Refused by |
|---|---|---|---|---|
| 1 | B charges twice in the same period | Invariant 1. `Pull` rule 5: the period must come after the last one charged | `1 · refuses a second charge in the same period` | `pull_permissions` |
| 2 | B charges 25 tUSDM with a permission of 20 | Invariant 1. `Pull` rule 7: the wallet loses exactly `amount` | `2 · refuses a charge of more than the amount` | `pull_permissions` |
| 3 | B sends the charge to its own address instead of the `payee` | Invariant 3. `Pull` rule 8: the payment goes to `payee` | `3 · refuses a charge paid to another address` | `pull_permissions` |
| 4a | The output to the payee has no tag datum | Invariant 3. `Pull` rule 8: the payment carries the reference of the wallet UTxO | `4 · refuses a payment without the wallet's tag, or with another wallet's` | `pull_permissions` |
| 4b | The output to the payee is tagged with another wallet's UTxO | The same | The same | `pull_permissions` |
| 5 | B pays the fee with the wallet's ADA: the continuation loses 1 ADA | Invariant 3. `Pull` rule 7: everything but `amount` of the asset stays, lovelace included | `5 · refuses a charge whose fee comes out of the wallet's ADA` | `pull_permissions` |
| 6a | Late clock: B missed two periods and charges one of them, with a range that lies all in the past | Invariant 2, by way of the ledger: a transaction is valid only while its range holds the current slot. The scripts accept this one | `6 · refuses the charge of a period that has passed` | The ledger: `OutsideValidityIntervalUTxO` |
| 6b | The same charge, with a range from the missed period up to now | Invariant 2. `Pull` rule 4: both bounds in the same period | The same | `pull_permissions` |
| 6c | B charges now and writes the missed period to the datum, to charge this one again | Invariant 4. `Pull` rule 6: the period recorded is the one the range lies in | The same | `pull_permissions` |
| 7a | B raises its own `amount` inside its charge | Invariant 4. `Pull` rule 6: nothing changes but `last_period` | `7 · refuses a charge that rewrites the permission` | `pull_permissions` |
| 7b | B changes its own `payee` inside its charge | The same | The same | `pull_permissions` |
| 8 | Double satisfaction: B charges A and A2 in one transaction, with a single output to the payee | Invariant 3. `Pull` rule 8: each wallet needs a payment tagged with its own UTxO | `8 · refuses two wallets charged against a single payment` | `pull_permissions` of A2; A's finds its payment and passes |
| 9 | C, a member, charges B's permission | Invariant 4. `Pull` rule 2: the `puller` of that permission signed | `9 · refuses a member charging the permission of another` | `pull_permissions` |
| 10a | B adds a permission (`AddPermission`) without A's signature | Invariant 4: the three other redeemers need the owner's signature | `10 · refuses the owner's redeemers without the owner's signature` | `pull_permissions` |
| 10b | B removes C's permission (`Revoke`) without A's signature | The same | The same | `pull_permissions` |
| 10c | B pays itself all the tUSDM (`OwnerSpend`) without A's signature | The same | The same | `pull_permissions` |
| 11a | D, not a member and without a permission, charges B's permission | The wallet's M-of-N floor, and `Pull` rule 2 | `11 · refuses a charge by someone who is not a member` | The Smart Wallet, and `pull_permissions` too |
| 11b | D holds a permission and is not a member yet, and signs alone | The wallet's M-of-N floor alone ([D2](design.md#d2-subscribe-and-revoke-in-one-transaction)). It holds only while no member co-signs: with any member's co-signature, D's permission can be charged from its `start` | `11 · refuses a charge by a puller with a permission who is not a member` | The Smart Wallet |
| 12a | D, a stranger, deposits 2 ADA | [D1](design.md#d1-deposits-gated-by-the-owners-signature): a deposit needs the owner's signature | `12 · refuses a deposit that the owner did not sign` | `owner_deposit` |
| 12b | D makes an empty deposit, only to replace the wallet UTxO | The same | The same | `owner_deposit` |
| 13 | D deregisters `pull_permissions` in a transaction that does not touch the wallet | Invariant 7 and [D4](design.md#d4-deregistration-must-also-be-a-removal-from-the-wallet): only while leaving the wallet | `13 · refuses a deregistration of pull_permissions outside the wallet (D4)` | `pull_permissions` (its `publish` handler) |
| 14a | B charges after A revoked its permission | Invariant 5 | `14 · refuses B's charge once A has revoked it` | `pull_permissions` |
| 14b | B submits the charge it built before the revocation | The revocation spent the wallet UTxO that charge was built on | The same | The ledger: `BadInputsUTxO` |
| 15 | A permission with an `end`: C charges before it, and again after it | Invariant 2. `Pull` rule 4: the range ends by `end` | Before: `16 · …` (the charge of C). After: `15 · refuses C's charge after the end of its plan` | Before: accepted. After: `pull_permissions` |
| 16 | Two merchants, one wallet: B and C charge in the same period | Nothing: it is allowed | `16 · lets B and C charge in the same period, one after the other` | Accepted, both. The wallet goes from 100 to 80 to 70 tUSDM and keeps all its ADA |

Three more things the battery shows on the way:

- **A missed period is gone.** In test 16, B's first charge comes after two
  periods it let pass, and takes one amount.
- **A batch is not the problem; a shared payment is.** In test 8 the same
  transaction, with one tagged payment for each wallet, is accepted: both
  wallets pay 20 tUSDM and the payee receives 40. The four scripts of two
  wallets do not fit in a transaction, so the attacker publishes them as
  reference scripts first; the dApp itself uses none.
- **A stolen merchant key buys little.** Whoever holds B's key can do what B
  can: make the charge that was due, to the address A agreed to (attacks 2, 3,
  5 and 7).

## The unit tests behind the rules

The same rules are tested one at a time on synthetic transactions, with
`aiken check` (`just test-on-chain`). The most important ones are below. They
are in `on-chain/validators/pull_permissions.test.ak` unless another file of
`on-chain/` is named.

| Attack | Unit tests |
|---|---|
| 1 | `pull_rejects_a_second_charge_in_the_same_period`, `prop_pull_rejects_any_period_not_after_the_last_charged` |
| 2 | `pull_rejects_more_than_the_amount`, `prop_pull_accepts_the_amount_and_no_other_quantity` |
| 3, 4 | `pull_rejects_a_payment_to_another_address`, `pull_rejects_a_payment_without_a_datum`, `pull_rejects_a_payment_tagged_with_another_wallet` |
| 5 | `pull_rejects_a_continuation_that_loses_lovelace`, `pull_rejects_a_continuation_that_loses_another_token` |
| 6 | `pull_rejects_a_range_across_two_periods`, `pull_rejects_a_range_without_a_lower_bound`, `pull_after_missed_periods_charges_a_single_amount`; in `lib/onesign/logic.test.ak`: `prop_a_range_reaching_past_its_period_is_never_charged` |
| 7 | `pull_rejects_raising_the_amount_of_the_permission`, `pull_rejects_redirecting_the_payee_of_the_permission`, `prop_after_pull_changes_one_last_period_and_nothing_else` (`logic.test.ak`) |
| 8 | `pull_rejects_two_wallet_inputs`, `pull_rejects_a_payment_tagged_with_another_wallet` |
| 9, 11 | `pull_rejects_a_member_charging_the_permission_of_another`, `pull_rejects_a_signer_who_is_not_the_puller` |
| 10 | `add_permission_rejects_a_missing_owner_signature`, `revoke_rejects_a_missing_owner_signature`, `owner_spend_rejects_a_missing_owner_signature` |
| 12 | `validators/owner_deposit.test.ak`: `deposit_without_the_owner_signature_fails`, `deposit_that_adds_nothing_fails_without_the_owner_signature` |
| 13 | `deregister_rejects_a_transaction_that_does_not_spend_the_wallet`, `deregister_rejects_a_merchant_still_in_members`, `deregister_rejects_a_pending_settings_change` |
| 14 | `pull_rejects_a_puller_whose_permission_was_revoked`, `revoke_removes_the_permission` |
| 15 | `pull_rejects_a_range_that_passes_end`, `pull_charges_a_plan_before_its_end`, `pull_rejects_an_inclusive_upper_bound_on_end` |
| 16 | `pull_by_merchant_c_leaves_the_plan_of_merchant_b_alone` |

[design.md, section 3.5](design.md#35-invariants-each-one-is-a-test) lists
every test of every invariant. The off-chain builders refuse the same attempts
before building anything, each with a reason (`off-chain/src/flow.test.ts`).

## The collector

The demo's collector, `just -f off-chain/Justfile collect`, is run every 5
minutes by `.github/workflows/collector.yml`
([design.md, section 6](design.md#6-business-for-the-pitch)). It holds
merchant B's key, as the repository's secret `MNEMONIC_MERCHANT_B`.

**What that key allows.** Whoever holds it can charge what B's permission
allows, and nothing more: 20 tUSDM once per period, to the permission's payee.
The cap, the period and the payee are held by `pull_permissions`, not by the
collector. So a stolen key cannot charge a period twice (attack 1), take more
than the amount (2), send the charge anywhere else (3), or collect a period
that is over (6a–6c). It is also the key of B's own wallet: it can spend the
test ADA and tUSDM that B holds, which are B's and not the user's.

**For production.** The collector gets a key of its own, named as the
permission's `puller`, and the merchant's address stays fixed as the `payee`.
The collector can then charge, and pays the fee, but the contract sends every
charge to the merchant, so the collector can never send the money to itself.
The merchant's own key never leaves the merchant.

**Its logs are public.** The repository is public, and so is the log of every
run. Every line the CLI prints, errors included, goes through `maskSecrets`,
which takes out the provider key (whole, or in a Demeter hostname) and every
mnemonic, before any text is cut short. GitHub also masks both secrets. The
logs of its first runs on GitHub, on 13 December 2026, were checked for both
secrets, whole and in fragments of six characters or more, and for any two
consecutive words of the mnemonic. The only masks in them are GitHub's own, in
each step's header.

## The test wallet of the page

On preprod, whoever has no wallet extension can press "Use a test wallet in
this browser" ([design.md, D10](design.md#d10-a-test-wallet-kept-in-the-page-on-preprod-only)).
The page generates 24 words, keeps them in its own `localStorage` and signs
with them, only an operation the person confirmed with "Slide to confirm".

**Accepted (test network only), OS-42 in [audit.md](audit.md).** The key is in
the page's storage: a script running in the page could read it and spend the
test wallet's preprod funds. What holds: the published page runs its own
scripts only (its Content Security Policy, no third-party script); the wallet
exists on preprod and preview only, and the button and the code that makes it
are refused anywhere else (`testWallet_mainnet.test.ts`); the words go in no
request, log or error (`testWallet.test.ts`, `e2e/test-wallet.mjs`); and the
wallet's dialog and every sheet it signs from say it in one line: "Test wallet
kept in this browser. Test network only: never use real money with it."

## Known limitations

Both are described in full in [design.md, section 10](design.md#10-known-limitations).

| | Limitation | What it means | What holds it |
|---|---|---|---|
| [L1](design.md#l1-pull_permissions-cannot-veto-an-updatepermissions) | `pull_permissions` does not run when the owner rewrites the wallet's list of scripts (`UpdatePermissions`) | If the script could be taken out of the wallet while merchants were still members, any of them could drain it | The wallet demands a deregistration certificate for a script that leaves, and `pull_permissions` refuses that certificate while anyone but the owner is a member, or outside a transaction that removes it from the wallet (attack 13, plus `13b`/`13c` in `attacks.integration.test.ts` and `off-chain/src/audit_exit.test.ts`). It also refuses to be registered in a wallet that lists it as a depositor, the one way out without a certificate. The protection rests on the reference `smart_wallet` validator of ContractsLibrary v0.2.0 |
| [L2](design.md#l2-a-credential-registered-ahead-of-the-wallet-blocks-its-creation) | Whoever registers a delegate's stake credential before the wallet exists blocks its creation | The mint of that wallet is refused by the ledger. No funds are at risk: the wallet does not exist yet | The off-chain code names the problem, chooses seed UTxOs randomly (`pickSeed`), submits launch and mint consecutively in the CLI, and mints again from another seed (`avoidSeeds`), which changes every hash. Each attempt costs the stranger a stake deposit. Shown on the devnet in `off-chain/src/limitations.integration.test.ts` |

What the battery does not cover:

- It runs on a local devnet, not on preprod or mainnet.
- ContractsLibrary v0.2.0 is pre-release and not audited. Its Smart Wallet and
  Settings are used unmodified, and their own rules are tested here only
  through the attacks above.
- The owner's key is trusted: whoever holds it can do everything the owner
  can.
- A merchant can stop charging, and cannot be made to. A collector that is
  late loses the payment of that period; the user loses nothing.
- **Provider (Blockfrost / Demeter):** bounded trust for availability, UTxO/history
  views, and protocol parameters. Manipulated fee or collateral parameters are
  mitigated by hard safety caps (`DEFAULT_MAX_FEE_LOVELACE` and
  `DEFAULT_MAX_COLLATERAL_LOVELACE`) enforced both when building (`buildUnsigned`)
  and before signing in the browser (`lib/tx.ts`). For the preprod hackathon demo,
  `VITE_PROVIDER` and `VITE_PROVIDER_API_KEY` are passed to `createProvider` at
  build time; for production, place a backend proxy in front of the provider so
  no API key is shipped in the client bundle.
