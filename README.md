# OneSign

**Direct debit for Cardano: merchants pull a capped amount each period, and users revoke with one signature.**

Recurring crypto payments with no prepayment: your funds stay in your wallet until the day you're charged.

> 🚧 Built for the Cardano DevX Hackathon 2026. See [Status](#status) for what already works.

## The problem

Paying a monthly service with crypto on Cardano means either **signing every payment by hand** (forget once and the service stops) or **locking funds in escrow up front** for each merchant. No Cardano wallet offers direct debit.

## How it works

1. **Grant a permission** to a merchant, e.g. *"up to 20 USDM every 30 days, always to this address"*.
2. **The merchant charges on its own** each period. You sign nothing.
3. **A smart contract enforces the limits:** no more than the cap, no double charge in a period, no collecting missed periods, no other destination.
4. **Revoke with one signature**, and the next charge fails.
5. **Your funds stay in your wallet** and keep working for any other payment.

Under the hood, the user's account is a **Smart Wallet** from IOG's [ContractsLibrary](https://github.com/input-output-hk/contracts-library). Our validator, `pull_permissions`, plugs into it as a delegated spending script and checks every charge against the permissions the user signed.

## Why it matters

The same model already runs on other chains: Coinbase's Spend Permissions on Base, and Solana's Subscriptions & Allowances. The contract is open and free to use; our business is the hosted billing service for merchants (scheduling, retries, accounting, cutting access on revoke).

## Security

A battery of 16 attacks runs as an end-to-end test: a merchant that charges twice in a period, charges more than the cap, redirects the payment, makes the wallet pay the fee, collects a period it missed or batches two wallets against a single payment; a stranger that charges, deposits or tries to take the validator out. Each one is a real transaction submitted to a local node, which refuses it, and the test checks what refused it (our validators, the Smart Wallet or the ledger) and that the wallet did not change.

[docs/security.md](docs/security.md) lists the attacks, the rule that stops each one, the tests and the known limitations.

## Status

| Piece | Status |
|---|---|
| Project scaffold (`cardano-init --contracts-library`) | ✅ Done |
| `pull_permissions` and `owner_deposit` validators, with unit and property tests | ✅ Done |
| Off-chain transaction builders (TypeScript, MeshJS) and a development CLI | ✅ Done |
| End-to-end test of the happy path on a local devnet (Yaci) | ✅ Done |
| End-to-end battery of rejected attacks on the devnet ([docs/security.md](docs/security.md)) | ✅ Done |
| Preprod deployment | ⏳ Planned |
| Web frontend (user and merchant views) | ⏳ Planned |

## Team Sobrevivientes

- Lorenzo Luna
- Santino Falco
- Santino Capdevila
- Lucas Lopez Pino

## Run it

```bash
just build    # build everything (on-chain first)
just test     # run all tests, the end-to-end ones on a throwaway local devnet
```

To try the whole flow by hand on a local devnet (create an account, subscribe to a merchant, charge, revoke), see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#try-it-on-a-local-devnet).

Design: [docs/design.md](docs/design.md). Security: [docs/security.md](docs/security.md). Developer details: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Third-party code

- **[cardano-init](https://github.com/input-output-hk/cardano-init)** generated the project scaffold: the Justfiles, the devnet scripts, and the blueprint bundling and environment set-up of the off-chain component. Its gift-card example was removed.
- **IOG's [ContractsLibrary](https://github.com/input-output-hk/contracts-library)** v0.2.0 provides the Smart Wallet and Settings validators, their Aiken library and their MeshJS builders. They are used as is, not forked.
- **[aiken-lang/stdlib](https://github.com/aiken-lang/stdlib)** v4.0.0 is the Aiken standard library, and **[aiken-lang/fuzz](https://github.com/aiken-lang/fuzz)** v3.0.0 drives the property tests. No validator imports the latter.
- **[MeshJS](https://meshjs.dev)** (`@meshsdk/core` 2.0.1) builds, evaluates and signs the transactions, and **[Yaci DevKit](https://devkit.yaci.xyz)** runs the local devnet of the end-to-end tests.
