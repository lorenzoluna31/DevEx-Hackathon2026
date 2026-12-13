# Development guide

How the repository is laid out, and how to build, test and run each component. For what OneSign is, see the [README](../README.md); the layout and the `just` recipes come from the `cardano-init` scaffold.

## Architecture

```
devx-hackathon2026/
├── Justfile                    # Task orchestration
├── AGENTS.md                   # Guidance for AI coding agents (CLAUDE.md imports it)
├── on-chain/                   # Aiken
├── off-chain/                  # MeshJS (TypeScript)
├── devnet/                     # Yaci DevKit (TypeScript)
├── frontend/                   # Vite + React (TypeScript): the web app
├── blueprint/                  # CIP-57 Plutus blueprint (plutus.json lands here after a build)
├── deployments/                # What is deployed on a public network (preprod.json)
├── docs/                       # design.md (the specification), security.md, this guide, screenshots
├── spec/                       # Where the scaffold keeps specifications: it points at docs/design.md
└── README.md
```

## Quick Start

```bash
just build               # Build all components (on-chain first, so the blueprint exists)
just test                # Build the blueprint, then run every component's tests in order
just clean               # Remove build artifacts
just verify-deployment   # Check deployments/preprod.json against the validators as built
just frontend            # Start the web app's development server (http://localhost:5173)
```

You need [Node](https://nodejs.org) 22 or later, [`just`](https://just.systems), [Aiken](https://aiken-lang.org) v1.1.24 (the version `on-chain/aiken.toml` names) and a provider key for preprod: a [Demeter](https://demeter.run) API key or a [Blockfrost](https://blockfrost.io) project id. Running the web app, the test wallet of the page, the tests and the demo account on preprod are described [below](#run-the-web-app).

## Development

`build`, `test`, and `clean` run from the top level. Some components also expose a long-running `dev` — a watch mode, a local devnet, or a REPL. Not every component has one (it's optional), so check with `just -f <dir>/Justfile --list` and run it directly, e.g. `just -f <dir>/Justfile dev`.

When a component provisions a local devnet, its `dev` writes the connection details into `.env` and the off-chain component connects to it automatically; with no local devnet it falls back to Demeter's Blockfrost-compatible API (needs `DEMETER_API_KEY`). You never wire this by hand — it follows the presence of `INDEXER_URL` in `.env`.

## On-chain: Aiken

The `on-chain/` directory contains the smart contract logic written in Aiken.

```bash
just build-on-chain
just test-on-chain
```

- `validators/pull_permissions.ak` and `validators/owner_deposit.ak` are the OneSign validators, and the only ones in the blueprint.
- `lib/onesign/` holds the permission types and the rules that need no transaction.
- Tests live next to the code, in `*.test.ak` files. To run one module, from `on-chain/`: `aiken check -m "onesign/logic"`.
- `lib/onesign/encoding.test.ak` pins the CBOR of the data both sides exchange. The off-chain encoders are tested against the same bytes (`off-chain/src/codec.test.ts`): change a layout, and update both.

The specification is [design.md](design.md).

## Off-chain: MeshJS

The `off-chain/` directory contains the transaction building and submission logic written in TypeScript.

```bash
just build-off-chain
just test-off-chain
```

Every operation is a function that builds an **unsigned** transaction from data: the payer's address and UTxOs, the parameters, and the account's state as read from the chain. Signing and submitting are a separate step, so the same builders serve a Node process with a mnemonic and a browser with a CIP-30 wallet. [design.md, section 12](design.md#12-off-chain-implementation) lists the functions.

| File (under `off-chain/src/`) | Contents |
|---|---|
| `account.ts` | `instantiate`: an account's scripts, hashes and addresses from its parameters |
| `codec.ts` | Encoders and decoders of the permissions, the redeemers and the datums |
| `time.ts` | Periods, and the validity range of a charge (`pullWindow`) |
| `state.ts` | Reading an account: balance, members, permissions, next period to charge |
| `tx/` | The builders: `account.ts` (create), `owner.ts` (deposit, add, revoke, pay), `members.ts` (propose, apply), `pull.ts` (charge), `tusdm.ts` (the test token) |
| `sign.ts` | Signing and submitting an unsigned transaction |
| `network.ts`, `wait.ts` | The address of the provider, and the waits for a transaction to be in a block and for the chain to reach a time (five minutes at most for a transaction). Without Node: the CLI and the frontend use the same ones |
| `node.ts`, `cli.ts` | Node only: environment, provider, mnemonic wallets, and the development CLI |
| `wallets.ts` | Node only: the test wallets of the CLI, their mnemonics in `off-chain/.env` and their balances |
| `deployment.ts` | The record of an account deployed on a public network, and the check that the blueprint and its parameters give the same hashes |
| `testing/` | Test support: fixtures, an in-memory chain, devnet helpers |

`just test-off-chain` first type-checks everything under `src/`, the tests included (`tsconfig.test.json`; on its own: `npm run typecheck`), and a type error fails it before any test runs. The build leaves the tests out, and vitest does not check types.

The unit tests need no network. `flow.test.ts` builds a whole account flow in memory and still runs every script, so most mistakes show up in a second or two:

```bash
cd off-chain && npx vitest run src/flow.test.ts
```

The tests named `*.integration.test.ts` need a devnet and skip without one. `just test` gives them a throwaway one. There are three: the happy path, the known limitations, and the battery of attacks that [security.md](security.md) describes. To run one against a devnet that is already up (see below), after a `just build` and from `off-chain/`:

```bash
npx vitest run src/attacks.integration.test.ts
```

### Try it on a local devnet

In one terminal, start a devnet that stays up (it writes its address into `.env`):

```bash
just -f devnet/Justfile dev
```

In another, from `off-chain/`:

```bash
just wallets                      # four throwaway mnemonics, written to off-chain/.env
just account-create 0 20000       # no apply delay, 20-second minimum period
just mint-tusdm 500               # the team mints test tokens for the user
just deposit 100                  # 100 tUSDM, plus the ADA a full list needs
just subscribe b 20 20000         # 20 tUSDM every 20 seconds to merchant B
just pull b 20 20000              # merchant B charges what it sold; the user signs nothing
just pull b 20 20000              # refused: the period was already charged
just revoke b                     # from here on, merchant B's charges fail
just status
```

Wallets without funds are topped up from the devnet's faucet. `just --list` describes every recipe.

On preprod, `just attack <double|over|elsewhere>` sends one of three attacks against the demo account from merchant B's wallet (`--merchant c` for C's): a second charge in a period, a charge of more than the amount, a charge to another address. The node refuses each, and the command prints who refused it and the account's balance before and after; no fee is taken.

### Test wallets and preprod

`just wallets` makes the four wallets the CLI signs with (the user, merchant B, merchant C and the team key of the tUSDM policy). A role without a mnemonic in `off-chain/.env` gets a new one; the ones that are there are kept. The file is ignored by git, and the recipe checks that with `git check-ignore` before it writes: it prints the address of each wallet and never a mnemonic. The addresses are the same on preprod and on a devnet.

On preprod there is no faucet to call: fund an address from the [Cardano testnet faucet](https://docs.cardano.org/cardano-testnets/tools/faucet), put a [Demeter](https://demeter.run) key for preprod in `off-chain/.env` as `DEMETER_API_KEY`, and check what arrived:

```bash
just balances                     # ADA and tUSDM of the four wallets, on preprod
```

The faucet funds one address a day, so the wallet it funded funds the others:

```bash
just send-ada user merchantB 1000 # a plain payment, signed by the user's wallet
just send-ada team addr_test1… 60 # team only: to a wallet's address on preprod
```

### Deploy an account on preprod

With no devnet running (`INDEXER_URL` empty in `.env`), the same recipes go to preprod through Demeter. The account of [the README](../README.md#on-preprod) was made with these, from `off-chain/`:

```bash
just mint-tusdm 1000 user
just mint-tusdm 100 merchantB
just mint-tusdm 100 merchantC
just account-create 60000 60000 3                      # 60 s apply delay, 60 s minimum period, 3 permissions
just deposit 100                                       # 100 tUSDM, plus the ADA a full list needs
just subscribe b 20 300000 2026-12-11T03:10:00Z        # 20 tUSDM every 5 minutes, period 0 from 03:10 UTC
just pull b 20 300000                                  # merchant B charges period 0 (the terms it sold)
just status
```

A transaction usually takes under a minute to reach a block there, now and then two or more, and `subscribe` about four minutes: the proposal that makes the merchant a member is valid for two minutes, and the apply has to wait for that and for the delay. That is why period 0 is given a start: a five-minute period that began with the permission would be over, or nearly, before the merchant could charge it.

`record-deployment` then writes `deployments/preprod.json`: the account's parameters, every script hash and address that follows from them, its permissions, and the transactions named, each as `<step>=<hash>`. It reads the chain first, so the account and each transaction must be there.

```bash
just record-deployment launch-settings=<hash> mint-wallet=<hash> deposit=<hash>
```

The `parameters` of the record are what `off-chain/account.json` holds, which git ignores. To use the CLI with the deployed account from another checkout, copy that object into `off-chain/account.json` and put the mnemonics of the same four wallets in `off-chain/.env`.

`just verify-deployment`, from the project root, checks that record without a network: it builds the validators, applies the recorded parameters, and compares every script hash, policy and address with the recorded ones. After a change to a validator it fails until the account is deployed again, since the scripts on chain are then no longer the ones the source gives.

## Frontend: Vite + React

The `frontend/` directory is the web app: the wallet view of a user, the collector view of a merchant and the security page. It reads preprod and sends transactions to it, signed by a CIP-30 wallet.

```bash
just build-frontend      # type-check, then a production build in frontend/dist
just test-frontend       # unit tests (Vitest)
just frontend            # the development server, at http://localhost:5173
```

`just frontend` is the one command from a fresh clone: it installs the dependencies when they are missing, says how to make `frontend/.env` from `frontend/.env.example` when it is not there, builds the validators when `blueprint/plutus.json` is missing, and starts the server. The provider key of `frontend/.env` ends up inside the bundle, so it must be a key of a test network.

- **It imports the off-chain library as source.** The `@off-chain` alias (`frontend/vite.config.ts`, `frontend/tsconfig.json`) points at `off-chain/src`, so a builder changed there is the builder the app uses, with no package to build in between. Only the modules without Node are imported. The blueprint reaches those sources through a Vite plugin that serves `blueprint/plutus.json` as the module they expect.
- **Its unit tests need no network**, and `just test` runs them. One of them, `src/lib/actions.test.ts`, runs the browser's operations (create an account, deposit, subscribe, charge, a charge whose terms are not the plan's, revoke, pay) against the off-chain library's chain in memory, with the compiled scripts evaluated on every transaction.
- **Its browser test needs preprod**, and is not part of `just test`:

```bash
just -f frontend/Justfile e2e-preprod
```

It opens the app in a headless Chrome and goes through the whole flow with real transactions: a wallet on mainnet is told to switch; merchant C makes a plan in "Mi negocio" and gets its link; the user opens that link with no account and ends subscribed (create the account, keep its copy, put money in, subscribe), with the clicks counted; C declines a confirmation and then charges; the user cancels in three clicks; C's charge after that is refused; the faucet puts 100 tTEST in the user's wallet; and the user sends money, refused to a OneSign account and then paid to a third party. What signs is a CIP-30 provider that exists in the test only (`frontend/e2e/preprod.mjs`): each call of the page is answered in the test's own process by a MeshJS wallet made from `MNEMONIC_USER` or `MNEMONIC_MERCHANT_C` of `off-chain/.env`, so the mnemonics never reach the page. It needs those two wallets funded on preprod (`just balances`, in `off-chain/`), the provider key of `frontend/.env` (or of `frontend/.env.local`, read over it as Vite does), and Google Chrome (`CHROME_PATH` names another Chromium). It takes about twenty-five minutes, and what it did is kept in `frontend/e2e/.state/`, which git ignores, so a run that stopped goes on with the same account and plan. `--only <step,step>` runs some of its steps, `--fresh` starts over, `--shots <folder>` saves screenshots as it goes, and `--preview` serves the production bundle instead of the development server. The three attacks the node refuses are not in it: they are `just -f off-chain/Justfile attack <double|over|elsewhere>`.

The screenshots of `docs/screenshots` come from `node e2e/screenshots.mjs`, run in `frontend/` with the development server running: it opens each page in dark and light, at 375 px and on a desktop, with a wallet that can read and never signs.

[frontend/README.md](../frontend/README.md) describes the app itself, and [design.md, section 13](design.md#13-web-frontend) how it sends a transaction.

## contracts-library (beta)

A user's account is a **Smart Wallet** from IOG's [contracts-library](https://github.com/input-output-hk/contracts-library), with a **Settings** instance of the same library as its M-of-N floor. Both validators ship precompiled in `@contracts-library/meshjs`, so they are not in `blueprint/plutus.json`; `pull_permissions` and `owner_deposit` plug into the wallet as its delegated spender and depositor. The off-chain builders use the library's own transaction parts wherever it has one (launch, mint, deposit, propose, apply, owner spend).

The library is pre-release and not audited: its behavior and script hashes may change between v0.x versions. Keep `input-output-hk/contracts-library-aiken` (in `on-chain/aiken.toml`) and `@contracts-library/meshjs` (in `off-chain/package.json`) pinned to the same version.

## Devnet: Yaci DevKit

The `devnet/` directory runs a local throwaway chain via Yaci DevKit. `just test-integration` spins it up, runs a smoke test and then the off-chain end-to-end tests against it, and tears it down; `just -f devnet/Justfile dev` starts a persistent devnet that off-chain components connect to automatically (via `.env`).

```bash
just test-integration
```

## Network

The network the development CLI works on is set by one variable, `CARDANO_NETWORK` in the root [`.env`](../.env). This project targets **preprod**:

```bash
CARDANO_NETWORK=preprod
```

On a public network the CLI needs a [Demeter](https://demeter.run) API key for that network: `DEMETER_API_KEY`, in `off-chain/.env`, which git ignores. Never put a key in the root `.env`: it is committed. The web app and the deployed account are on preprod only, and mainnet is out of scope ([design.md, section 7](design.md#7-out-of-scope)).

## Run the web app

```bash
git clone https://github.com/lorenzoluna31/DevEx-Hackathon2026
cd DevEx-Hackathon2026
cp frontend/.env.example frontend/.env   # then set VITE_PROVIDER_API_KEY in it
just frontend                            # http://localhost:5173
```

- **The key** goes in `frontend/.env` as `VITE_PROVIDER_API_KEY`; for a Blockfrost project id, also set `VITE_PROVIDER=blockfrost` (Demeter is the default). [`frontend/.env.example`](../frontend/.env.example) says where each provider shows its key. It has to be a key of a test network: Vite puts it in the page.
- **`just frontend`** installs the dependencies, builds the validators and starts the app. It opens on the [demo account](#the-demo-account-on-preprod), read live from preprod: looking needs no wallet.
- **The app speaks to someone who has never used crypto**, in English by default and in Spanish: four places (Home, Subscriptions, Activity, My business) in a sidebar of glass on a desktop and a floating pill on a phone, a three-step onboarding (connect a wallet, create the account, add money; a wallet with no test ADA is first sent to the faucet), and no protocol word outside a "Technical details" disclosure.
- **With the test wallet of the page or a CIP-30 wallet on preprod** (Lace, Eternl and others) every button sends a real transaction, signed in the wallet: create an account, add money, subscribe from a plan's link, cancel, send to someone.
- **The money is in the user's OneSign account**, a single one for all their subscriptions, which its owner can spend from at any time. Merchants charge in tokens, not ADA: tUSDM or tTEST on preprod.
- **Test money** is one button away on preprod: "Get test money" mints 100 tTEST, a test token under a native policy with no conditions, to the connected wallet. No validator was redeployed for it.
- **Any wallet can be a merchant.** In My business it creates a plan (name, price, how often), shares its link or QR code, and charges its customers with "Charge now". A charge is refused before anything is signed when the customer's subscription is not one of the merchant's plans, at that price, that frequency and that destination.
- **Three of the attacks** can be sent against the demo account on preprod: `just -f off-chain/Justfile attack <double|over|elsewhere>`. To play every role yourself, run the same flow on a local devnet: [Try it on a local devnet](#try-it-on-a-local-devnet).

![On a phone: the activity sheet opens over the screen, a card of the wallet flies to its subscription, and Enviar takes the amount from its own keypad before the slide to confirm](screenshots/motion-375.gif)

*The app on a phone, with the demo account read live from preprod (`node frontend/e2e/screenshots.mjs --motion`). The slider is let go before its end, so nothing is sent.*

More about the app, with screenshots of every view: [frontend/README.md](../frontend/README.md).

## The test wallet of the page

On [onesign.pages.dev](https://onesign.pages.dev) (preprod: test money, worth nothing), press **Get started**, then **Use a test wallet in this browser**: nothing to install, on a phone too. The app shows the address to paste in [Cardano's faucet](https://docs.cardano.org/cardano-testnets/tools/faucet) (choose Preprod) and moves on when the test ADA arrives. Or connect **[Lace](https://www.lace.io)** or **[Eternl](https://eternl.io)** set to **Preprod**: the same steps, each signature confirmed in the wallet.

To try it as a merchant too, open a private window: it gets a test wallet of its own, for My business. Step by step: [frontend/README.md](../frontend/README.md#try-it-with-your-own-wallet). What the test wallet keeps and what it risks: [security.md](security.md#the-test-wallet-of-the-page).

Subscribing takes three transactions, about four minutes on preprod ([design.md, section 4](design.md#4-transactions)). Cancelling stops the merchant's charges once its first transaction is confirmed.

## Tests

| Layer | Tests | What they cover |
|---|---|---|
| On-chain (Aiken) | 232 | `pull_permissions` and `owner_deposit`: every rule and every invariant, one case per test. 21 are property tests, which brings it to 2,311 checks |
| Off-chain, no network (Vitest) | 244 | The encoders against Aiken's bytes, the periods, every transaction of an account built in memory, with the compiled scripts run on each, and what the collector decides |
| End to end, on a local devnet (Yaci DevKit) | 38 | The happy path, the battery of attacks, the known limitations and the collector, as real transactions on a real node |
| Frontend (Vitest) | 386 | The app's operations on the same in-memory chain, the plan links, the steps of a subscription, the reading of a node's refusal, errors in plain words, and a check that no protocol word reaches the screen |

```bash
just build               # build the validators, the off-chain library and the web app
just test                # run all of the above; the end-to-end tests get a throwaway devnet
just verify-deployment   # compare deployments/preprod.json with the validators this source builds
```

The end-to-end tests need [Yaci DevKit](https://devkit.yaci.xyz): `npm install -g @bloxbean/yaci-devkit` (Linux x64 or macOS arm64). Without it `just test` says that it skipped them, and still passes. `just verify-deployment` builds the validators, applies the parameters recorded in `deployments/preprod.json` and compares every script hash, policy and address with the recorded ones. It needs no network and no key: it checks the record against this code, and does not read the chain.

A battery of 16 attacks runs as an end-to-end test: a merchant that charges twice in a period, charges more than the cap, redirects the payment or collects a period it missed, a stranger that charges or deposits, and more. Each attack is a real transaction submitted to a local node, which refuses it, and the test checks what refused it and that the wallet did not change. [security.md](security.md) lists the attacks, the rule that stops each one, the tests and the known limitations.

The web app's whole flow also ran in a browser against preprod, with real transactions: [design.md, section 13.6](design.md#136-tests).

## The demo account on preprod

A demo account is live on Cardano's preprod testnet: a user's Smart Wallet, subscribed to merchant B's plan of 20 tUSDM every 5 minutes. Merchant B charged its first period on 11 December 2026. The account stays in use for the demo, so what it holds now is on the explorer. tUSDM is our test token and has no value.

There is no single protocol address. Each user has their own Smart Wallet, and our two validators are instantiated for that wallet alone, with the wallet's identity and its owner's key as parameters, the same way ContractsLibrary instantiates the Smart Wallet itself. So every account has its own script hashes and its own address: [the README](../README.md#on-preprod) lists the demo account's, and [`deployments/preprod.json`](../deployments/preprod.json) records them all.

The account was minted in [`1b36dec6…`](https://preprod.cexplorer.io/tx/1b36dec6e2bca5b4235ae56e0cd9dc84f521450830597c0db079f13ff2a148e5), and merchant B's first charge is [`b4228e51…`](https://preprod.cexplorer.io/tx/b4228e51cbdfd4b33ba158ee964ef5d8d4a3f6cefa59c279f1cf26096b60af3a). Every transaction that made it is listed in [design.md, section 12.7](design.md#127-deployment-on-preprod) and recorded in [`deployments/preprod.json`](../deployments/preprod.json).

### The demo's collector

`just -f off-chain/Justfile collect` is the collector: it charges the demo account's current period when it is open and was not charged yet, and otherwise says when the next charge is due. [`collector.yml`](../.github/workflows/collector.yml) runs it from GitHub Actions on a schedule or by hand. GitHub delays or skips scheduled runs, so some periods go uncharged: a period that is over can never be collected, which is the contract protecting the user. The collector signs with merchant B's key, a secret of the repository, which lets it charge what the permission allows and nothing more ([security.md](security.md#the-collector)). A charge it made from GitHub Actions, on 13 December 2026 in a run started by hand: [`9fed0253…`](https://preprod.cexplorer.io/tx/9fed02535711b3cc5c85147d1e311d7987b51fcfb032b9a30415e6b2f75eb987), period 659. Its runs are [on the repository's Actions page](https://github.com/lorenzoluna31/DevEx-Hackathon2026/actions/workflows/collector.yml), and [onesign.pages.dev](https://onesign.pages.dev) shows the account's latest charges with no wallet connected.

It is the first version of the hosted collector we sell to merchants: one merchant's plan on one account, named in a record. For any merchant, what comes next is a key of the collector's own as the permission's `puller`, with the merchant's address as the fixed `payee`, the merchant's customers found from its plan links, the accounting, webhooks, and telling the merchant when a user revokes ([design.md, section 6](design.md#6-business-for-the-pitch)).

## Third-party code

Not ours:

- **IOG's [ContractsLibrary](https://github.com/input-output-hk/contracts-library)** v0.2.0: the Smart Wallet and Settings validators, the Aiken withdrawal helpers our two validators are built on, and the MeshJS transaction parts. Used as published, not forked: `contracts-library-aiken` in `on-chain/aiken.toml` and `@contracts-library/meshjs` in the `package.json` files.
- **[cardano-init](https://github.com/input-output-hk/cardano-init)** generated the project scaffold, which is the first commit: the Justfiles, the `devnet/` component, `AGENTS.md` and `CLAUDE.md`, and in `off-chain/` the blueprint bundling and the environment and provider set-up of `src/node.ts`. Its example contract was removed.
- **[MeshJS](https://meshjs.dev)** (`@meshsdk/core` 2.0.1) builds, evaluates and signs the transactions. The **[Aiken standard library](https://github.com/aiken-lang/stdlib)** v4.0.0 is under the validators, and **[aiken-lang/fuzz](https://github.com/aiken-lang/fuzz)** v3.0.0 drives the property tests. **[Yaci DevKit](https://devkit.yaci.xyz)** runs the devnet.
- The workflows, [`ci.yml`](../.github/workflows/ci.yml) and [`collector.yml`](../.github/workflows/collector.yml), run on GitHub Actions with `actions/checkout`, `actions/setup-node`, `aiken-lang/setup-aiken` and `taiki-e/install-action`.
- The web app is built with **[Vite](https://vite.dev)**, **[React](https://react.dev)**, **[Tailwind CSS](https://tailwindcss.com)**, **[Lucide](https://lucide.dev)** (icons) and **[uqr](https://github.com/unjs/uqr)** (the QR codes, MIT), and set in **[Plus Jakarta Sans](https://github.com/tokotype/PlusJakartaSans)** (SIL Open Font License 1.1, served from the app itself). [frontend/README.md](../frontend/README.md#third-party-code) lists every dependency with its licence.

Ours, written during the hackathon: the `pull_permissions` and `owner_deposit` validators (`on-chain/`), the OneSign off-chain library, its CLI and the collector (`off-chain/src/`), the tests of every layer, and the web app (`frontend/`).
