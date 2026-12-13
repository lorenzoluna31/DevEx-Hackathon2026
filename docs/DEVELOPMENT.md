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

With no devnet running (`INDEXER_URL` empty in `.env`), the same recipes go to preprod through Demeter. The account of [the README](../README.md#deployed-on-preprod) was made with these, from `off-chain/`:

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
