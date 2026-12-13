# OneSign — internal security review

An internal review by the OneSign team.

A review of OneSign as it stood at the tag `v1.1-hackathon` (commit `562d162`): the two validators and their use of the ContractsLibrary Smart Wallet and Settings, the off-chain library and its CLI, the web app, and the repository with its dependencies. It was written by the team that wrote the code, and the review itself changed no code at that commit; fixes came later, in their own commits. This document lists what was found, what was checked and holds, how the claims of [security.md](security.md) stand against their tests, and where each finding stands now.

## 1. Scope

| | |
|---|---|
| Commit audited | `562d162939a2e5047c8ec4d1d771cb446991b264` (`master`, tag `v1.1-hackathon`) |
| Date | 11 December 2026 |
| Where | A separate worktree on the branch `auditoria`, with no network to a chain: no devnet was started and nothing was sent to preprod |
| On-chain | `on-chain/validators/pull_permissions.ak`, `on-chain/validators/owner_deposit.ak`, `on-chain/lib/onesign/logic.ak`, `on-chain/lib/onesign/types.ak`, and their tests |
| Off-chain | Everything under `off-chain/src/`, the Justfiles and `deployments/preprod.json` |
| Frontend | Everything under `frontend/` but the three files named below |
| Repository | Every commit reachable from any branch or tag (81 commits), the lockfiles and the installed dependencies |

**Versions.** Aiken v1.1.24; `aiken-lang/stdlib` v4.0.0; `input-output-hk/contracts-library-aiken` v0.2.0; `aiken-lang/fuzz` v3.0.0; `@contracts-library/meshjs` 0.2.0; `@meshsdk/core` 2.0.1; Node 24.22; Vitest 2.1.9 (off-chain) and 5.1.2 (frontend); Vite 8.4.2.

**Method.** One reviewer per area: A, the validators and the library under them; B, the off-chain code; C, the frontend; D, the repository and the supply chain. A fifth read the battery of attacks against security.md. Every finding was then handed to a second reviewer whose task was to refute it with the code; what this report states is what survived, with the severity the two readings support. Three informational notes were read once only: OS-31, OS-32, and the second paragraph of OS-14. Proofs of concept are regression tests: files named `audit_…`, which pass while the protection they test holds. Where an attack or a fault works, no failing test was committed; the finding gives its reproduction instead.

**Severity.**

| Level | Meaning |
|---|---|
| Critical | Someone who is not the owner takes funds, or locks the account for ever |
| High | More is charged, or more often, than was authorised; or the owner loses control (cannot revoke or withdraw); or a secret leaks |
| Medium | A recoverable denial of service; the interface misleads about what is signed; or an off-chain check is missing where the contract does not protect |
| Low | Defence in depth, or an edge case with no direct effect on funds |
| Info | Quality, documentation, assumptions |

A finding is **CONFIRMED** when it was reproduced or a proof of concept shows it, and **PLAUSIBLE** when it was seen in the code and not reproduced.

**Out of scope, and why.**

- `frontend/src/components/SecurityView.tsx`, `frontend/src/components/CheatCard.tsx` and `frontend/src/config/attacks.ts`: they are to be removed.
- The chain itself. The deployment record was checked against the code; whether preprod holds what the record says was not, since the audit used no network.
- The devnet tests (`*.integration.test.ts`) were read and replayed with a local evaluator, not run on a node.
- The ContractsLibrary validators were read and their compiled code was matched to their source, as far as OneSign depends on them; they were not audited in their own right.
- Browser wallet extensions: none was driven.

## 2. Summary

**No finding is Critical or High, and none of the Medium ones is in a validator.** Nothing was found that lets anyone but the owner take funds from a wallet, charge more or more often than a permission says, or keep the owner from revoking on chain. The two validators do what `docs/design.md` says, the deployment record is this code, and the compiled Smart Wallet and Settings are the library's published source.

What was found is around the contract. The app and the CLI lead a person to send funds where nobody can spend them; a merchant is not protected from a customer who writes its own permission; a pasted record can rename a token; an account is known only to the browser that created it; and the provider's key is in the page. The rest is defence in depth, gaps in the tests, and documentation that says more than the code does.

| Severity | Findings |
|---|---|
| Critical | 0 |
| High | 0 |
| Medium | 5 |
| Low | 23 |
| Info | 14 |

State on 13 December 2026: 27 Fixed, 14 Acknowledged, 1 Accepted (test network only), 0 Open. The five Medium findings were fixed in the off-chain code and the app (f462d57, 6650dc0); no validator changed. OS-42 came with the test wallet of the page (phase 6k), after the audit.

| ID | Severity | Status | State | Finding |
|---|---|---|---|---|
| OS-01 | Medium | CONFIRMED | Fixed in f462d57, 6650dc0 | A plain transfer to a Smart Wallet address is lost for good, and the app hands that address out |
| OS-02 | Medium | CONFIRMED | Fixed in f462d57, 6650dc0 | A merchant's charge is built for whatever permission names its key: payee, asset and amount are never compared with what it sold |
| OS-03 | Medium | CONFIRMED | Fixed in 6650dc0 | A pasted record's `tusdm` field decides which asset the app calls "tUSDM" |
| OS-04 | Medium | CONFIRMED | Fixed in 6650dc0 | The only copy of an account's parameters is one entry of the browser's storage |
| OS-05 | Medium | CONFIRMED | Fixed in 6650dc0; resolved for the hosted app in a1bbc24 | The provider's API key is part of the JavaScript the browser downloads |
| OS-06 | Low | CONFIRMED | Fixed in 6650dc0 | A puller that is not a member can charge as soon as any member co-signs |
| OS-07 | Low | CONFIRMED | Fixed in 5c5192b | An account cannot be left with the app or the CLI |
| OS-08 | Low | CONFIRMED | Fixed in efc3210 and 5c5192b | The protection of limitation L1 was never run against the compiled wallet |
| OS-09 | Low | CONFIRMED | Fixed in 5c5192b | An `end` beyond 2^53 is written, and the library can then no longer read the account |
| OS-10 | Low | CONFIRMED | Fixed in 5c5192b | A payee given as a stake address is accepted, and another address is written |
| OS-11 | Low | CONFIRMED | Fixed in 5c5192b | The next list of members is built on the pending one as the provider states it |
| OS-12 | Low | CONFIRMED | Fixed in 5c5192b | The fee and the collateral of a transaction are whatever the provider's parameters make them |
| OS-13 | Low | CONFIRMED | Fixed in 5c5192b | A wallet funded to the lovelace asked for stops being chargeable at period 24 |
| OS-14 | Low | CONFIRMED | Acknowledged | Known limitation L2 needs no view of the mempool, and reaches further than stated |
| OS-15 | Low | CONFIRMED | Fixed in 5c5192b | Nothing in the development CLI refuses mainnet |
| OS-16 | Low | CONFIRMED | Fixed in 5c5192b | Hashes and asset names are not checked for form, in either direction |
| OS-17 | Low | CONFIRMED | Fixed in 5c5192b | A partial failure of the provider reads as a closed account, and its word is taken for an address |
| OS-18 | Low | PLAUSIBLE | Fixed in 5c5192b | The app takes a person's identity from the wallet's change address alone |
| OS-19 | Low | CONFIRMED | Fixed in 5c5192b | What is read back from the browser's storage is trusted |
| OS-20 | Low | CONFIRMED | Fixed in 5c5192b | An amount typed with a thousands separator is read as a decimal |
| OS-21 | Low | CONFIRMED | Fixed in 5c5192b | Outputs sent to a Smart Wallet address stay there for ever and cost the app on every confirmation |
| OS-22 | Low | CONFIRMED | Fixed in 5c5192b | The check of a pasted record binds less than its comments and tests say |
| OS-23 | Low | CONFIRMED | Fixed in 5c5192b | Places where what is shown and what is done can differ |
| OS-24 | Low | CONFIRMED | Fixed in 5c5192b | The validators are built from dependencies pinned by a tag that can move |
| OS-25 | Low | CONFIRMED | Fixed in 5c5192b | Dependencies with published advisories: none is reachable, two sit next to the keys |
| OS-26 | Low | CONFIRMED | Fixed in 5c5192b | The files that hold secrets are ignored by their exact names, and the tracked `.env` is read first by the CLI that signs |
| OS-27 | Low | CONFIRMED | Fixed in 5c5192b | The recipes install with scripts enabled and the audit hidden, and the CLI can run on a stale blueprint |
| OS-28 | Info | CONFIRMED | Acknowledged | The attack of row 14a is refused five times over, and first by another permission's `end` |
| OS-29 | Info | CONFIRMED | Acknowledged | `buildLaunchSettings` checks nothing of the account it starts, and the CLI keeps no record between its two transactions |
| OS-30 | Info | CONFIRMED | Acknowledged | Whoever can spend the wallet can deregister and re-register `owner_deposit`'s stake credential |
| OS-31 | Info | CONFIRMED | Acknowledged | What a period means, for the person who signs a permission |
| OS-32 | Info | PLAUSIBLE | Acknowledged | What the owner can break for good, and what the script leaves to the off-chain code |
| OS-33 | Info | CONFIRMED | Acknowledged | `verify-deployment` proves less than the README and its own last line say |
| OS-34 | Info | CONFIRMED | Acknowledged | What the tests and security.md say, and what they show |
| OS-35 | Info | CONFIRMED | Acknowledged | The owner's transactions carry no end of validity |
| OS-36 | Info | CONFIRMED | Acknowledged | In the CLI, revoking a merchant whose membership is still pending ends in an error |
| OS-37 | Info | PLAUSIBLE | Acknowledged | Handling of the secrets file |
| OS-38 | Info | CONFIRMED | Acknowledged | Statements of the documentation that the code does not bear out |
| OS-39 | Info | CONFIRMED | Fixed in 6650dc0 | No content security policy, and the page is trusted with what the wallet is asked to sign |
| OS-40 | Info | CONFIRMED | Acknowledged | Frontend notes |
| OS-41 | Info | CONFIRMED | Acknowledged | Repository notes |
| OS-42 | Low | CONFIRMED | Accepted (test network only) | The test wallet's key is kept in the page's `localStorage`, where a script running in the page could read it |

## 3. Trust assumptions

What has to be true, outside the code of this repository, for the rest of this report to stand.

### 3.1 ContractsLibrary v0.2.0

The library is pre-release and has not been audited. OneSign uses its Smart Wallet and Settings validators unmodified, and builds both of its own validators on the library's helpers. Each line below is something the safety of a OneSign account rests on. **[A]** is `contracts-library-aiken` v0.2.0 (after a build, `on-chain/build/packages/input-output-hk-contracts-library-aiken/lib/contracts_library/`). **[C]** is the validator source of `input-output-hk/contracts-library` at tag v0.2.0, which is in neither dependency of this repository.

| # | Assumption | Where |
|---|---|---|
| 1 | A wallet UTxO is spent only if it holds the wallet NFT, whatever the redeemer | [C] `onchain/validators/smart_wallet/smart_wallet.ak:45-48` |
| 2 | A `Spend` needs the signature of a member, every script of `spenders` invoked as a withdrawal, and a valid continuation | [C] `smart_wallet.ak:50-61`; [A] `smart_wallet/checks.ak:31-42`, `51-65`, `78-86` |
| 3 | The continuation of a `Spend` sits at the same address, keeps `depositors` and the keys of `spenders`, holds no more than the input, and every output at the wallet's credential carries the NFT | [A] `smart_wallet/checks.ak:292-328`, `468-476` |
| 4 | A `Deposit` runs every script of `depositors` and cannot change the data of a spender, so it cannot rewrite the permissions | [A] `smart_wallet/checks.ak:390-429` |
| 5 | Only the `admin` rewrites the two maps. A script that stays keeps its data; one that leaves both maps must be deregistered; one that is added must be registered in that transaction, with its `publish` run | [C] `smart_wallet.ak:99-160`; [A] `smart_wallet/checks.ak:112-156`, `229-269` |
| 6 | `Close` needs the `admin`, the burn of the NFT and the deregistration of every delegate | [A] `smart_wallet/checks.ak:347-372` |
| 7 | The wallet NFT is minted once, to the wallet's own address, with every delegate published in that transaction, and the mint needs the `admin` | [A] `smart_wallet/mint.ak:37-91` |
| 8 | A delegate reads its own data from the wallet UTxO, found by credential and NFT among the spent inputs or the outputs, never among the reference inputs | [A] `smart_wallet/withdrawal.ak:39-71`, `195-205`, `230-261` |
| 9 | "Removed" means listed in the spent wallet input and not in the wallet output; without a wallet input the check fails | [A] `smart_wallet/withdrawal.ak:80-93`, `208-228` |
| 10 | The Settings UTxO is found by its NFT alone, which is minted once and stays at the Settings script. Only `propose_auth` and `apply_auth` change it, and no token can be added to it | [A] `settings/utils.ak:27-42`, `57-79`; `settings/spend.ak:30-104`; `settings/mint.ak:32-84` |
| 11 | A key credential is authorised by its signature | [A] `authorization.ak:36-45` |
| 12 | `owner_deposit` is the library's reference delegate: stateless data, the owner's signature as its rule, and the library's own `publish` (OS-30) | [A] `smart_wallet/withdrawal.ak:332-366` |
| 13 | `assets.has_nft` means "exactly one of this asset"; `assets.add` drops an entry that reaches zero; `list.at` answers `None` for a negative index | `aiken-lang/stdlib` v4.0.0: `lib/cardano/assets.ak:268-270`, `575-608`; `lib/aiken/collection/list.ak:85-91` |
| 14 | The compiled Smart Wallet and Settings shipped in `@contracts-library/meshjs` 0.2.0 are the source of [C] | Checked in this audit: section 5, A.9 |

### 3.2 The ledger

- A transaction is in a block only at a slot inside its validity interval. This is what makes "a range inside one period" mean "the current period": the scripts never see the time.
- A reward account appears once in a transaction, with one redeemer. A wallet is therefore charged for one permission per transaction.
- A deregistration certificate always needs the script's approval. The older registration certificate needs none, which is known limitation L2.
- A withdrawal has to take the whole balance of its reward account. Every builder withdraws zero, which assumes that the reward accounts of the two delegates stay empty. Nothing in OneSign credits them and their credentials cannot be delegated; a governance deposit refunded to one of them would make the builders' transactions invalid until someone withdrew it.

### 3.3 The provider

The app and the CLI read the chain, take the protocol parameters and submit through one Blockfrost-compatible provider (Demeter or Blockfrost, or the indexer of a devnet).

- What it says about an account cannot move funds. A wrong value, datum, list of permissions, address or Settings makes a transaction that the scripts or the ledger refuse: the builders write what the provider showed, and the contract compares it with the chain. The local evaluation of a transaction is only as true as the UTxOs the provider returned.
- What it says can do three things: put a key in the list of members the owner is asked to sign (OS-11), set the fee and the collateral of a transaction (OS-12), and make an account look closed or hold back a signed transaction (OS-17, OS-35).
- It sees the key that pays for it and every address the app reads.

### 3.4 The CIP-30 wallet, and the page

- The wallet signs the transaction the app built. MeshJS asks it for a partial signature; the app then checks that every required key signed that body, and submits through the provider.
- The wallet's prompt shows what leaves the person's own wallet. It cannot show what an operation does to an account: the funds of an account sit in a script UTxO, and a permission is a datum. For every operation of an owner, the app's screen is the only description of what is signed, so the build of the page is trusted with it (OS-39).
- The app takes a person's identity from the key of the wallet's change address (OS-18).
- A wallet on any test network passes the network check: CIP-30 only tells test networks from mainnet.

### 3.5 The owner, and the merchant

- The owner's key is the root of an account: it is the wallet's `admin`, both authorities of its Settings, the only depositor and the only signer of `OwnerSpend`, `AddPermission` and `Revoke`. Whoever holds it can do all of that. The key is a parameter of all four scripts and cannot be changed (OS-32).
- A merchant is trusted with nothing but what a permission says. It can stop charging and cannot be made to charge.
- The contract does not protect a merchant from an owner: the owner writes every field of a permission, and a merchant has to read a permission before it charges it (OS-02, OS-03).

## 4. Findings

Ordered by severity. Locations are `file:line` at the audited commit; a path that starts with `@` or names ContractsLibrary is in a dependency. Each finding carries a **State** line: `Open`; `Fixed in <commit>`, with what changed; or `Acknowledged`, with why it is accepted for the preprod demo. The rest of each finding describes the code at the reviewed commit.

### OS-01 — A plain transfer to a Smart Wallet address is lost for good, and the app hands that address out

- **Severity:** Medium · **Status:** CONFIRMED · **State:** Fixed in f462d57 and 6650dc0: `buildOwnerPay` refuses a script address (`RECIPIENT_IS_SCRIPT`), and the app's "Enviar" refuses a OneSign account and any script address before building, saying in plain words that what is sent there is lost.
- **Location:** ContractsLibrary `onchain/validators/smart_wallet/smart_wallet.ak:45-48` (v0.2.0, the deployed wallet script); `frontend/src/components/AccountPanel.tsx:103-120`; `frontend/src/i18n/en.ts:172-173`; `frontend/src/components/TransferDialogs.tsx:148-156`; `off-chain/src/tx/owner.ts:357-382`; `off-chain/src/account.ts:107`; `README.md:64`

**Description.** The wallet's `spend` handler requires the wallet NFT on the UTxO it spends, before it looks at the redeemer. A UTxO at a Smart Wallet address that does not hold the NFT cannot be spent with any of the four redeemers, by anyone, the owner included. The library says so itself (`smart_wallet/checks.ak:279-281`). Funds enter a wallet through its `Deposit` alone, which takes the wallet UTxO as an input and which `owner_deposit` gates with the owner's signature.

Three things in the repository lead a person to send a plain transfer there:

- The account panel shows the address under "Smart Wallet", with a button "Copy the Smart Wallet address" and a link to an explorer. The README lists it as "Smart Wallet address, where the user's funds are", and a comment of the library calls it "the address users deposit to".
- "Pay someone" accepts any `addr_test1…` as the recipient and `buildOwnerPay` checks no recipient. Paying another person's OneSign account, with the address that person's panel gave them, builds and lands. So does a plain send from any wallet.
- `AddPermission` refuses the charged wallet as the `payee` of its own permission and no other script (`on-chain/lib/onesign/logic.ak:132`; `off-chain/src/tx/owner.ts:227-229`). A merchant that named a Smart Wallet as its treasury would receive every charge as an output nobody can spend. The plans of the app and the CLI use key addresses, so this needs the library to be called directly.

Nothing in the app or the documentation says that such a transfer cannot be recovered. The app reads the wallet by its NFT, so the lost funds never show in a balance.

**Impact.** Tokens or ADA sent to the address from an exchange, from another wallet, as a refund by a merchant, or with "Pay someone" to another account, are lost for good. Nobody gains them, and what the wallet already holds is not affected.

**Reproduction.** Not committed: the first needs the validator's source, which is not in this repository, and the second is a transaction that is accepted.

1. In a scratch project holding the upstream validator (which compiles to the hash shipped in `@contracts-library/meshjs`, section 5, A.9): `smart_wallet.spend` on an input at the wallet address with 5 ADA and 50 tokens, a well-formed `WalletDatum`, no NFT, and the owner's signature, once per redeemer (`Spend`, `UpdatePermissions { out_ix: 0 }`, `Deposit { out_ix: 0 }`, `Close`). All four fail at `expect assets.has_nft(own_input.output.value, own_hash, wallet_token_name)`. On the compiled scripts, 16 more attempts to recover such a UTxO, alone and inside the owner's own `OwnerSpend`, `Deposit`, `UpdatePermissions` and `Close`, are refused by the wallet script.
2. With the app's own operations on the in-memory chain of the off-chain tests: two accounts A and B; `pay(sessionOfA, recordA, recordB.address, 10 tUSDM)` is built, signed and lands. A goes from 100 to 90 tUSDM; an output of 10 tUSDM and 1.04 ADA sits at B's Smart Wallet address with no datum and no NFT; B's balance stays 0.

A payment to the account's own address is refused by the wallet script before it is signed (`frontend/src/lib/audit_actions.test.ts`, "paying the account's own Smart Wallet address is refused").

**Recommendation.** Refuse, in `buildOwnerPay` and in the dialog, a recipient whose payment credential is a script, or ask for an explicit confirmation: the loss is certain for a Smart Wallet address, and for another script it depends on that script. Say next to the address, and in the README, that funds enter through "Deposit" only and that a transfer to the address is lost; consider not offering it to copy. Refuse a script credential as the `payee` of a new permission unless the caller asks for it.

### OS-02 — A merchant's charge is built for whatever permission names its key: payee, asset and amount are never compared with what it sold

- **Severity:** Medium · **Status:** CONFIRMED · **State:** Fixed in f462d57 and 6650dc0: `buildPull` takes the terms the merchant sold (`expected: PullTerms`) and refuses with `TERMS_MISMATCH` a permission whose payee, asset, amount or period differ; the CLI's `pull` and the app's charge pass the terms of the plan, and the app matches a customer to one of the merchant's plans by every term before offering a charge.
- **Location:** `off-chain/src/tx/pull.ts:125-148`, `170-205` (the permission is found by its puller alone, `172-173`); `off-chain/src/tx/owner.ts:287-297`; `off-chain/src/cli.ts:534-552`; `frontend/src/lib/actions.ts:107-174`; `frontend/src/components/MerchantView.tsx:42-66`, `216-237`, `402`, `407-421`

**Description.** The contract protects the owner of a wallet, not the merchant. The owner writes every field of a permission: any payee but the wallet itself, any asset but ADA and the wallet's NFT, any positive amount (`on-chain/lib/onesign/logic.ak:118-134`). On the merchant's side nothing compares a permission with a plan. `buildPull` takes the permission whose puller is the payer's key, and reads the asset, the amount and the payee of the transaction from the datum; it has no parameter for what the merchant expects. The merchant view lists every permission that names the connected key, shows the payee only inside a folded "Technical detail", and answers a charge with "Charge confirmed". The app's plans hold the payee and the amount a merchant expects, and are matched to a permission by the key alone.

The fee, the collateral and the minimum ADA of the payment output are the merchant's (`off-chain/src/tx/pull.ts:99-111`).

**Impact.** A customer adds a permission with the merchant's key as its puller, the real token, the plan's amount and period, and its own address as the payee, and hands the merchant its account. The panel is the one of an honest subscription. Each charge then moves the customer's tokens to the customer, and costs the merchant its fee and the ADA of the payment output: about 2.14 ADA, of which 1.37 ADA go to the customer. The merchant receives nothing and is told it was paid. It can be repeated once per period, and the shortest period is a parameter of the customer's own account. A collector that charged every permission naming its key would lose that every period without a click.

From the CLI it takes an operator who replaces `account.json` by hand; the CLI's `pull` prints the terms after it has sent the charge.

**Reproduction.** Not committed: the transaction is accepted. On the in-memory chain of the off-chain tests, with the compiled scripts:

1. `buildAddPermission(builder, { state, payer: owner, permission: { puller: merchantKey, payee: owner.address, asset, amount, periodMs } })`, then the proposal and the apply that make the merchant a member.
2. The app's own `charge` by the merchant, or `buildPull(builder, { state, payer: payerOf(merchant) })`: built, and the only required signer is the merchant.
3. Observed, with the plan's 20 tUSDM: the merchant's ADA goes down by 2,142,671 lovelace (a fee of 776,401 and 1,366,270 that land at the customer's address) and it receives no token. The panel reads "20 tUSDM", the account's balance falls by 20 and the toast says "Charge confirmed". A second charge in the same period is refused. With a minimum period of 20 seconds, three charges in a minute cost the merchant 6.43 ADA.

**Recommendation.** Give `buildPull` the terms the merchant expects (payee, asset, amount, period) and refuse a permission that differs. In the merchant view, compare a permission with the plan of its key, show the payee and the asset in the panel, and block the charge, or ask for a confirmation that names what it costs, when they differ. A collector should register a subscription only after it has checked the datum against its plan.

### OS-03 — A pasted record's `tusdm` field decides which asset the app calls "tUSDM"

- **Severity:** Medium · **Status:** CONFIRMED · **State:** Fixed in 6650dc0: the names of the test dollars come from `frontend/src/config/network.ts` only (tUSDM of the team's policy, tTEST of the faucet); a record's own `tusdm` field no longer names anything, and an asset of any other unit is shown as an unknown token.
- **Location:** `frontend/src/lib/onesign.ts:160-166`, `232` (the field is kept if it is well-formed hex), `54` (`tokenOf`), comment `185-188`; `frontend/src/lib/actions.ts:79`, `190`, `217`, `299`; `frontend/src/components/PlanCard.tsx:53`, `203`; `frontend/src/components/TransferDialogs.tsx:50`, `68`, `144`, `168`; `frontend/src/components/MerchantView.tsx:133-136`, `224`, `409-419`; `frontend/src/lib/accounts.ts:109-115`

**Description.** `parseAccountRecord` derives the scripts of a pasted record again from its six parameters, and its comment says that "nothing of a record is taken on trust". One field is: `tusdm`, a policy id and an asset name, is kept as pasted. The app then calls that asset "tUSDM", with six decimals, and uses it for the deposit, the payment and the permission of a subscription. Nothing compares it with the token the app is configured with, and no screen shows the policy id. The existing test "does not take a token for tUSDM because of its name" covers a record without the field.

**Impact.**

- A merchant is handed a record by a customer. The customer has minted a token of its own with the asset name of tUSDM, funded its account with it and added a permission in it. The merchant view shows a balance of "150 tUSDM", a permission of "20 tUSDM every 5 min", the button "Charge 20 tUSDM" and the toast "Charge confirmed: 20 tUSDM". The merchant is paid in a token that is worth nothing, and pays the fee.
- An owner who pastes such a record for its own account is then offered deposits, payments and subscriptions in the other asset, while every label says tUSDM. This side does little: the owner has to hold the other asset for any of it to build, the builder's error names the unit by its policy, and no path moves the owner's real tUSDM under a false label. A subscription does write the permission in the other asset. The records of both views are kept in one store, by address, so a paste in the merchant view replaces the record the wallet view uses.

**Reproduction.** Not committed: the operations are accepted. With the app's own operations on the in-memory chain: a record `{ "parameters": { …the six… }, "tusdm": { "policyId": "<the policy of the customer's own key>", "assetName": "745553444d" } }`; then `deposit` and `subscribe` with that record, and `charge` by the merchant. The permission on chain names the customer's policy; `toAccountView(state, record.tusdm)` gives a balance of "150 tUSDM" and a permission of "20 tUSDM"; with the bare parameters the same state reads "0 tUSDM" and "20,000,000 tUSDM (147fc7…)". After the charge the merchant holds none of the real token and 20,000,000 units of the customer's.

**Recommendation.** On a public network ignore the `tusdm` of a record and use the configured token alone. Show any other asset by its policy and in base units everywhere an amount is named, the plan card and the dialogs included.

### OS-04 — The only copy of an account's parameters is one entry of the browser's storage

- **Severity:** Medium · **Status:** CONFIRMED · **State:** Fixed in 6650dc0: the onboarding asks for a copy of the account before money goes in ("Guardar copia y seguir"), home warns until one is kept, and the account menu exports and imports it (`frontend/src/lib/backup.ts`); a copy read back is parsed as a record of this network.
- **Location:** `frontend/src/components/NoAccountCard.tsx:62-86`; `frontend/src/lib/accounts.ts:109-125`; `frontend/src/components/MerchantView.tsx:351-355`; `frontend/src/components/WalletView.tsx:160-161`; `frontend/src/lib/actions.ts:458-493`; `frontend/src/types/index.ts:41-49`; `frontend/src/i18n/en.ts:390-391`

**Description.** An account is its six parameters: without the two seeds, nothing derives its scripts and addresses. The app keeps them in `localStorage` and nowhere else. No screen shows, copies or exports them, and nothing looks an owner's accounts up on the chain. The bin of the merchant view removes a record from both views without asking. A paste with the same address replaces a saved record without a word, and the address does not depend on two of the six parameters (OS-22). The merchant is told to ask the customer for parameters that the customer's app never shows.

While an account is being created the app keeps a pending record that has no wallet seed, and the parameters are returned only once the mint is confirmed. If the page is closed or the wait runs out after the mint was submitted, resuming does not look for the wallet that was minted: it mints a second one from another seed, and the first is in no list of the app.

**Impact.** Clearing the site's data, using another browser, the bin, or an overwrite leaves an account with funds and live permissions that the app cannot open: its owner cannot revoke or pay out through the app, while a merchant that kept its copy of the record goes on charging. It is recoverable by someone who knows how: for an account made by the app three of the six values are constants, one is the owner's key, and the two seeds are inputs of the two creation transactions, which an explorer shows; the record rebuilt from them and pasted into the app opens the account. An interrupted creation leaves behind a wallet with 1.5 ADA and two stake deposits, recoverable the same way.

**Reproduction.** Not committed. With the app's store: one created account selected in both views; `save(parseAccountRecord(<the same address, maxPermissions 4>), "merchant")` replaces the wallet view's record, whose `pull_permissions` is then not the deployed one; `remove(selected.merchant)` leaves `{"accounts":[],"selected":{"wallet":null,"merchant":null}}`. For the creation: the mint lands and the confirmation step throws; resuming says "half made" and mints again: three transactions, two wallets.

**Recommendation.** Offer the account as JSON to copy or download as soon as it is created, and say why. Ask before removing a record and before replacing one. Keep the wallet seed before the mint is submitted, and on resuming look for a wallet of the kept parameters first. Find an owner's accounts from the chain when a wallet connects.

### OS-05 — The provider's API key is part of the JavaScript the browser downloads

- **Severity:** Medium · **Status:** CONFIRMED · **State:** Fixed in 6650dc0: `just -f frontend/Justfile build-public` refuses to build while a provider key is set where Vite would read it, and deletes `dist/` if a key turns up in it, so a bundle meant to be published carries none; `just frontend` and the development server still read the key of `frontend/.env.local` for local use, and the docs say that a key in a bundle is public. **Resolved for the hosted app** in a1bbc24 (phase 6i): the version published at <https://onesign.pages.dev> is built with `VITE_PROVIDER=proxy` and no key, reads preprod through a Cloudflare Pages Function on its own origin that holds the key as a secret and lets through only the paths the app uses (deviation D9 of design.md), and `just deploy-web` refuses to publish a `dist/` that holds a Demeter key or the key of `frontend/.env.local`.
- **Location:** `frontend/src/hooks/useChain.tsx:44`; `frontend/src/lib/provider.ts:41-65`; `off-chain/src/network.ts:12-13`; `frontend/.env.example:5-9`, `23`

**Description.** `VITE_PROVIDER_API_KEY` is read through `import.meta.env`, which Vite writes into the bundle. A build made with a dummy key holds that key once, in `frontend/dist/assets/index-*.js`, next to `VITE_PROVIDER`. It is in no other file of the build, and the build holds no source map, no `.env` content and no mnemonic. At run time the key is also in every request: the first label of the host name for Demeter, a header for Blockfrost.

The object is passed whole (`createProvider(import.meta.env)`), so every other `VITE_*` variable of the build environment is written into the bundle as well: a build with an extra `VITE_AUDIT_UNRELATED` held it.

The project knows and says so, in five places (`frontend/.env.example:5-9`, `README.md:49`, `frontend/README.md:50-52`, `docs/design.md:1158-1160`, `docs/DEVELOPMENT.md:170`): the key has to be one of a test network because "Vite puts it in the page". Nothing in the repository serves a build: there is no hosting configuration, no workflow and no address of a deployed app, and the browser test serves on the loopback interface. The same example file says the key is the same as `DEMETER_API_KEY` of `off-chain/.env`, the one the CLI and the browser test use.

**Impact.** What the key opens is every endpoint of that project on the provider: reads of public chain data, `tx/submit` and `utils/txs/evaluate`. Whoever takes it from a served bundle can use up its quota, which turns the app to "Offline" for everyone and stops the CLI that shares it, and can use the team's project as a relay. It gives no power over anyone's funds: a transaction submitted through it is as valid as through any other node. No private data is behind it.

**Severity.** No secret leaks at the audited commit, so this is not the "secret leaks" of the scale. It is rated Medium for what follows the day a build is served: a denial of service that lasts until the key is replaced. The second reviewer would rate it Low, since the exposure is by design and documented. It becomes High for any build served to the public with a key that anything else depends on.

**Reproduction.** `cd frontend && VITE_PROVIDER=demeter VITE_PROVIDER_API_KEY=AUDITDUMMYKEY0123456789 npm run build`, then `grep -c AUDITDUMMYKEY0123456789 dist/assets/*.js`: 1 in `index-*.js`, 0 in `scalus-*.js`.

**Recommendation.** Before the app is hosted: keep the key on a server, behind a same-origin proxy that adds it, lets through only the paths and methods the app uses, and limits requests per address; or have each visitor give a key of their own at run time. Until then, use for any served build a key that nothing else uses, and replace it after the event. Pass `createProvider` the two variables it needs and not the whole object.

### OS-06 — A puller that is not a member can charge as soon as any member co-signs

- **Severity:** Low · **Status:** CONFIRMED · **State:** Fixed in 6650dc0 (texts; the validator is unchanged): D2 and row 11b of security.md say that a permission can be charged from its `start` once any member co-signs, and the app no longer says that the merchant cannot charge until the subscription is active.
- **Location:** `on-chain/validators/pull_permissions.ak:100-102`; ContractsLibrary `smart_wallet/checks.ak:51-65`; `docs/design.md:430-432`, `799-800`; `docs/security.md:93`; `frontend/src/i18n/en.ts:233-234`, `316`; `frontend/src/components/PermissionRow.tsx:71`, `119-125`

**Description.** A charge needs two signatures that nothing ties together: the wallet core wants one of any key in `members`, and `pull_permissions` wants the one of the permission's `puller`. A permission whose puller is not in `members` is charged when any other member, with or without a permission of its own, signs the same transaction. The owner cannot be that member: `Pull` refuses the owner's signature.

Deviation D2 says that "a permission whose puller is not yet a member cannot be charged, because the wallet's M-of-N floor fails", row 11b of security.md gives the Smart Wallet as what refuses such a charge, and the app shows such a permission as "Pending · Cannot charge yet" and says of the delay that "until it passes, the merchant cannot charge". All of that holds only while no member co-signs. `buildPull` refuses to build the charge; the exported `pullParts` and one more required signer build it.

**Impact.** The delay of the Settings is not a waiting period for a new merchant in a wallet that already has another merchant. A subscription left after its first transaction is not inert: from the `start` of its permission it can be charged with a member's help. The charge is still one the owner signed: amount, period, payee and `start` are those of the permission, and nothing more is taken than was authorised. A wallet whose only member is the owner is not exposed. In an uninterrupted subscription from the app there is no early window either, because the app sets `start` after the delay (`frontend/src/lib/flows.ts:32-44`).

**Reproduction.** Not committed: the transaction is accepted. Compiled scripts, local evaluator: account with members `[owner, C]` and permissions `[C's, D's]`, D not a member. `pullParts(state, { index: 1, period, validFrom: now, validUntil: now + 30 s })` paid by D is refused by the Smart Wallet. The same parts with `guard.pubKey({ keyHash: C })` build: required signers D and C. A second run by another reviewer gave the same for a co-signer that holds no permission, and a refusal for a stranger's or the owner's co-signature.

**Recommendation.** Correct D2, row 11b and the two strings: a permission can be charged from its `start`, and what the app should offer for a subscription the person gave up is "Revoke". If membership is meant to gate a charge, `Pull` has to read the Settings and require the puller among `members`, which changes the validator and needs a new deployment.

### OS-07 — An account cannot be left with the app or the CLI

- **Severity:** Low · **Status:** CONFIRMED · **State:** Fixed in 5c5192b: `off-chain/src/tx/exit.ts` adds `buildCloseWallet` and `buildCloseSettings` (members back to `[owner]` first, the Settings only after the wallet); the CLI has `close-account` and the app a "Close account" dialog (`AccountPanel.tsx`); the CLI's `pay` and the app's "Pay someone" can move ADA; and the two sentences of design.md now describe that exit.
- **Location:** `off-chain/src/index.ts` (no builder closes or removes); `off-chain/src/cli.ts:580-600`; `frontend/src/lib/actions.ts:205-222`; `frontend/src/components/TransferDialogs.tsx:119-127`; `docs/design.md:42`, `547-549`

**Description.** No builder, command or screen closes the wallet, removes a delegate or closes the Settings. `docs/design.md` says that "the dApp never removes the script without first removing the merchants" and that "the dApp still removes the script in order"; no code removes it at all. `buildOwnerPay` can move ADA, but the app and the CLI pass it the token only, while the app's deposit takes any amount of ADA.

**Impact.** For an account like the demo's, about 10.8 ADA stay behind when its owner stops using it: 4.51 ADA in the wallet UTxO, 2.26 ADA in the Settings UTxO and two stake deposits of 2 ADA. ADA deposited through the app cannot be taken out through the app or the CLI. Nothing is locked on chain: the exit exists and works on the compiled scripts (controls of `off-chain/src/audit_exit.test.ts`: removal 11,723 bytes, close 13,491 bytes, with the three scripts in the transaction), and the Settings then closes with the library's own parts.

**Reproduction.** `grep -rn "walletCloseParts\|closeParts\|walletUpdatePermissionsParts" off-chain/src frontend/src` finds the removal once, in a test (`attacks.integration.test.ts:728`, evaluated and not submitted), and no close.

**Recommendation.** Add a builder that closes an account (members back to `[owner]`, then `Close` with both deregistrations and the Settings as a reference input, then the Settings' own `Close`), let "Pay someone" move ADA, and correct the two sentences of design.md until then.

### OS-08 — The protection of limitation L1 was never run against the compiled wallet

- **Severity:** Low · **Status:** CONFIRMED · **State:** Fixed in efc3210 and 5c5192b: `off-chain/src/audit_exit.test.ts` (efc3210) is on `master` and runs the removal and the `Close` against the compiled wallet; 5c5192b adds attacks 13b (removal while a merchant is a member) and 13c (removal without the certificate) to the devnet battery.
- **Location:** `docs/security.md:149`; `off-chain/src/attacks.integration.test.ts:705-743`; `on-chain/validators/pull_permissions.ak:192-199`

**Description.** L1 is the one place where a mistake would let a merchant take a whole wallet: `pull_permissions` out of the wallet while a merchant is a member. What prevents it is two rules together: the wallet core demands a deregistration certificate when a script leaves, and `pull_permissions` refuses that certificate unless the owner is the sole member and no change is pending. Attack 13 covers a third thing, a deregistration outside the wallet. No test of the project evaluates or submits the owner's removal while a merchant is a member or a change is pending, nor a removal without the certificate. The two conjuncts on `members` and `next` are covered by unit tests of the handler on synthetic transactions alone: deleting either line changes no outcome of the battery.

**Impact.** A regression in either rule, or a later version of the library that stopped demanding the certificate, would pass `just test`.

**Reproduction.** `grep -rn "deregisterWithdrawalScript\|walletUpdatePermissionsParts" off-chain/src frontend/src` (leaving the `audit_` files out) finds lines 716 and 728 of the battery and nothing else.

**PoC.** `off-chain/src/audit_exit.test.ts` runs, without a network and on the compiled Smart Wallet, `pull_permissions` and `owner_deposit`: the removal and the `Close` while a merchant is a member, after its permission is revoked, and while its removal is only proposed (all refused by the `publish` of `pull_permissions`); the removal without the certificate (refused by the wallet); the removal without the Settings; and the two controls.

**Recommendation.** Keep that test, and add both cases to the devnet battery, expecting `pull_permissions` and the Smart Wallet.

### OS-09 — An `end` beyond 2^53 is written, and the library can then no longer read the account

- **Severity:** Low · **Status:** CONFIRMED (the mechanics); no shipped path reaches it · **State:** Fixed in 5c5192b: `checkNewPermission` refuses an `end` that is not a safe integer, and `settingsParams` and `account-create` bound the delay to a year. `decodeAccountState` can also skip an unreadable entry (`allowUnreadablePermissions`) and `buildRevoke` takes an index, though neither the app nor the CLI uses those two yet.
- **Location:** `off-chain/src/tx/owner.ts:208`, `220`; `off-chain/src/codec.ts:144-149`, `229-232`; `off-chain/src/state.ts:139`; `off-chain/src/cli.ts:351`; `on-chain/lib/onesign/logic.ak:125-128`

**Description.** `buildAddPermission` checks that `periodMs` and `start` are integers that JavaScript holds exactly; it compares `end` with `start` and nothing more, and the validator puts no upper bound on it. The decoder refuses a time it cannot hold exactly, and the state is decoded as a whole: one permission that fails makes the read of the account fail. So a permission with `end: 2 ** 60` is built and accepted by the scripts, and from then on `fetchAccountState` throws `UNEXPECTED_DATUM` for that account. The app shows "The account could not be read", and neither the app nor the CLI can revoke, deposit or pay, since each reads the state first.

**Impact.** The owner loses the use of the account through the shipped tools. Control on chain is intact, and the lock is the same for both sides: a merchant's charge needs the state too. A reader that clamps the one integer lets the library's own builders revoke the permission, after which the account reads again. No path of this repository takes an `end` from anyone but the caller: the CLI's `subscribe` and the app's plans have none. Nothing a merchant writes can do it, since the period a charge records is forced by the contract. It would be High the day a plan's `end` came from a merchant.

The CLI reaches a like state by itself: `account-create` takes any integer as the delay, and with a delay near 2^53 the first proposal writes a `next_apply` that the reader refuses.

**Reproduction.** Not committed. `buildAddPermission(builder, { state, payer, permission: { …, end: 2 ** 60 } })` builds and the scripts accept it; `decodeAccountState` on the wallet output it makes throws "permission end is not a safe integer".

**Recommendation.** Check `end` with `Number.isSafeInteger`, as the other two are, and bound the delay. Decode the permissions one by one, so that an entry the library cannot read is reported and can still be revoked by its index.

### OS-10 — A payee given as a stake address is accepted, and another address is written

- **Severity:** Low · **Status:** CONFIRMED · **State:** Fixed in 5c5192b: `assertPaymentAddress` (`off-chain/src/codec.ts`), called by `checkNewPermission`, refuses a payee that is not a base or enterprise address of the network, or that does not encode back to the same string.
- **Location:** `off-chain/src/tx/owner.ts:195-236`, `281`; `off-chain/src/codec.ts:185`; `@contracts-library/meshjs/src/common.ts:36-68`

**Description.** `checkNewPermission` does not look at the kind of address a payee is. The library's `addressToData` reads the credential of a reward address as a payment credential, so a payee given as `stake_test1…` is written as the enterprise address of that stake key. The permission the builder returns still shows the string that was passed in; every later read shows the address that was written.

**Impact.** Every charge pays to an address that the payee's wallet does not list. For a key the funds are not lost: a wallet of the same seed can sign for the stake key. For the reward address of a script they go to that script's own address; for OneSign's two delegates, whose reward addresses the README publishes, that is for good, since neither script can be spent from. In the app and the CLI the payee is the merchant's own payment address, so this needs the library to be called with such a payee.

**Reproduction.** Not committed. Payee `stake_test1upzks0…`: the datum holds `addr_test1vpzks0…`, whose payment key hash is the stake key hash of the merchant's wallet; `buildPull` builds and 20 tUSDM go to that address.

**Recommendation.** Refuse a payee that is not a base or an enterprise address, and return the permission as decoded from what was written.

### OS-11 — The next list of members is built on the pending one as the provider states it

- **Severity:** Low · **Status:** CONFIRMED · **State:** Fixed in 5c5192b: `buildProposeMembers` refuses a key that is not the owner, a member in force or the puller of a permission; the app shows the current and the proposed lists in the propose step of both dialogs (`MembersPreview`) and flags an unknown key; the CLI prints the list before it signs.
- **Location:** `off-chain/src/tx/members.ts:36-44`, `77-116`; `off-chain/src/state.ts:161-168`; `frontend/src/components/PermissionsCard.tsx:63-68`; ContractsLibrary `settings/spend.ak:44-54`

**Description.** A new proposal replaces a pending one, so `membersWith` starts the next list from the pending list, which it reads in the Settings UTxO as the provider returned it. `buildProposeMembers` checks that the owner is in the list, that no key is there twice and that the list is not the one in force. The Settings validator does not look at the old `next`, and the new datum does not depend on it. A provider that serves the true Settings UTxO with an invented pending list `[owner, X]` therefore has the owner sign `[owner, X, merchant]`, in a transaction that is valid on the true chain: built on the lie and on the truth it is the same transaction, byte for byte. A lie about the list in force does not work: the scripts refuse it.

**Impact.** After the apply a stranger's key is a member. No funds move: a member without a permission cannot charge by itself. It can co-sign for a puller that is not a member (OS-06), and `pull_permissions` cannot leave the wallet until the owner takes the key out, which one proposal does. It takes a provider that fabricates a datum. The app shows the invented key before the owner signs, in the box of the pending change, though not in the dialog of the step; the CLI prints the list after it has sent it.

**Reproduction.** Not committed. Settings UTxO served with `next = [owner, ee…ee]`: `membersWith(state, merchant)` is `[owner, ee…ee, merchant]`; the proposal built on it and the one built on the true UTxO have one hash; after the apply the members in force are those three.

**Recommendation.** Show the whole list in the step that asks for the signature. Refuse to propose a key that is neither the owner's nor the puller of a permission of the wallet.

### OS-12 — The fee and the collateral of a transaction are whatever the provider's parameters make them

- **Severity:** Low · **Status:** CONFIRMED (such transactions are built); PLAUSIBLE (the loss of a collateral) · **State:** Fixed in 5c5192b: `buildUnsigned` refuses a fee over 5 ADA or a collateral over 10 ADA (`EXCESSIVE_FEE`), `frontend/src/lib/tx.ts` checks the same caps before the wallet is asked, the CLI prints both before it signs, and security.md lists the provider. The caps are one default for every operation.
- **Location:** `off-chain/src/node.ts:185-192`; `off-chain/src/tx/common.ts:59-60`, `75-91`; `off-chain/src/cli.ts:227-240`; `frontend/src/lib/tx.ts:283-292`

**Description.** The builder takes the protocol parameters from the provider and MeshJS checks their types only. Every builder returns the fee before anything is signed, and neither caller uses it: the CLI signs, submits and prints the fee afterwards, and the app never reads it. In the browser the wallet's own prompt is the only place a person sees the fee.

**Impact.** With `minFeeB` a thousand times its value, a charge is built with a fee of 156 ADA where 0.78 is due; with a collateral percentage of 50,000, with 388 ADA of collateral. A node accepts a fee that is too high. A wrong or hostile provider can so burn the signer's ADA, and it can hold back a signed transaction (OS-35). It cannot redirect anything a wallet holds (section 3.3). The provider is chosen by whoever builds the app or runs the CLI.

**Reproduction.** Not committed. A charge built with the provider's `minFeeB` multiplied by 1,000: a fee of 156,002,020 lovelace and a total collateral of 234,003,030, where the true figures are 776,401 and 1,164,602. With a collateral percentage of 50,000: a collateral of 388,200,500.

**Recommendation.** A ceiling on the fee and on the collateral per operation, checked before signing, and both shown before the CLI signs. List the provider among what is trusted in security.md.

### OS-13 — A wallet funded to the lovelace asked for stops being chargeable at period 24

- **Severity:** Low · **Status:** CONFIRMED · **State:** Fixed in 5c5192b: `buildAddPermission` and `buildOwnerPay` require the ADA of the datum with every permission at its largest period (`maxPeriodPermissionsData` in `off-chain/src/tx/owner.ts`), and the app computes `pullAdaShortfall` and blocks the merchant's charge with the amount missing.
- **Location:** `off-chain/src/tx/common.ts:145-161`; `off-chain/src/tx/pull.ts:193-195`; `off-chain/src/tx/owner.ts:366-368`; `off-chain/src/state.ts:144`; `frontend/src/components/MerchantView.tsx:62-64`

**Description.** A charge cannot add ADA to the wallet, and the number of the period it writes takes one more byte from period 24 on, and another from 256. A deposit with its ADA field left empty adds the ADA of the largest datum. One with a figure typed in does not, and when a permission is then refused for lack of ADA, the error names the exact shortfall of today's datum ("Deposit at least 292920 lovelace first"). A wallet funded with exactly that has no room for the extra byte: from period 24 every charge is refused by the builder for 4,310 lovelace, while the state still says the permission can be charged and the button of the merchant view stays enabled. `buildOwnerPay` leaves the same floor when it pays ADA out, which neither the app nor the CLI does.

**Impact.** A merchant stops being paid for a reason it cannot fix: only the owner deposits. Recoverable by a deposit of a few thousand lovelace. The owner gains nothing it did not already have, since it can revoke.

**Reproduction.** With the CLI's calls on the in-memory chain: `deposit 100 0.5`, the refusal, a deposit of the 292,920 lovelace it names, `subscribe`. Periods 1 and 23 build; period 24 is refused for 4,310 lovelace and period 256 for 8,620. Through the app, which rounds the figure up to 0.01 ADA, the first refusal came at period 256. The refusal itself is `audit_builders.test.ts`, "is refused before it is built when the wallet lacks the ADA of its next datum".

**Recommendation.** Have the shortfall that is named, and the floor of `buildOwnerPay`, count each permission at its largest, as `lovelaceToDeposit` does, and have the state say when a charge is blocked by ADA.

### OS-14 — Known limitation L2 needs no view of the mempool, and reaches further than stated

- **Severity:** Low · **Status:** CONFIRMED (the prediction); PLAUSIBLE (the block, which the project's own devnet test shows) · **State:** Acknowledged: 5c5192b picks the seed at random among the payer's ADA-only UTxOs (`pickSeed`, Web Crypto), has the CLI submit the launch and the mint back to back, and says both in L2. The app still waits for the launch to be in a block, and a payer with one or a few such UTxOs leaves few seeds to guess. Accepted for the preprod demo: no funds are at risk, each block costs the stranger 2 ADA per credential, and the app and the CLI retry from another seed.
- **Location:** `off-chain/src/tx/account.ts:61-77`, `321-323`; `off-chain/src/cli.ts:364-396`; `frontend/src/lib/actions.ts:454-484`; `docs/design.md:551-589`

**Description.** L2: whoever registers a delegate's stake credential before the wallet is minted blocks the mint, at the cost of a stake deposit. The document reads as if the stranger had to learn a hash in time. It does not have to watch the mempool. Once the Settings is launched, everything the mint will register follows from public data and two guesses: the seed of the wallet is picked by a public rule (the largest UTxO of the payer that holds only ADA), the owner and the Settings are on chain, and the two remaining parameters are the defaults of the CLI and constants in the app. Both the CLI and the app wait for the launch to be in a block before they send the mint. An onlooker can compute the hashes of the mint and of each retry, and register them first.

The same certificate also closes the way back for a script that left a wallet: once `pull_permissions` is out, its credential is unregistered, anyone can register it, and since the script approves a deregistration only while leaving a wallet, that instance can never be listed again.

**Impact.** As L2 says: no funds at risk, the account is not created, and each block costs the stranger 2 ADA it cannot get back. A payer with a single UTxO has no second seed, and the retry ends in `NO_SEED_UTXO`.

**Reproduction.** Not committed. From a launch alone, the first guess equals the two delegate hashes of the mint and the second those of the retry, for payers with UTxOs of `[1000, 1000]` and `[300, 20, 900, 45]` ADA.

**Recommendation.** Send the launch and the mint one right after the other, since the mint is already built on the launch, and do not pick the seed by a rule an onlooker can follow. Say in L2 that the hashes can be predicted.

### OS-15 — Nothing in the development CLI refuses mainnet

- **Severity:** Low · **Status:** CONFIRMED · **State:** Fixed in 5c5192b: `loadEnv` refuses mainnet unless `ONESIGN_ALLOW_MAINNET=1`, checks the name with `Object.hasOwn`, and `wallets` and `balances` take the configured network (`off-chain/src/node.ts`, `off-chain/src/cli.ts`).
- **Location:** `off-chain/src/node.ts:85-104`; `off-chain/src/network.ts:8`; `off-chain/src/cli.ts:104-126`, `650`; `off-chain/src/wallets.ts:140`

**Description.** With `CARDANO_NETWORK=mainnet` the CLI opens a session on mainnet and signs with the mnemonics of its test wallets. It takes a deliberate step: the committed root `.env` names preprod. The network is checked with `in`, which also accepts `constructor` and `toString` and then fails further on. With no network set it is `preview`. `just wallets` and `just balances` assume a test network and preprod whatever the variable says. `docs/design.md`, section 7, puts mainnet out of scope.

**Impact.** A session on mainnet with keys that are kept in a file as test keys are. Nothing of this repository was sent there.

**Reproduction.** `loadEnv` with `CARDANO_NETWORK=mainnet` gives network id 1 and the provider's mainnet host; with `constructor` the name is accepted and the network id is a function.

**Recommendation.** Refuse mainnet in `loadEnv` unless a second variable asks for it, check the name with `Object.hasOwn`, and derive the network of `wallets` and `balances` from the same variable.

### OS-16 — Hashes and asset names are not checked for form, in either direction

- **Severity:** Low · **Status:** CONFIRMED · **State:** Fixed in 5c5192b: `isHash28Hex` and `isAssetNameHex` (`off-chain/src/codec.ts`) are checked when encoding (`checkNewPermission`, `permissionToData`, `buildProposeMembers`) and when decoding (permissions, members, delegate keys).
- **Location:** `off-chain/src/tx/owner.ts:223-226`; `off-chain/src/codec.ts:66-68`, `94-97`, `219-225`; `off-chain/src/tx/members.ts:84-93`; `@meshsdk/common/dist/index.js:1588-1592`

**Description.** A policy id, an asset name and a member are taken as any string, and MeshJS encodes a string that is not hex as its UTF-8 bytes. `buildAddPermission` builds a permission for the policy `not-a-policy`, for an asset name of 33 bytes, and for a policy of 27 bytes with the missing byte moved into the name; `buildProposeMembers` takes a bech32 address, a hash of 27 bytes, or the owner twice in different case. The puller of a new permission is checked. The decoder checks no length either, and a unit is the two strings joined: the permission with the byte moved reads as one in tUSDM.

**Impact.** No funds move wrongly: the scripts refuse the charge of such a permission. From the app and the CLI these values come from their own configuration, so only the reading side can be reached: a customer that writes such a permission with tooling of its own gets it shown to the merchant as a chargeable permission in tUSDM, and the charge then fails when it is evaluated, before anything is signed. A member that is not a key has to be removed before `pull_permissions` can leave the wallet.

**Reproduction.** Not committed. `buildAddPermission` with `policyId: "not-a-policy"` builds and writes the bytes `6e6f742d612d706f6c696379`. With the policy of 27 bytes the state reads `chargeable: true` and `buildPull` fails with `EVALUATION_FAILED` in `pull_permissions`.

**Recommendation.** Require 56 hex characters for a policy and for a member, and an even number of hex characters up to 64 for a name, when encoding and when decoding.

### OS-17 — A partial failure of the provider reads as a closed account, and its word is taken for an address

- **Severity:** Low · **Status:** CONFIRMED · **State:** Fixed in 5c5192b: `decodeAccountState` checks the address and the single NFT of both UTxOs and refuses a `now` that is not positive; `findNftUtxo` asks again and reports a failed query as an error, not as a closed account; `chainTime` refuses a time that is not positive. `waitForTx` still takes one sighting as a confirmation (its `minConfirmations` is unused).
- **Location:** `off-chain/src/state.ts:106-171`, `178-185`, `188-199`, `227-232`; `off-chain/src/wait.ts:71-76`; `@meshsdk/provider/dist/index.js:1273-1316`

**Description.**

- MeshJS answers an empty list for any error of `fetchAddressUTxOs`, and the library turns an empty list into "the account was not created on this network, or was closed". A provider that is down altogether is reported as such, since the time of the chain is read by a call that throws; one that fails on the UTxO query alone is not.
- The two UTxOs of an account are picked by their NFT, and the address of what comes back is not compared with the one that was asked. `decodeAccountState`, given two UTxOs directly, compares the two script hashes of the wallet datum and nothing else.
- A latest block with no time gives a "now" of zero, and a negative one is taken as it is.
- `waitForTx` takes one sighting of an output as a confirmation, with no depth.

**Impact.** A wrong balance or wrong members can be shown, and a failing provider can tell a person that the account is gone. None of it moves funds: what is built on a false reading is refused by the scripts or by the ledger.

**Reproduction.** Not committed. With a stub in place of the provider: a failure of the UTxO query alone gives `ACCOUNT_NOT_FOUND … or was closed`; a provider that refuses every call gives its own error; a wallet UTxO returned with another address is accepted.

**Recommendation.** Compare the address and the NFT of both UTxOs with the account's in `decodeAccountState`, tell "no answer" from "no UTxO", and refuse a time that is not a positive number.

### OS-18 — The app takes a person's identity from the wallet's change address alone

- **Severity:** Low · **Status:** PLAUSIBLE (no wallet extension was driven) · **State:** Fixed in 5c5192b: the owner gate, the merchant's permissions and the resume of a creation use the payment keys of the change, used and unused addresses (`keyHashes` in `frontend/src/lib/wallet.ts`, `frontend/src/lib/tx.ts`, `useTx.tsx`, `MerchantView.tsx`).
- **Location:** `frontend/src/lib/wallet.ts:52-71`; `frontend/src/lib/tx.ts:242-246`, `262`; `frontend/src/hooks/useTx.tsx:198-199`; `frontend/src/hooks/useWallet.tsx:123-149`; `frontend/src/components/MerchantView.tsx:53`, `402`; `frontend/src/lib/actions.ts:121`

**Description.** The owner of a new account is the key of `getChangeAddress()` at that moment. Every later action of an owner, and the recognition of a merchant, is gated on the key of the same call, which the app repeats every 20 seconds and after each transaction. CIP-30 promises only "an address owned by the wallet". A wallet that returns a fresh change address each time would create an account and then be told "This account belongs to another wallet", although it holds the owner's key and would sign.

**Impact.** No effect on funds or on control on chain: the gate only disables buttons, and what authorises is the signature. For such a wallet the app is unusable. `frontend/README.md:56` says "Any CIP-30 wallet", and `docs/design.md:1391-1392` says that none was driven by the project's own tests.

**Reproduction.** By reading: the gate has no fallback to the wallet's used addresses. What a given wallet answers was not observed.

**Recommendation.** Gate on the payment keys of all the wallet's addresses, or turn the gate into a warning and let the signing step decide, which already refuses a wallet that cannot sign. Say which wallets were tried.

### OS-19 — What is read back from the browser's storage is trusted

- **Severity:** Low · **Status:** CONFIRMED · **State:** Fixed in 5c5192b: `frontend/src/lib/accounts.ts` keeps a stored account only with valid parameters, the derived wallet address (when the blueprint is bundled) and a well-formed token; a pending record's hashes and integers are checked, and resuming drops it unless its Settings is on chain (`settingsLaunched` in `actions.ts`). Which token a stored record names is OS-03.
- **Location:** `frontend/src/lib/accounts.ts:32-53`, `154-173`; `frontend/src/lib/actions.ts:190-199`, `419-431`

**Description.** A stored account needs a string `address` and an object `params` to be accepted: the address is not derived again and the token is not validated as it is on a paste. A stored pending account is checked for the types of its fields only, and any transaction hash the provider knows keeps it alive.

**Impact.** It takes write access to the origin's storage, which a script in the page or another app served from the same origin has. With it: a label of one account over the parameters of another in the pickers; `tusdm` set to `lovelace`, which makes "Deposit 7 tUSDM" deposit 7 ADA (into the signer's own wallet); a pending record that skips the launch, so that the owner pays for the mint of a wallet bound to a Settings that does not exist (6.3 ADA). Reads and builds never use the stored address: they derive from the parameters, and the decoder checks the chain against them.

**Reproduction.** Not committed. The store accepted `[{ address: <the demo's>, params: <another account's>, tusdm: { policyId: "lovelace", assetName: "" } }]`; the deposit moved the account's lovelace from 4,512,570 to 11,512,570 and no token.

**Recommendation.** Pass stored entries through the validation of a paste and drop those whose address is not the derived one; check the lengths and integers of a pending record, and that its launch made that Settings output.

### OS-20 — An amount typed with a thousands separator is read as a decimal

- **Severity:** Low · **Status:** CONFIRMED · **State:** Fixed in 5c5192b: `parseAmount` refuses a figure shaped like `1,000` and, given the interface language, the other decimal mark; both dialogs show the amount as read.
- **Location:** `frontend/src/lib/format.ts:74-80`; `frontend/src/components/TransferDialogs.tsx:50-51`, `117`, `144`, `221`

**Description.** The hints of the two dialogs print grouped figures ("1,000"), and the parser reads `1,000` and `1.000` as one. The result is always less than was meant, never more. The dialog does not show the amount as read; the toast does, before the wallet is asked ("Depositing 1 tUSDM").

**Impact.** A person who types a grouped figure sends a thousandth of what was meant.

**Reproduction.** `parseAmount("1,000", 6)` is 1,000,000 base units; `"25,000"` reads as 25; two separators are refused.

**Recommendation.** Refuse `^\d{1,3}[.,]\d{3}$`, or take the decimal mark of the interface language alone, and show the amount as read in the dialog.

### OS-21 — Outputs sent to a Smart Wallet address stay there for ever and cost the app on every confirmation

- **Severity:** Low · **Status:** CONFIRMED (the mechanics); PLAUSIBLE (the effect on a provider's limits) · **State:** Fixed in 5c5192b: the operations of the app and the CLI on an account wait at its script addresses with the NFT as the asset filter, and the history is read by the wallet NFT (`assets/<unit>/transactions` in `frontend/src/lib/history.ts`).
- **Location:** `frontend/src/lib/history.ts:200-229`; `frontend/src/config/network.ts:17`; `frontend/src/lib/charges.ts:60-66`; `frontend/src/lib/tx.ts:147-150`; `off-chain/src/wait.ts:60-83`; `@meshsdk/provider/dist/index.js:1273-1300`, `1737-1773`

**Description.** Anyone can send an output to an account's address, and it can never be spent (OS-01). The state and the balance of the account are not touched: they are read by the NFT. Two other readings are by address:

- The history shows the last 25 transactions of the address. Twenty-five strays fill it: the strip of periods then shows the last charge only, and a merchant is told "No permission on this account" where it would have seen the date of a revocation.
- The wait for a confirmation fetches every UTxO of the addresses it watches, with no asset filter, every 3 seconds. A hundred strays cost one more request per poll. A stray that carries a reference script costs two more requests each, on every poll: 100 of them made 202 requests. `waitForTx` swallows errors, so once the provider limits the key every confirmation at that address ends in the five-minute timeout, although the transaction landed.

**Impact.** Each stray costs its sender about 0.85 ADA (1.03 ADA with a reference script), for good. Funds and control are not affected. Whether a few hundred strays reach a provider's limit was not measured.

**Reproduction.** Not committed. On the in-memory chain, 25 payments to the wallet address are each listed as "other" and fill the history. With a stub in place of the provider, 25 strays make 2 requests per poll and 250 make 4; 100 strays with a reference script make 202.

**Recommendation.** Wait on a script address with the NFT filter, as the state is read; read the history by the NFT or page past 25.

### OS-22 — The check of a pasted record binds less than its comments and tests say

- **Severity:** Low · **Status:** CONFIRMED · **State:** Fixed in 5c5192b: `parseAccountRecord` compares the Settings address and policy and both delegates' script hashes and reward addresses of a deployment record with the derived ones, so another `maxPermissions` or `minPeriodMs`, or another build's validators, is refused and the demo account is absent; the two comments are corrected. A record that states no scripts is still compared with nothing.
- **Location:** `frontend/src/lib/onesign.ts:185-188`, `222-228`; `frontend/src/lib/demo.ts:11-14`; `frontend/src/i18n/en.ts:137`; `frontend/src/lib/accounts.test.ts:145-153`; `off-chain/src/account.ts:205-212`

**Description.** A record is accepted when the wallet address derived from its parameters is the one it states. That address depends on the owner, the two seeds and the delay. It does not depend on `minPeriodMs`, on `maxPermissions` or on OneSign's two validators: the wallet script comes from the library's package.

- A record with the true address and `maxPermissions: 4` is accepted and saved over the working one. Every read then fails ("The account could not be read"), until the right record is pasted again. A record of bare parameters states no address to compare.
- The comments say that a record made "from other validators" is refused and that a build "with validators changed since the deployment has no demo account". With another `pull_permissions` in the blueprint the demo account is derived all the same; reading it then fails with a message that blames the wallet, and a new account is created with whatever validators were built, with no warning.

What protects funds holds: `decodeAccountState` refuses a wallet whose spender or depositor is not the derived one (`off-chain/src/state.ts:117-128`; `audit_onesign.test.ts`, "is not read when its spender is another script").

**Impact.** A wrong paste makes an account unreadable in that browser until the right record is pasted again (OS-04). A build with other validators fails closed, with a message that blames the wallet.

**Reproduction.** `parseAccountRecord` on the deployment record with `maxPermissions: 4`, or with `minPeriodMs: 1`: accepted, same address, another `pull_permissions` hash. With the two validators swapped in the blueprint: the same wallet address.

**Recommendation.** Compare the two derived script hashes with the record's as well, as `checkDeployment` does, and correct the two comments. The audit branch pins the demo account script by script (`audit_onesign.test.ts`, "are the ones the demo account was deployed with").

### OS-23 — Places where what is shown and what is done can differ

- **Severity:** Low · **Status:** CONFIRMED · **State:** Fixed in 5c5192b: a plan is matched to a permission by all its terms (`permissionMatchesPlan`), with a warning and no "Continue" when they differ; the subscribe dialog shows the amount, period and token on chain; the toast reports the amount charged.
- **Location:** `frontend/src/components/PlanCard.tsx:203`, `252-254`; `frontend/src/lib/flows.ts:83-93`; `frontend/src/components/PermissionsCard.tsx:263-271`; `frontend/src/components/MerchantView.tsx:407-421`

**Description.**

- A plan is matched to a permission by the merchant's key alone. A plan card reads "In progress" or "Active" for any permission of that key, whatever its terms, and "Continue" then makes the merchant a member while the dialog shows the plan's terms.
- "Finish activating" describes any permission as an amount of tUSDM, whatever its asset.
- The toast of a charge reports the amount read before the charge, not the amount charged.

**Impact.** A person can be shown the terms of a plan while completing the activation of another permission. It takes a permission the owner signed earlier with other tooling, and the list of permissions on the same screen shows its real terms.

**Reproduction.** Not committed. On the in-memory chain, with a permission of 500 tUSDM a minute to another address already in the wallet for the plan's key: `subscribe` for the plan "20 tUSDM every 5 min" ran its proposal and its apply, in two transactions and with no `AddPermission`, and the merchant then charged 500.

**Recommendation.** Match a plan to a permission by all its terms, and describe what is on chain where the two differ.

### OS-24 — The validators are built from dependencies pinned by a tag that can move

- **Severity:** Low · **Status:** CONFIRMED (the mechanics); the consequence needs an upstream change · **State:** Fixed in 5c5192b: `on-chain/aiken.toml` and `aiken.lock` pin the three dependencies by commit, and the root `just build` runs `verify-deployment`. `aiken build -D` was not adopted.
- **Location:** `on-chain/aiken.toml:3`, `13-31`; `on-chain/aiken.lock:19-37`; `on-chain/Justfile:11-13`; `.gitignore:8-9`

**Description.** `aiken-lang/stdlib` v4.0.0 and `contracts-library-aiken` v0.2.0 are compiled into both validators. They are fetched from GitHub by tag; the lock holds no commit and no hash, Aiken keeps `<owner>-<repo>-<tag>.zip` in a cache it never checks again, and GitHub reports all three tags as not immutable. The blueprint is not committed: every clone builds its own. The compiler version of `aiken.toml` is advisory: another Aiken builds with a warning, and the recipe copies the blueprint all the same.

**Impact.** If a tag moved, or a cache held other bytes, a clone would compile other validators with no error. Nothing drifted today: the three tags still point at the commits of the cached archives, and a build of the tracked source gives the hashes of the deployment record. The only comparison of the built hashes with the recorded ones is `just verify-deployment`, which no other recipe runs; with other validators the app reads the demo account as broken (OS-22) and creates new accounts with whatever was built.

**Reproduction.** In a scratch home directory: the cached archive of `stdlib` replaced by one with a single line of `list.has` changed, under the same name. A cold `aiken build` said "Fetched 3 packages from cache", 0 errors, 0 warnings; both validator hashes changed and `aiken.lock` stayed byte for byte the same.

**Recommendation.** Give each dependency its commit as `version`, which Aiken accepts: `dfdf5ffc4fa28896c075f06faf2bf6709a11cc5e` (stdlib v4.0.0), `14845802e638f57c1a241a667fcc3fda1ba042fe` (contracts-library-aiken v0.2.0), `96b6ecea3669e5c71dfda40f5669872b1d9af11d` (fuzz v3.0.0). Build with `aiken build -D`, which fails on a compiler of another version. Compare the two blueprint hashes with the recorded ones in `just build`.

### OS-25 — Dependencies with published advisories: none is reachable, two sit next to the keys

- **Severity:** Low · **Status:** CONFIRMED · **State:** Fixed in 5c5192b: `off-chain` is on Vitest 5.1.2, both packages override `undici` to 7.30.5 (`@fastify/busboy` left the lock), and `crypto` is out of the polyfills and aliased to a Web Crypto shim (`frontend/src/shims/crypto.ts`).
- **Location:** `off-chain/package.json:42-46`; `off-chain/package-lock.json:704`, `3222`, `3404`, `3447`, `3960`; `frontend/package-lock.json:272`, `2837`, `5258`; `frontend/vite.config.ts:58-61`; `off-chain/src/testing/devnet.ts:23-25`

**Description.** `npm audit` reports 13 entries in each package.

| Where it runs | What | Reachable |
|---|---|---|
| The browser | `elliptic` 6.6.1 (low; no fixed version), through the `crypto` polyfill of `vite-plugin-node-polyfills` | No. It is bundled and initialised; nothing calls `createSign`, `createVerify` or `createECDH`, and the page holds no key: signing happens in the CIP-30 wallet |
| The Node process that signs (the CLI, the preprod e2e) | `undici` 5.29.0 and `@fastify/busboy` 2.1.1 (high), through `@meshsdk/core` → `@meshsdk/provider` → `@utxorpc/sdk` → `@connectrpc/connect-node`; five more entries are flagged only for depending on them | No. `connect-node` takes `Headers` from it, on Node older than 18 only; the two providers the project builds use axios. Not in the browser bundle |
| Development only (off-chain) | `vitest` 2.1.9 and `tinypool` 1.1.1 (critical), `vite` 5.4.21 (high), three moderate | No. The recipes run `vitest run`: no UI or API server listens. The test processes do load the mnemonics file when it exists (`testing/devnet.ts:23-25`) |

The frontend's own toolchain (`vite` 8.4.2, `vitest` 5.1.2) has no advisory.

**Impact.** None found: no advisory is on a path the project runs. The two critical ones are in the test runner, whose processes read the mnemonics file.

**Reproduction.** `npm audit --json` in both packages: 13 entries each, and 7 each with `--omit=dev`. `npm ls undici @fastify/busboy elliptic vitest`.

**Recommendation.** Move `off-chain` to the Vitest the frontend already uses. Override `undici` to a fixed version in both packages and run the tests again, or wait for MeshJS. Leave `crypto` out of the polyfills, or alias it to the three functions MeshJS uses.

### OS-26 — The files that hold secrets are ignored by their exact names, and the tracked `.env` is read first by the CLI that signs

- **Severity:** Low · **Status:** CONFIRMED · **State:** Fixed in 5c5192b: `.gitignore` ignores `.env.*`, `off-chain/.env*` and `frontend/.env*` but the examples, and `loadEnv` refuses a provider key or a mnemonic found in the tracked root `.env`.
- **Location:** `.gitignore:15-20`; `off-chain/src/node.ts:80-83`; `off-chain/src/cli.ts:612-614`, `642`; `frontend/e2e/preprod.mjs:94-96`

**Description.** Git ignores `off-chain/.env`, `off-chain/account.json` and `.env.local`. A copy or a variant is not ignored: `off-chain/.env.bak`, `off-chain/.env.preprod`, `off-chain/.env~`, a root `.env.bak`. `loadEnv` reads the tracked root `.env` first, then `.env.local`, then `off-chain/.env`, and the first value found wins. A mnemonic or a provider key typed into the tracked file therefore works, silently, and is one `git add -A` from the history. The check that `just wallets` makes before it writes a mnemonic has no counterpart on reading. `just wallets` and `just balances` read `off-chain/.env` alone, so with a mnemonic in the root file the address they show is not the wallet that signs.

**Impact.** Nothing leaked this way: no secret is in any commit (section 5, D.1), the three versions of the root `.env` in the history hold the network name only, and `docs/DEVELOPMENT.md:206` warns against putting a key there.

**Reproduction.** `git check-ignore -v off-chain/.env.bak || echo NOT IGNORED`; `loadEnv` run in a scratch copy with dummy values in both files took the key, `MNEMONIC_USER` and the network from the tracked one.

**Recommendation.** Ignore `off-chain/.env*` and `*.env` with exceptions for the two examples and the root file. Have `loadEnv` refuse a mnemonic or a key that comes from the tracked file.

### OS-27 — The recipes install with scripts enabled and the audit hidden, and the CLI can run on a stale blueprint

- **Severity:** Low · **Status:** CONFIRMED · **State:** Fixed in 5c5192b: both `_install` recipes run `npm ci` without `--no-audit`, the CLI recipes run `npx --no-install tsx`, and every one of them depends on `_bundle`. Install scripts still run on a clone: esbuild needs its `postinstall`.
- **Location:** `off-chain/Justfile:29-30`, `57-135`; `frontend/Justfile:11-12`; `off-chain/package-lock.json:1954`, `2189`, `2324`, `3921`

**Description.**

- `_install` runs `npm install --no-fund --no-audit --loglevel=error`, and only when `node_modules` is missing or older than `package.json`. With the committed lockfiles in step it installs the locked versions, as `npm ci` would; unlike `npm ci` it does not fail on a difference, and a change of the lockfile alone is never installed. `--no-audit` and the log level hide the advisories of OS-25 and npm's notice about install scripts.
- Install scripts run on a clone: the `postinstall` of `esbuild` (two versions, development only, off-chain), and a `node-gyp rebuild` of `chacha-native` 2.0.3, an optional dependency of the non-development tree of both packages that is on no import path of the project.
- Every CLI recipe is `npx tsx`. With the development dependencies left out, `npx` would fetch whatever `tsx` is current to run the program that reads the mnemonics.
- The recipes that sign (`account-create`, `deposit`, `subscribe`, `pull`, `revoke`, `pay`) depend on `_install` and not on `_bundle`: they run on the copy of the blueprint that was bundled last, not on `blueprint/plutus.json`. Run by itself, the CLI's `verify-deployment` on a stale copy said "All 24 values match" while the blueprint held other validators.

**Impact.** A clone runs third-party install scripts on the machine of whoever builds it, and a command of the CLI can sign with validators other than the ones last built.

**Reproduction.** With a stale `off-chain/src/blueprint.generated.ts`, `npx tsx src/cli.ts verify-deployment` printed "All 24 values match" while `blueprint/plutus.json` held another `pull_permissions`; after `npm run bundle-blueprint`, "3 of 24 values differ".

**Recommendation.** `npm ci` in the recipes, without `--no-audit`; `npx --no-install tsx`; make `_bundle` a dependency of every recipe that builds a transaction.

### OS-28 — The attack of row 14a is refused five times over, and first by another permission's `end`

- **Severity:** Info · **Status:** CONFIRMED · **State:** Acknowledged: row 14a and its unit test are unchanged. Every cell of the row is true; only its evidence is weaker than stated.
- **Location:** `off-chain/src/attacks.integration.test.ts:1246-1284`; `docs/security.md:38`, `97`, `135`; `on-chain/validators/pull_permissions.test.ak:1122-1132`

**Description.** security.md says that each attack differs from an accepted transaction in one detail, which is how a refusal points at one rule. Row 14a does not. After B is revoked, wallet A's list is `[C]`, and the attack sends B's old charge with `Pull { index: 0 }`, which now names C's permission. By the time the window of test 14 opens, C's plan has ended: its `end` is four periods after the start of the plans, and the tests before it have used at least that many. So `charge_period` answers `None` and the handler stops before it looks at who signed. It is the check, on the same data, that refuses C's own charge in test 15. Had C's plan still been running, the same transaction would break four rules at once: rule 2 (B is not C's puller), rule 6 (the datum it writes), rule 7 (20 taken where C's amount is 10) and rule 8 (paid to B's treasury).

The unit test that security.md names for the row, `pull_rejects_a_puller_whose_permission_was_revoked`, has the same shape: it replays B's charge of period 0 on the state `[plan_c(2)]`, where rules 2, 5, 6, 7 and 8 all fail.

**Impact.** On the evidence only. Every cell of row 14a is true, and what the row is about is shown elsewhere with one cause: a revoked puller whose index is now empty is refused in the happy-path test, and a charge of another's permission is attack 9. But these two tests add nothing to that: replayed against 20 copies of the validator with one rule removed each, the attack of 14a is refused by all 20, and is accepted only with five rules removed together.

**Reproduction.** The attack was rebuilt without a network from the helpers of the test, on the validator compiled with traces: it stops at `expect Some(period) = logic.charge_period(..)`. With the `end` clause removed it fails on rule 2, and then on rules 6, 7 and 8 as each is removed in turn.

**Recommendation.** For the battery: revoke the only permission of a wallet, so that the old index is empty and one check fails, as the happy-path test does. For the unit test: state `[plan_c(-1)]` to `[plan_c(0)]`, 100 to 95, 5 paid to C with the tag, signed by B alone. Or drop both and point row 14a at the two tests that already show it.

### OS-29 — `buildLaunchSettings` checks nothing of the account it starts, and the CLI keeps no record between its two transactions

- **Severity:** Info · **Status:** CONFIRMED (the builder); PLAUSIBLE (the CLI, read in the code) · **State:** Acknowledged: 5c5192b bounds `applyDelayMs` in `settingsParams`; `buildLaunchSettings` still does not check `maxPermissions`, and the CLI still writes `account.json` after the mint. No shipped path launches a Settings whose mint is refused.
- **Location:** `off-chain/src/tx/account.ts:109-154`; `off-chain/src/account.ts:136`, `196-197`; `off-chain/src/cli.ts:345-402`; `off-chain/src/node.ts:251-253`

**Description.** The checks of `minPeriodMs` and `maxPermissions` are in `instantiate`, which the mint runs. `buildCreateAccount`, which the CLI calls, builds both transactions before either is sent, and the app passes constants, so no shipped path launches a Settings whose mint will be refused. A caller of the documented two-step path can: `buildLaunchSettings` alone builds a launch for `maxPermissions` 0 or 2.5, and with 500 it locks 130 ADA in the Settings. `applyDelayMs` is taken as any integer. The CLI writes `account.json` only after the mint is confirmed, and overwrites an existing file without a word: an interruption between its two transactions leaves a Settings whose parameters are only in the terminal.

**Impact.** A Settings left alone holds 1.5 to 2.3 ADA, which the owner's key can release with the library's own closing parts.

**Reproduction.** `buildLaunchSettings` with `maxPermissions: 0` builds, with 1,482,640 lovelace in the Settings; the mint that follows is refused with `INVALID_ARGUMENT`. `buildCreateAccount` with the same value is refused before anything is built (`audit_builders.test.ts`, "are not built with parameters the validators cannot work with").

**Recommendation.** Validate every parameter in `buildLaunchSettings`, bound `maxPermissions` and `applyDelayMs`, write `account.json` before the mint is sent, and refuse to overwrite one.

### OS-30 — Whoever can spend the wallet can deregister and re-register `owner_deposit`'s stake credential

- **Severity:** Info · **Status:** CONFIRMED on the scripts; the ledger's accounting is by its rules, not run · **State:** Acknowledged: a property of the library's reference delegate, with no gain at today's stake deposit; the validators stay as deployed on preprod.
- **Location:** `on-chain/validators/owner_deposit.ak:43-52`; ContractsLibrary `smart_wallet/withdrawal.ak:343-347`, `smart_wallet/checks.ak:187-192`

**Description.** `owner_deposit.publish` is the library's `reference_publish`, which approves an `UnregisterCredential` when the script leaves the wallet or when the same transaction registers it again. In a transaction that spends the wallet and keeps the script listed, a merchant's charge for one, the pair `[Unregister, Register]` is approved with no signature of the owner. `pull_permissions` refuses that pair for itself (`audit_deregistration_followed_by_a_registration_is_refused`).

**Impact.** None at today's parameters: the refund of the old deposit and the new deposit cancel out, the credential ends registered, it cannot be delegated, and the sender pays about 0.11 ADA more in fees. If the protocol's stake deposit were lowered, whoever sent the pair would keep the difference, 2 ADA at most, once per account. A stranger cannot do it: without the wallet as an input the handler fails.

**Reproduction.** Not committed: it is accepted. A charge by a member plus `deregisterWithdrawalScript(ownerDeposit)` and `registerWithdrawalScript(ownerDeposit)` builds on the compiled scripts, with the merchant as its only required signer. With the deregistration alone it is refused, which is `audit_lone_deregistration_while_the_wallet_keeps_the_script_is_refused`.

**Recommendation.** Accept it as a property of the library's reference delegate, or write the `publish` of `owner_deposit` by hand, as `pull_permissions` does, and require the owner's signature on a deregistration.

### OS-31 — What a period means, for the person who signs a permission

- **Severity:** Info · **Status:** CONFIRMED · **State:** Acknowledged: how the validator counts periods; nothing beyond `amount` is taken in a period.
- **Location:** `on-chain/lib/onesign/logic.ak:43-72`, `121-124`

**Description.** Periods are fixed buckets counted from `start`, and each can be charged once at any moment inside it. So two charges can be seconds apart, at the end of one period and the start of the next; a `start` up to ten minutes before the upper bound of the transaction that adds the permission moves the first boundary by as much; and the last period before an `end` is charged in full even when `end` cuts it short. None of this lets a merchant take more than `amount` per bucket.

**Impact.** None on what is taken. A person who reads "every 5 minutes" as "at least 5 minutes apart" will see two charges close together.

**Reproduction.** `prop_pull_accepts_any_range_inside_the_current_period` accepts a charge at any offset of a period; `add_permission_accepts_a_start_10_minutes_before_the_upper_bound`; `pull_charges_a_plan_before_its_end`.

**Recommendation.** Say it where a plan is described ("once in each period", not "every N minutes"), and show `start` and `end` as dates before the person signs.

### OS-32 — What the owner can break for good, and what the script leaves to the off-chain code

- **Severity:** Info · **Status:** PLAUSIBLE (read in the code, not run) · **State:** Acknowledged: only the owner or a wrong deployment can bring these about; the validators stay as deployed on preprod.
- **Location:** ContractsLibrary `settings/spend.ak:106-132`; `on-chain/validators/pull_permissions.ak:47-55`; `on-chain/lib/onesign/logic.ak:118-134`; `off-chain/src/account.ts:196-197`

**Description.**

- Closing the Settings, which the owner's key can do, leaves the wallet unusable for ever: every `Spend` and the deregistration of `pull_permissions` read it. No builder of this repository does it.
- `owner_vkh` is a parameter of all four scripts. The key cannot be rotated, and a lost key is a lost account.
- The validator does not check that `min_period_ms` and `max_permissions` are positive, and puts no upper bound on `start`, `end` or `amount` and no length on the bytes of `puller`, `asset` or `payee`. The owner signs every permission, so the worst a wrong value does on chain is a permission that can never be charged. Off-chain it matters more: see OS-09 and OS-16.
- A charge keeps the wallet's lovelace as it is, so a datum that grows by a byte needs ADA that is already in the wallet: see OS-13.

**Impact.** Only the owner, or a wrong deployment, can bring any of these about.

**Reproduction.** By reading the cited lines; the last item is run in OS-13.

**Recommendation.** Keep the first two in the list of what the owner is trusted with (`docs/security.md`), and bound in `new_permission_valid` what the off-chain code cannot read back, if the validator is ever deployed again.

### OS-33 — `verify-deployment` proves less than the README and its own last line say

- **Severity:** Info · **Status:** CONFIRMED · **State:** Acknowledged: the README and the CLI still say more than the check does; the check uses no network by design.
- **Location:** `README.md:74`; `off-chain/src/cli.ts:810`; `off-chain/src/deployment.ts:256-338`

**Description.** The check derives the scripts again from the recorded parameters and compares 14 values with the record; changing any of them fails it (`audit_deployment.test.ts`). It reads no chain. Yet the README says it "checks that the scripts on chain are the ones this repository builds", and the command ends with "this source is what is deployed". Four parts of the record pass whatever they hold: the permissions are not compared with anything; the tUSDM policy is compared with one derived from the record's own key hash; a transaction is compared with its own explorer link; and a `transactions` that is not a list is skipped.

**Impact.** A reader takes a green check for a statement about preprod, and those four parts of the record can be edited without the check noticing.

**Reproduction.** The committed record: 0 of 24 values fail. With its permissions rewritten: 0 of 24. With the tUSDM policy and its key hash replaced together: 0 of 24. With one script hash changed: it fails.

**Recommendation.** Say "the record matches this source". Compare the wallet UTxO on chain with the record in a separate check that uses the network.

### OS-34 — What the tests and security.md say, and what they show

- **Severity:** Info · **Status:** CONFIRMED · **State:** Acknowledged: these bear on how far the tests and security.md can be relied on, not on the contract; the L1 row of security.md now names the battery's 13b and 13c.
- **Location:** `docs/security.md:25-26`, `49-51`, `130`, `140-141`; `off-chain/src/attacks.integration.test.ts:278`; `off-chain/src/state.test.ts:183-201`; `devnet/scripts/devnet-test.sh:25-35`

**Description.**

- **A green run does not show that the battery ran.** Without a devnet the three integration files are skipped and `npm test` ends with code 0; without Yaci DevKit `just test` says that it skips them and still ends with "All tests passed" (`Justfile:69`). The README and `docs/DEVELOPMENT.md` say so; security.md says "`just test` starts the devnet, runs the battery and tears the devnet down". `CARDANO_INIT_REQUIRE_DEVNET=1` turns the skip into a failure, and no document mentions it.
- **The run against a weakened contract left no trace.** Nothing in the repository repeats it. What it reports is consistent with the code: without the tag check the scripts accept 4a, 4b and 8. It covered one rule of about twenty. Replayed in this audit with 20 rules removed one at a time, every attack but 14a is accepted exactly when its own rule is missing (OS-28).
- **Row 8 names a unit test that tests something else.** `pull_rejects_two_wallet_inputs` puts two UTxOs of one wallet in a transaction; what stops a batch over two wallets is the tag (`pull_rejects_a_payment_tagged_with_another_wallet`), and the battery itself has a batch of two wallets accepted.
- **"The off-chain builders refuse the same attempts before building anything"** holds in `flow.test.ts` for three rows: a second charge in a period, a charge by a puller that is not a member, and a charge after a revocation. Attacks 2 to 10 and 13 are transactions assembled by hand, which no builder can express.
- **`state.test.ts:183-201` passes for another reason than it states.** The stand-in spender holds the data `0`, so the wallet "of another account" is refused because its permission list is not a list, not because of its hash: with the comparison of the hash removed, the suite still passes. `audit_state.test.ts` has the case with a real list.
- **Thirteen of thirty checks of the off-chain builders** could be removed without an existing test failing (duplicate members, unsafe integers on decode, the arity of a constructor, the cap of the list, the minimum ADA of a charge, among others). The scripts or MeshJS still refuse most of these when a transaction is built; the `audit_` files now cover all thirteen.

**Impact.** None on the contract. These bear on how far a green run, and security.md, can be relied on.

**Reproduction.** Each item was read, and the rule or the check it names was removed in a scratch copy to see which tests fail.

**Recommendation.** Have security.md say what a run without a devnet shows; keep a small harness that removes one rule at a time and expects the matching attack to pass.

### OS-35 — The owner's transactions carry no end of validity

- **Severity:** Info · **Status:** CONFIRMED · **State:** Acknowledged: these transactions are signed and submitted by the owner's own client, and any other spend of the same UTxO voids them.
- **Location:** `off-chain/src/tx/owner.ts:73-85`, `327-331`, `370-380`; `off-chain/src/tx/account.ts:140-151`, `348-361`; `off-chain/src/tx/members.ts:153-159`

**Description.** A revocation, a payment, a deposit, the two creation transactions and an apply are valid for as long as their inputs are unspent. One that was signed and not submitted, or that a provider held back, can land later: a payment the person gave up on, or a mint after the app reported a timeout (OS-04).

**Impact.** Such a transaction does what was signed and nothing else, and any other spend of the same wallet or Settings UTxO voids it. All six are signed and submitted by the owner's own client.

**Reproduction.** Built without a network, the six transactions carry no upper bound; an apply carries a lower bound only.

**Recommendation.** Give them the few minutes of validity that `AddPermission` and a proposal already have.

### OS-36 — In the CLI, revoking a merchant whose membership is still pending ends in an error

- **Severity:** Info · **Status:** CONFIRMED (the builders, without a network); the CLI itself was not run · **State:** Acknowledged: the CLI's `revoke` is unchanged; it is a development tool, and the app handles the case.
- **Location:** `off-chain/src/tx/members.ts:93-99`; `off-chain/src/cli.ts:464-471`, `563-577`; ContractsLibrary `settings/spend.ak:52-54`

**Description.** The Settings refuses a proposal equal to the list in force, so a pending change cannot be withdrawn. With `[owner]` in force and `[owner, B]` pending, the CLI's `revoke` removes the permission and then asks to propose `[owner]`, which is refused with `MEMBERS_UNCHANGED`. The app handles the case: it stops after the revocation, shows the stale change with an "Apply" button and then lists the member for removal.

A later subscription starts its proposal from the stale list, which carries B back into the members, without a permission.

**Impact.** A confusing error after the revocation has taken effect. The merchant stays a member, without a permission, until the pending change is applied and undone.

**Reproduction.** On the in-memory chain, with `[owner]` in force and `[owner, B]` pending: `buildRevoke` builds, and `buildProposeMembers` with `membersWithout(state, B)` throws `MEMBERS_UNCHANGED`.

**Recommendation.** In that state, have the CLI say that the pending change has to be applied and then undone, as the app does.

### OS-37 — Handling of the secrets file

- **Severity:** Info · **Status:** PLAUSIBLE (read in the code, not run) · **State:** Acknowledged: the file holds throwaway preprod mnemonics, written only where git ignores it.
- **Location:** `off-chain/src/wallets.ts:92-119`; `off-chain/src/node.ts:80`, `244`; `off-chain/src/cli.ts:605`; `off-chain/src/network.ts:12-13`

**Description.**

- The mnemonics file gets mode 0600 only when `just wallets` writes a mnemonic. A file made by copying the example and filled by hand keeps the mode it had, and an existing file is written before its mode is changed.
- The files of the environment, `account.json` and the secrets file are found relative to the current directory: run from the repository root, `../.env` is a file outside the repository.
- A Demeter key is the first label of a host name, so it travels in DNS queries and in the server name of TLS, whatever the app does with it.
- What limits all three: a mnemonic is written only where git ignores the file, every documented entry point is a `just` recipe that fixes the directory, and the same key is in the page by design (OS-05).
- No console call prints a mnemonic or the key, and the error of an unreachable provider names neither.

**Impact.** None found: these are habits around test mnemonics and a key of a test network.

**Reproduction.** By reading the cited lines.

**Recommendation.** Set the mode of the file whenever the CLI reads it, and find the three files from the location of the program, not from the current directory.

### OS-38 — Statements of the documentation that the code does not bear out

- **Severity:** Info · **Status:** CONFIRMED · **State:** Acknowledged: these sentences are unchanged; none changes what the contract enforces.
- **Location:** given with each item

**Description.**

- `docs/design.md:7-8` says it describes the tag `v1.0-hackathon`; the head is `v1.1-hackathon`, five commits later, all under `frontend/` and `docs/`. Section 8 still lists Recharts (`docs/design.md:351`), which the frontend no longer uses.
- `docs/design.md:833-835`: "What cannot be done is refused before anything is built, with an error (`OneSignError`)". An `end` that is not an integer throws a `RangeError`; a payee that is a stake address, a malformed asset or member, and a permission with a validity of zero are built (OS-10, OS-16); a payment to the wallet's own address is refused only when the scripts are run.
- `README.md:18`: "You revoke with one signature". The permission does die with one; the app then asks for two more, to take the merchant out of the members.
- `frontend/src/lib/flows.ts:8-10` and `docs/design.md:1249-1250` say that a subscription can be picked up "on any device"; an account is known only to the browser that created it (OS-04).
- `off-chain/src/tx/common.ts:47` says a payer's address may be bech32 or hex; `paymentKeyHash` reads bech32 only. Both shipped callers pass bech32.
- `README.md` counts 219 tests of the frontend; the suite at this commit has 227, one of them skipped when the blueprint is built.

**Impact.** A reader expects a behaviour the code does not have. None of these changes what the contract enforces.

**Reproduction.** By reading each sentence against the code it describes; the second item was run.

**Recommendation.** Correct each sentence, and name in `docs/design.md` the tag it describes.

### OS-39 — No content security policy, and the page is trusted with what the wallet is asked to sign

- **Severity:** Info · **Status:** CONFIRMED · **State:** Fixed in 6650dc0: the production build sets a content security policy in `index.html` (scripts and styles of the page's own origin and the hashes of its inline ones, connections to its own origin and the provider's only, no objects; `frame-ancestors` needs an HTTP header from whatever serves the build), checked by `frontend/src/lib/build_csp.test.ts`.
- **Location:** `frontend/index.html:1-36`

**Description.** The page declares no policy and the repository has no hosting configuration; the app is run from the development server. No injection path was found in the app's own code (section 5, C.3). What a script in the page could do is worth stating, because the wallet's prompt does not help: every operation of an account spends a script UTxO, so the prompt shows a fee and nothing of what the account loses or which permission is added. Such a script can also reach a wallet already approved for the origin without a prompt.

**Impact.** None today: nothing is deployed and no injection path was found. It matters once the app is served.

**Reproduction.** `grep -ci content-security-policy` on `frontend/index.html` and on the built `index.html`: 0.

**Recommendation.** When the app is hosted, serve it with a policy that allows its own scripts, WebAssembly and the provider's origin, and try it first: the bundle compiles embedded WebAssembly and two dependencies build functions from strings. Say in security.md that the build of the page is trusted.

### OS-40 — Frontend notes

- **Severity:** Info · **Status:** CONFIRMED · **State:** Acknowledged: 5c5192b checks the parameters of a stored account (`accounts.ts`) and a pasted `applyDelayMs` through `settingsParams`; the other notes stand, and none has an effect on funds.
- **Location:** given with each item

**Description.**

- `frontend/src/lib/provider.ts:46-47`: the Demeter key goes into the host name as given. A "key" such as `evil.example/x?` gives the host `evil.example`. It is configuration of the build, not input.
- `frontend/src/hooks/useTx.tsx:192-204`: the owner gate has no test; the network gate is tested in the browser test only.
- The threshold of the Settings is never shown; the builders always propose 1.
- `frontend/src/lib/onesign.ts:193-234`: an `applyDelayMs` of 0, negative or 9e15 and a `maxPermissions` of 1e9 are accepted as parameters of a pasted account.
- `frontend/src/config/network.ts:29`: a hash or an address goes into an explorer link unencoded; the origin is fixed, so only the path could change.
- A wallet on any test network passes the network check, as `docs/design.md:1212-1215` says.

**Impact.** None on funds.

**Reproduction.** Each item was read, and the first and the fourth were run: the host of a "key" with a slash in it, and `parseAccountRecord` with those values.

**Recommendation.** Check the form of the key before it goes into a host name, test the owner gate, and bound the parameters of a pasted account.

### OS-41 — Repository notes

- **Severity:** Info · **Status:** CONFIRMED · **State:** Acknowledged: notes on the repository, with no effect on funds.
- **Location:** given with each item

**Description.**

- **What a consumer trusts on the path that signs.** `@meshsdk/core` 2.0.1 was published five days before the audit, with a registry signature and no provenance; it pins `@meshsdk/provider` 1.9.2, so two generations of MeshJS are in the tree and in the bundle. `@contracts-library/meshjs` 0.2.0 is a pre-release with a verified provenance. The browser bundle holds 128 packages.
- **`just clean` reaches outside the repository** (`devnet/Justfile:51-55`): it kills any process under `~/.yaci-cli/`, another project's devnet included.
- **`just test` says "All tests passed" when the devnet tests were skipped** (`devnet/scripts/devnet-test.sh:25-35`, `Justfile:69`). `README.md:99` says so; `CARDANO_INIT_REQUIRE_DEVNET=1` turns the skip into a failure.
- **History.** All 81 commits and both tags carry one personal e-mail address; none is signed; there is no CI. 6.2 MB of superseded screenshots stay reachable.
- **Yaci DevKit** is installed globally and without a version (`README.md:99`).

**Impact.** None on funds.

**Reproduction.** `npm view` and `npm audit signatures` for the first item; the cited lines for the next two; `git log --all --format='%G?'` for the fourth.

**Recommendation.** Have `just clean` stop this project's devnet only, say where the tests are described that `CARDANO_INIT_REQUIRE_DEVNET=1` makes a skipped battery a failure, and give Yaci DevKit a version.

### OS-42 — The test wallet's key is kept in the page's `localStorage`, where a script running in the page could read it

- **Severity:** Low · **Status:** CONFIRMED · **State:** Accepted (test network only). Added after the audit, with the test wallet of the page (phase 6k, [design.md D10](design.md#d10-a-test-wallet-kept-in-the-page-on-preprod-only)).
- **Location:** `frontend/src/lib/testWallet.ts` (the 24 words under `onesign.testWallet.v1`), `frontend/src/lib/consent.ts`

**Description.** "Use a test wallet in this browser" makes a wallet for whoever has no extension: the page generates 24 words and keeps them in its own origin's `localStorage`, in clear. Whatever runs in the page can read them: a script injected through a flaw of the page or of a dependency, or an extension with access to the page. With them it can spend everything the test wallet holds and sign for its OneSign account. The app itself sends them nowhere: they are in no request and no log (`src/lib/testWallet.test.ts` spies on the provider, `fetch` and the console; `e2e/test-wallet.mjs` reads every request and console line of the pages), and the wallet signs only an operation the person confirmed with "Slide to confirm".

**Impact.** Test ADA and test dollars of preprod, worth nothing. The wallet does not exist on any other network: `TEST_WALLET_ENABLED` is false outside preprod and preview, and then neither the button nor `openTestWallet` works (`src/lib/testWallet_mainnet.test.ts`).

**Mitigations.** The published page runs its own scripts only: its Content Security Policy allows scripts of its origin, their WebAssembly and the hashes of its inline scripts, and `connect-src 'self'` (OS-39, D9); it loads no third-party script. The wallet exists on a test network only, and its dialog and every sheet it signs from say so: "Test wallet kept in this browser. Test network only: never use real money with it." Clearing the browser's data deletes it; "Show the 24 words" and "Delete this test wallet" are in the wallet dialog.

**Recommendation.** Keep it to test networks. A wallet of the page for real money would need its key encrypted under a passphrase (Web Crypto, a non-extractable key) or a passkey, and still trusts every script of the page.

## 5. Verified, and holds

Each line names the test or the code that holds it. Tests named `audit_…` were added by this review on the branch `auditoria`, which is now merged into `master`:

| File | Tests |
|---|---|
| `on-chain/validators/audit_pull_permissions.test.ak` | 42 |
| `on-chain/validators/audit_owner_deposit.test.ak` | 11 |
| `off-chain/src/audit_exit.test.ts` | 9 |
| `off-chain/src/audit_builders.test.ts` | 13 |
| `off-chain/src/audit_time.test.ts` | 11 |
| `off-chain/src/audit_state.test.ts` | 9 |
| `off-chain/src/audit_deployment.test.ts` | 5 |
| `off-chain/src/audit_env.test.ts` | 6 |
| `frontend/src/lib/audit_actions.test.ts` | 12 |
| `frontend/src/lib/audit_onesign.test.ts` | 9 |
| `frontend/src/lib/audit_accounts.test.ts` | 5 |
| `frontend/src/lib/audit_format.test.ts` | 5 |
| `frontend/src/config/audit_network.test.ts` | 3 |
| `frontend/src/dev/audit_isolation.test.ts` | 11 |

With them `aiken check` runs 232 tests (179 before), the off-chain suite 182 (129) and the frontend suite 271 (226). They run with `just test-on-chain`, `just test-off-chain` and `just test-frontend`, and need no network. Every other test named below is the project's own.

### A. On-chain

#### A.1 Double satisfaction

| Question | Holds because | Evidence |
|---|---|---|
| Two `Pull` on one wallet in one transaction | A reward account is withdrawn from once per transaction, with one redeemer: one index, one permission | The ledger; `pull_permissions.ak:83` |
| Two wallets in one transaction, one payment | Each instance wants an output tagged with the reference of its own wallet input | `pull_permissions.ak:288-305`; `audit_two_wallets_cannot_share_one_payment`, `audit_one_output_of_twice_the_amount_pays_one_wallet_only`; control `audit_two_wallets_each_with_its_own_tagged_payment_pass` |
| A `Pull` together with a spend by the owner | `Pull` refuses the owner's signature, and one withdrawal carries one redeemer | `pull_permissions.ak:101`; `pull_rejects_the_signature_of_the_owner` |
| A `Pull` together with a `Deposit` | The continuation of a charge is the input minus `amount`, exactly; a `Deposit` cannot change the permissions | `pull_permissions.ak:109-112`; `audit_pull_rejects_a_continuation_that_gains_tokens`; [A] `checks.ak:425` |
| One output paying two charges | The tag is the whole `OutputReference`; two outputs do not add up | `audit_pull_rejects_a_tag_with_another_output_index`, `audit_pull_rejects_a_payment_split_in_two_outputs` |

#### A.2 Value

| Question | Holds because | Evidence |
|---|---|---|
| More than `amount`, another token, ADA, the NFT | The whole value of the continuation is compared, every asset | `pull_permissions.ak:109-112`, `logic.ak:195-198`; `audit_prop_only_the_exact_continuation_value_is_accepted` (lovelace, the charged token and another token each moved by −3 to 3), `audit_pull_rejects_a_continuation_without_the_wallet_nft`, `prop_pull_accepts_the_amount_and_no_other_quantity` |
| The continuation gains something | The same comparison: a merchant cannot add a token to the wallet UTxO | `audit_pull_rejects_a_continuation_that_gains_lovelace`, `audit_pull_rejects_a_continuation_that_gains_a_new_token` |
| A wallet that holds less than `amount` | No partial charge: the expected value has no valid output | `audit_pull_rejects_a_charge_the_wallet_cannot_cover`; control `audit_control_a_charge_of_the_whole_balance_is_accepted` |
| Min-ADA | The lovelace of the continuation cannot change in a `Pull`, an `AddPermission` or a `Revoke`. A larger datum needs ADA that is already there: the ledger refuses otherwise, and the builders say how much is missing (OS-13) | `off-chain/src/tx/common.ts:145-161` |
| The payment | The whole address of `payee`, stake part included, an inline tag, and at least `amount` in one output | `pull_permissions.ak:299-301`; `audit_pull_rejects_the_payee_key_with_another_stake_key`, `audit_pull_rejects_the_payee_key_without_its_stake_key`, `audit_pull_rejects_a_tag_given_as_a_datum_hash` |

#### A.3 Time and periods

| Question | Holds because | Evidence |
|---|---|---|
| An open or infinite range | Both bounds must be finite | `logic.ak:49-71`; `pull_rejects_a_range_without_a_lower_bound`, `pull_rejects_a_range_without_an_upper_bound` |
| Every instant of an accepted range is in one period, at or after `start` and before `end` | A property over random plans and ranges, with both kinds of upper bound | `audit_prop_a_charged_range_lies_in_one_period_and_before_end`; its converse `audit_prop_a_range_inside_one_period_is_charged` |
| `lower == start`, `upper == end`, the boundary between two periods | The first instant of a period belongs to it; an exclusive bound may sit on the limit | `audit_control_the_first_instant_of_period_1_charges_period_1`, `audit_pull_rejects_a_second_charge_one_slot_before_the_next_period`, `audit_pull_rejects_a_range_one_ms_into_the_next_period`, `pull_accepts_an_exclusive_upper_bound_on_end`, `pull_rejects_an_inclusive_upper_bound_on_end` |
| Twice in a period | `period > last_period`, and the period written back is the one the range lies in | `pull_permissions.ak:104-106`; `audit_pull_rejects_recording_a_later_period`, `audit_pull_rejects_recording_an_earlier_period`, `prop_pull_rejects_any_period_not_after_the_last_charged` |
| A future period | The script accepts any range inside one period; the ledger takes the transaction only inside that range | Section 3.2 |
| `period_ms`, overflow | `period_ms >= min_period_ms`, and integers are unbounded. That `min_period_ms` is positive is checked off-chain only (OS-32) | `logic.ak:120`; `off-chain/src/account.ts:196-197` |
| `start` in the past | At most 10 minutes before the upper bound, which must be finite (OS-31) | `logic.ak:121-124`; `add_permission_rejects_a_start_more_than_10_minutes_before_the_upper_bound`, `add_permission_rejects_an_old_start_behind_the_lower_bound` |
| `last_period` | −1 when a permission is added | `logic.ak:129`; `audit_add_permission_rejects_a_permission_that_carries_a_period` |

#### A.4 Indices and redeemers

| Question | Holds because | Evidence |
|---|---|---|
| An index out of range, or negative | No permission at that index: the handler fails | `pull_rejects_an_index_beyond_the_list`, `pull_rejects_a_negative_index`, `revoke_rejects_an_index_beyond_the_list`, `audit_revoke_rejects_a_negative_index` |
| The index of another permission | The signature that counts is that permission's puller; a `Revoke` must drop the one it names | `audit_pull_rejects_the_index_of_another_puller`, `audit_revoke_rejects_dropping_the_permission_the_index_does_not_name` |
| The list reordered between the read and the transaction | Every change of the list spends the wallet UTxO. A transaction built on an older list spends a UTxO that is gone, and the ledger refuses it | `audit_builders.test.ts`, "at its place after a revocation moved it, and on the old UTxO otherwise" |
| A revoked permission used again | It is no longer in the list; added again, it is a new permission that the owner signed, never charged | `pull_rejects_an_index_beyond_the_list`, `logic.ak:129`; the test security.md names for it is weak (OS-28) |

#### A.5 Settings and governance

| Question | Holds because | Evidence |
|---|---|---|
| Each check of a new permission | One rejection test per check, each departing from an accepted transaction in one field | `add_permission_rejects_*` (20 tests), `prop_new_permission_*` (5) |
| A pending proposal overwritten | The library overwrites it without warning; the builders start the next list from the pending one (OS-11, OS-36) | [A] `settings/spend.ak:25-29`; `off-chain/src/tx/members.ts:35-48` |
| `apply_delay` | Trusted as given by the library. Only the owner proposes and applies, so it protects nobody from anybody (OS-06) | [A] `settings/spend.ak:52` |
| A merchant or a stranger changing the Settings | Both authorities are the owner's key, in the deployed parameters | A.10 |
| `pull_permissions` taken out while a merchant is a member | Its deregistration is refused while `members != [owner]` or a change is pending, on the compiled scripts, for an `UpdatePermissions` and for a `Close`; without the certificate the wallet refuses | `off-chain/src/audit_exit.test.ts` (6 refusals, 2 controls); `deregister_rejects_*` (6) |

#### A.6 Credentials and staking

| Question | Holds because | Evidence |
|---|---|---|
| Who registers | At mint, the wallet core has each delegate registered with its `publish` run. Before the wallet exists anyone can, with the older certificate (OS-14) | [A] `mint.ak:77-80` |
| Who deregisters `pull_permissions` | Only a transaction that spends the wallet and takes the script out, with the owner as sole member and nothing pending | `pull_permissions.ak:184-201`; `audit_deregistration_rejects_the_wallet_as_a_reference_input`, `audit_deregistration_followed_by_a_registration_is_refused`, `audit_deregistration_rejects_a_member_besides_the_owner` |
| Who deregisters `owner_deposit` | A transaction that spends the wallet; alone it is refused while the script stays (OS-30) | `audit_deregistration_outside_a_wallet_transaction_is_refused`, `audit_lone_deregistration_while_the_wallet_keeps_the_script_is_refused` |
| Other certificates | Refused by both scripts | `audit_publish_rejects_a_registration_that_also_delegates` (both files), `publish_rejects_a_delegation` |
| The payee's payment key under another stake key | It is another address | A.2 |

#### A.7 Authentication

| Question | Holds because | Evidence |
|---|---|---|
| Forging a wallet or its state | The NFT is minted once and never leaves the wallet; an output without it is not read | [A] `mint.ak:47-55`, `checks.ak:300-327`; `audit_pull_ignores_a_lookalike_output_without_the_nft`, `register_ignores_depositors_of_an_output_without_the_wallet_nft` |
| Another Settings as the reference input | The Settings is found by the NFT of the policy in the parameters | `audit_deregistration_rejects_a_forged_settings` |
| Other parameters | Another hash, which the wallet does not list; an instance finds nothing of its own in another wallet's transaction | `audit_the_instance_of_another_wallet_rejects_this_charge` |
| The initial state | The empty list, and nothing that resembles it | `audit_registration_rejects_an_empty_map_as_the_state`, `audit_registration_rejects_the_stateless_marker_as_the_state` |

#### A.8 DoS and budget

| Question | Holds because | Evidence |
|---|---|---|
| Who can deposit | The owner; a member's signature does not count | `audit_deposit_by_a_member_who_is_not_the_owner_is_refused`, `audit_deposit_of_a_junk_token_by_a_merchant_is_refused` (controls: the wallet core alone accepts it; the owner may) |
| Growing the wallet UTxO from outside | A charge cannot add a token or a permission, and the list is capped. A UTxO sent to the address is not the wallet UTxO, and the state is read by the NFT (OS-21 for what is read by address) | A.2; `pull_permissions.ak:134`; `off-chain/src/state.ts:188-199` |
| A datum the app cannot read | A merchant chooses the bytes of the continuation datum, not its data. The decoder reads indefinite lists and maps, chunked byte strings, 8-byte and bignum integers and the general constructor tag as the same state | A probe of `decodeWalletDatum` with nine encodings of one datum (not committed) |
| How often a merchant can take the wallet UTxO | Once per period: its only transaction is a valid charge | A.3 |
| `Close` with permissions in the list | Allowed to the owner once it is the sole member: it revokes everything. Refused while a merchant is a member | `off-chain/src/audit_exit.test.ts` |
| Leaving fits in a transaction | Removal 11,723 bytes, close 13,491 bytes, with the three scripts in the transaction (OS-07) | The controls of `off-chain/src/audit_exit.test.ts` |

#### A.9 The library

Section 3.1 lists the assumptions. Its line 14 was checked: the two validator sources of tag v0.2.0, compiled here with Aiken v1.1.24 against `contracts-library-aiken` v0.2.0 and `stdlib` v4.0.0, give `7e9de60c…00d9` (Smart Wallet, 5,780 bytes) and `53144f7b…e12b` (Settings, 2,495 bytes): the hashes of the compiled code in `@contracts-library/meshjs` 0.2.0 (`src/smart_wallet/blueprint.ts`, `src/settings/blueprint.ts`). The package itself carries a verified attestation of its build from that tag.

#### A.10 The deployment is this code

Done twice, with no network: with the project's `just verify-deployment` (24 values match), and apart from the project's code, with `aiken blueprint apply` on the blueprint built in the audit worktree and on the library's compiled code.

| Script | Parameters applied | Hash obtained | Recorded |
|---|---|---|---|
| `pull_permissions` (blueprint `401cc39b…dd65`) | wallet `Script(ec55b414…)`, `OneSign`, owner `f4495c36…`, Settings policy `84277495…`, `settings`, 60,000, 3 | `3499b4a7…3950` | the same |
| `owner_deposit` (blueprint `16bdf16e…687f`) | wallet, `OneSign`, owner | `38ed60d5…285d` | the same |
| Settings (library `53144f7b…`) | seed `193583c5…#1`, propose and apply authority = the owner's key, 60,000, `settings` | `84277495…5b70` | the same |
| Smart Wallet (library `7e9de60c…`) | seed `21505ee5…#1`, that Settings policy, `settings`, `OneSign`, admin = the owner's key | `ec55b414…41be` | the same |

The four recorded addresses decode to those hashes on a test network; the wallet and Settings addresses carry no stake credential. What this does not show is the chain itself (OS-33).

### B. Off-chain

| Question | Holds because | Evidence |
|---|---|---|
| B.1 A charge is the transaction the contract expects | Its inputs are the wallet UTxO and the merchant's; the Settings is a reference input only; the collateral and its return are the merchant's; the only required signer is the puller; no mint, no certificate, one withdrawal of 0; both bounds on slot starts inside the period; the continuation is the input minus `amount` with its lovelace unchanged; the payment is at the payee, with the tag | `audit_builders.test.ts`, "holds what rules 1 to 8 ask for, and nothing the merchant did not put in", "leaves a token the permission does not name where it is" |
| `AddPermission`, `Revoke`, `OwnerSpend`, a deposit | Field by field what was asked; the list held to its cap; the value conserved unit by unit; the change to the owner | `audit_builders.test.ts`, "what the owner signs" (6 tests); `flow.test.ts` |
| Members | The owner cannot be dropped, the threshold stays 1, the list in force is kept byte for byte, a pending list is built upon; both authorities and the delay are parameters of the Settings script | `audit_builders.test.ts`, "the members the owner proposes"; `off-chain/src/account.ts:130-147` |
| Account creation | Two seeds, both delegates registered with the protocol's deposit, an empty list, members `[owner]`; bad parameters refused by `buildCreateAccount` (OS-29) | `audit_builders.test.ts`, "the two transactions that create an account" (2 tests) |
| The validity range of a charge | A model of `logic.ak:43-83` over 4,000 cases per network agrees with `pullWindow`; the compiled scripts accept the slot that begins on `start` and refuse the one before, accept a range that ends on the end of the period or on `end` and refuse one a slot longer | `audit_time.test.ts` (11 tests) |
| B.2 A provider that lies about a UTxO or a datum | Section 3.3. The decoder refuses another account's wallet, a state that is not a list, a wrong arity or constructor, a wrong field type and a payee that is not an address, and never rounds a time | `audit_state.test.ts` (9 tests) |
| B.3 Mixing networks | A builder refuses a payer or an output of another network id; a charge written on one network's clock is expired or not yet valid on another; three networks, by their exact names. Not held for the CLI and mainnet (OS-15) | `audit_builders.test.ts`, "does not build for another network than the account's"; `audit_time.test.ts`, "is written on the clock of its own network"; `audit_env.test.ts` |
| B.4 Keys | No builder takes a key; the mnemonics file is written with mode 0600 and only where git ignores it; no console call prints a mnemonic or the key; `account.json` and the deployment record hold public data (OS-37, OS-26) | `off-chain/src/tx/common.ts:46-51`; `wallets.test.ts`; `audit_env.test.ts` |
| The deployment check is not empty | The parameters are applied and each of 14 derived values is compared; each one changed fails it | `audit_deployment.test.ts` (5 tests) |

### C. Frontend

| Question | Holds because | Evidence |
|---|---|---|
| C.1 Anything but the provider key in the bundle (OS-05) | No source map, no `.env` content, no mnemonic, no Node-only module and no development page: a build was searched for each | Inspection of `frontend/dist/`; `audit_isolation.test.ts` |
| The browser test keeps mnemonics out of the page | They stay in the Node process; the page gets `{ id, name }` and witnesses | `frontend/e2e/preprod.mjs:94-97`, `135-193`, `530-542` (read, not run) |
| C.2 What is signed is what was built | The body that is signed is the one that was built, and every required key must have signed it before it is submitted | `frontend/src/lib/tx.ts:283-298` |
| An account that is not the person's | Deposit, pay, subscribe, revoke and apply are gated on the owner's key, and without the gate each still stops for lack of the owner's signature | `frontend/src/hooks/useTx.tsx:199`; `audit_actions.test.ts` (5 tests ending in `MISSING_SIGNATURES`) |
| Hashes and addresses inside a pasted record | Not used: the scripts are derived again from the six parameters, and an owner cannot be swapped under a known address. The token of the record is the exception (OS-03) | `audit_onesign.test.ts`, "keeps the six parameters and a token, and nothing else of what was pasted", "refuses the familiar address under another owner, other seeds or another delay" |
| An account made for someone else's key | It cannot be put on chain without that key: the Settings policy and the wallet script both want the owner's signature | `audit_actions.test.ts`, "cannot be launched or minted by someone else" |
| Subscribe writes the plan's terms | The puller, payee, amount and period of the plan, no end, threshold 1 | `audit_actions.test.ts`, "writes the plan's own terms, and no others" |
| C.3 Injection | No URL parameter is read; no markup is written from text; no `eval`, `window.open` or `postMessage`; explorer links keep their host for hostile hashes and addresses; an unknown asset is shown by its policy, in base units | `frontend/src/lib/router.ts:23-29`; `audit_isolation.test.ts`; `audit_network.test.ts` |
| C.4 What is stored | Five keys in `localStorage`: theme, language, the id of the last wallet, the saved accounts and an account being created. Nothing secret. Theme and language are validated on read (OS-19, OS-04) | `audit_isolation.test.ts`, "keeps things in localStorage alone"; `audit_accounts.test.ts` |
| C.5 Third parties at run time | None but the provider: the font is bundled and the explorer is a link (OS-39) | Inspection of the build |
| Mainnet | The wallet gate, the builder and the prefix of a Blockfrost key each refuse it | `frontend/src/hooks/useWallet.tsx:158`; `audit_actions.test.ts`, "refuses a payer whose addresses are on mainnet" |
| Amounts typed in a form | No sign, exponent, other base or non-ASCII digit; exact beyond 2^53; never more than typed (OS-20) | `audit_format.test.ts` (5 tests) |

### D. Repository and supply chain

#### D.1 Secrets in the history

Every ref was covered: the branches `master`, `frontend`, `hosted-frontend` and `auditoria`, the remote-tracking refs and the tags `v1.0-hackathon` and `v1.1-hackathon`: 81 commits, 461 blobs, 218 paths. **No secret is in any of them.**

| Question | Result |
|---|---|
| Mnemonics | None: no run of 9 or more BIP-39 words in any blob or message. The one fixed phrase is the public all-zero test vector, built with `.repeat` in `off-chain/src/wallets.test.ts` and used in temporary folders |
| Provider keys | None. The key-shaped strings are made-up values in three frontend tests that check that a key is hidden (`refusal.test.ts`, `errors.test.ts`, `config.test.ts`) |
| Private keys, tokens, credentials in a URL | None |
| Secret files ever committed | None: `off-chain/.env`, `frontend/.env` and `off-chain/account.json` were never in a tree, and were ignored from the commit that introduced each |
| The tracked root `.env` | Three versions; only `CARDANO_NETWORK` is set in any of them |
| `deployments/preprod.json` | Public chain data only |
| Screenshots | The 31 images of the history were looked at: pages of the app, shortened test addresses and hashes, no key and no phrase; no embedded metadata |
| The devnet | No fixed mnemonic: its wallets are made at run time and funded through Yaci's own interface |

#### D.2 npm audit

Thirteen entries in each package; `--omit=dev` leaves seven in each, all of one chain. The detail and what each can reach are in OS-25.

| Package | Reaches the browser | Reaches the Node process that signs | Development only |
|---|---|---|---|
| `off-chain` | not applicable | 2 high (`undici`, `@fastify/busboy`), loaded and not called; 5 moderate flagged for depending on them | 2 critical (`vitest`, `tinypool`), 1 high (`vite`), 3 moderate |
| `frontend` | 6 low: `elliptic` and the polyfill packages above it, bundled and not called | the same chain, in the Node process of the browser test only | none |

#### D.3 Lockfiles and pinning

| Question | Result |
|---|---|
| npm lockfiles | Version 3, in step with `package.json`; every package from `registry.npmjs.org` with a sha512 integrity; the registry signatures of all 228 and 364 packages verify |
| `@meshsdk/core` and `@contracts-library/meshjs` | Exact versions, the same integrity in both packages |
| The library's compiled validators | Plain hex constants in the package; the hash of each of its 16 scripts was computed again and is the one it declares |
| Code that runs by itself | No download piped into a shell, no container image, no workflow, no git hook, no tracked `.npmrc`; `index.html` loads nothing from a third party. Install scripts: OS-27 |
| Aiken | `plutus = "v3"`. Tags and the compiler version: OS-24 |
| Third-party code | Attributed in the README, in `docs/design.md` section 8 and in `frontend/README.md`; no third-party source is copied into the tree |

## 6. Comparison with `docs/security.md`

The battery (`off-chain/src/attacks.integration.test.ts`) needs a devnet and was not run in this audit, so the column "Refused by" of security.md was not seen again as the answer of a node. It was read line by line, and every attack was replayed without a network: built with the helpers of the test itself and run through the compiled scripts with the builder's local evaluator, on the committed validators, on the same source compiled with traces, and on 20 copies of the validator with one rule removed each.

"Sound" below means four things. The attack departs from an accepted transaction in the one detail its row names. The test compares the exact set of refusing scripts, by hash, or the rule of the ledger, with the expected one, so that another script or another rule would fail it. It checks that the wallet UTxO is the same afterwards. And removing the rule the row names, and no other, makes the scripts accept the attack.

| Row | Verdict | Note |
|---|---|---|
| 1 | Sound | Only rule 5 stops it |
| 2, 5 | Sound | Only rule 7 |
| 3 | Sound | The address half of rule 8 |
| 4a, 4b | Sound | The tag half of rule 8 |
| 6a | Sound | The ledger refuses; that the scripts accept it is asserted with the evaluator |
| 6b | Sound | Rule 4, the same period |
| 6c, 7a, 7b | Sound | Rule 6 |
| 8 | Sound, and the strongest row | The failing hash is asserted to be the `pull_permissions` of A2 alone, and the same batch with both payments is accepted by the node |
| 9 | Sound | Rule 2 |
| 10a, 10b, 10c | Sound | The owner's signature |
| 11a | Sound | Both scripts, told apart by hash |
| 11b | Sound as a test | The wallet alone refuses, which shows that `pull_permissions` passed. What the row concludes from it is narrower than it says (OS-06) |
| 12a, 12b | Sound | `owner_deposit` |
| 13 | Sound | The "outside the wallet" half of D4. The other half was never attacked with the compiled wallet (OS-08) |
| **14a** | **Weak: refused for another reason first** | The first check that fails is another permission's `end`, and four more rules would fail after it (OS-28) |
| 14b | Sound | `BadInputsUTxO` from the ledger |
| 15 | Sound | Only the `end` clause; accepted before it |
| 16 | Sound | Accepted, with exact balances |

**The unit tests.** Every unit test that security.md names exists. The two test files of the validators hold 75 tests that expect a refusal; each was checked against the trace of the check that failed in `aiken check`, and each fails first on the check its name states. With one rule of the validator removed at a time, each test named in security.md fails for the rule of its row, but one: the test named for row 14 (OS-28). The one named for row 8 tests another thing than the row (OS-34).

**The known limitations.** L1 holds on the compiled scripts (OS-08), and its text speaks of a removal the dApp does not have (OS-07). L2 is as described, and reaches a little further (OS-14).

**Statements of security.md that need a correction.** Row 11b and the sentence of D2 it rests on (OS-06); the tests behind row 14a (OS-28); the unit test named for row 8, the sentence on the off-chain builders, and what `just test` does without a devnet (OS-34).
