# Development guide

Technical notes from the `cardano-init` scaffold. For what OneSign is, see the [README](../README.md).

## Architecture

```
devx-hackathon2026/
├── Justfile                    # Task orchestration
├── AGENTS.md                   # Guidance for AI coding agents (CLAUDE.md imports it)
├── on-chain/                   # Aiken
├── off-chain/                  # MeshJS (TypeScript)
├── devnet/                     # Yaci DevKit (TypeScript)
├── blueprint/                  # CIP-57 Plutus blueprint (drop or build plutus.json here)
├── spec/                       # Protocol specification (plain Markdown)
└── README.md
```

## Quick Start

```bash
just build    # Build all components (on-chain first, so the blueprint exists)
just test     # Build the blueprint, then run every component's tests in order
just clean    # Remove build artifacts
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
| `node.ts`, `cli.ts` | Node only: environment, provider, mnemonic wallets, and the development CLI |
| `wallets.ts` | Node only: the test wallets of the CLI, their mnemonics in `off-chain/.env` and their balances |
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
just pull b                       # merchant B charges; the user signs nothing
just pull b                       # refused: the period was already charged
just revoke b                     # from here on, merchant B's charges fail
just status
```

Wallets without funds are topped up from the devnet's faucet. `just --list` describes every recipe.

### Test wallets and preprod

`just wallets` makes the four wallets the CLI signs with (the user, merchant B, merchant C and the team key of the tUSDM policy). A role without a mnemonic in `off-chain/.env` gets a new one; the ones that are there are kept. The file is ignored by git, and the recipe checks that with `git check-ignore` before it writes: it prints the address of each wallet and never a mnemonic. The addresses are the same on preprod and on a devnet.

On preprod there is no faucet to call: fund each address from the [Cardano testnet faucet](https://docs.cardano.org/cardano-testnets/tools/faucet), put a [Demeter](https://demeter.run) key for preprod in `off-chain/.env` as `DEMETER_API_KEY`, and check what arrived:

```bash
just balances                     # ADA and tUSDM of the four wallets, on preprod
```

## contracts-library (beta)

A user's account is a **Smart Wallet** from IOG's [contracts-library](https://github.com/input-output-hk/contracts-library), with a **Settings** instance of the same library as its M-of-N floor. Both validators ship precompiled in `@contracts-library/meshjs`, so they are not in `blueprint/plutus.json`; `pull_permissions` and `owner_deposit` plug into the wallet as its delegated spender and depositor. The off-chain builders use the library's own transaction parts wherever it has one (launch, mint, deposit, propose, apply, owner spend).

The library is pre-release and not audited: its behavior and script hashes may change between v0.x versions. Keep `input-output-hk/contracts-library-aiken` (in `on-chain/aiken.toml`) and `@contracts-library/meshjs` (in `off-chain/package.json`) pinned to the same version.

## Devnet: Yaci DevKit

The `devnet/` directory runs a local throwaway chain via Yaci DevKit. `just test-integration` spins it up, runs a smoke test and then the off-chain end-to-end tests against it, and tears it down; `just -f devnet/Justfile dev` starts a persistent devnet that off-chain components connect to automatically (via `.env`).

```bash
just test-integration
```

## Network

The active network is controlled by a single variable — `CARDANO_NETWORK` in [`.env`](../.env) — which every component reads at runtime. This project targets **preprod**:

```bash
CARDANO_NETWORK=preprod
```
To target a different network, edit that one line to `preview`, `preprod`, or `mainnet` and re-run your component's `just` task. Public networks also require a [Demeter](https://demeter.run) API key for that network (`DEMETER_API_KEY`) — set it alongside `CARDANO_NETWORK` in `.env`.
