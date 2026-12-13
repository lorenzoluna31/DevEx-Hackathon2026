# OneSign

OneSign is direct debit between people and merchants on Cardano: each merchant gets its own permission, with a cap, a period and a fixed destination, and the user cuts it off whenever they want.

**Live app (preprod):** [onesign.pages.dev](https://onesign.pages.dev) · **[Demo video (2 min)](https://youtu.be/QxpyZJK_kd8)** · [![CI](https://github.com/lorenzoluna31/DevEx-Hackathon2026/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/lorenzoluna31/DevEx-Hackathon2026/actions/workflows/ci.yml)

![OneSign's home screen on preprod](docs/screenshots/home-dark-desktop.webp)

## What it does

You pay a service USD 5 a month. It can never take more than that, or charge twice in the same month, and you cancel with one tap. You load money into your OneSign account, a single one for all your subscriptions, and you can spend it yourself whenever you want. Each merchant charges on its own, and our validator refuses anything over its cap, a second charge in the same period, or a payment to another address. Every charge is a real preprod transaction, for example [this one](https://preprod.cexplorer.io/tx/9fed02535711b3cc5c85147d1e311d7987b51fcfb032b9a30415e6b2f75eb987).

## Try it

On preprod, with test money worth nothing:

1. Open [onesign.pages.dev](https://onesign.pages.dev), press **Get started** and use the page's test wallet (nothing to install), or connect [Lace](https://www.lace.io) or [Eternl](https://eternl.io) set to Preprod.
2. Get test ADA from [Cardano's faucet](https://docs.cardano.org/cardano-testnets/tools/faucet) (choose Preprod) at the address the app shows.
3. Create your account, add test money, subscribe from a merchant's plan link, then cancel. Subscribing takes three transactions, about 4 minutes; cancelling stops charges at your first signature. A private window gives you a second wallet to play the merchant in **My business**.

Charges are in tokens, not ADA: tUSDM or tTEST on preprod.

## Run locally

```bash
cp frontend/.env.example frontend/.env   # then set a preprod provider key
just build
just test
just frontend                            # http://localhost:5173
```

Requirements, the devnet, the CLI and the test wallet in detail: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## On preprod

Each account gets its own instance of every script, so there is no single protocol address. These are the demo account's. The full record is [`deployments/preprod.json`](deployments/preprod.json); `just verify-deployment` rebuilds the validators from this code and compares them with that record.

| Script | On preprod |
|---|---|
| `pull_permissions` (ours) | hash [`3499b4a74f0452539c44d766e000b909ba749460bd3f592435063950`](https://preprod.cexplorer.io/script/3499b4a74f0452539c44d766e000b909ba749460bd3f592435063950) · reward address `stake_test17q6fnd98fuz9y5uugntkdcqqhyym5ay5vz7n7kfyx5rrj5q4x2707` |
| `owner_deposit` (ours) | hash [`38ed60d561e815c4342e87a063586c5862b28b2e72ee63f90786285d`](https://preprod.cexplorer.io/script/38ed60d561e815c4342e87a063586c5862b28b2e72ee63f90786285d) · reward address `stake_test17quw6cx4v85pt3p596r6qc6cd3vx9v5t9eewucleq7rzshgtueygm` |
| Smart Wallet (ContractsLibrary) | address [`addr_test1wrk9tdq5zv2ykfyhpdekmfv8z5h2szug8crmmhxke8xyr0sprkl55`](https://preprod.cexplorer.io/address/addr_test1wrk9tdq5zv2ykfyhpdekmfv8z5h2szug8crmmhxke8xyr0sprkl55) · NFT policy `ec55b41413144b24970b736da587152ea80b883e07bddcd6c9cc41be` |
| Settings (ContractsLibrary) | address [`addr_test1wzzzway4v6fc5pt2xvkcq0qm8jzna7c3p7wdjcfmf5e4kuq5gqmcq`](https://preprod.cexplorer.io/address/addr_test1wzzzway4v6fc5pt2xvkcq0qm8jzna7c3p7wdjcfmf5e4kuq5gqmcq) · NFT policy `8427749566938a056a332d803c1b3c853efb110f9cd9613b4d335b70` |
| tUSDM (test token) | policy [`daaa0a6cd66f8284863bb404e5a07599dc08b6df85a8cdf441f6c246`](https://preprod.cexplorer.io/policy/daaa0a6cd66f8284863bb404e5a07599dc08b6df85a8cdf441f6c246) |

## How it's built

- **Ours and theirs:** the Smart Wallet and Settings validators are IOG's [ContractsLibrary](https://github.com/input-output-hk/contracts-library) v0.2.0, used unmodified, with its Aiken helpers and MeshJS transaction parts. We built the `pull_permissions` and `owner_deposit` validators, the off-chain library and CLI, the web app and the collector. Other third-party code (the cardano-init scaffold, MeshJS, the Aiken stdlib, Yaci DevKit, Vite, React and more) is listed in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#third-party-code).
- **Tests:** 232 on-chain (Aiken), 244 off-chain (Vitest), 38 end-to-end on a local devnet and 386 in the frontend.
- **Security:** a merchant holds a permission, not the money. [docs/security.md](docs/security.md) lists the attacks and what stops each one; [docs/audit.md](docs/audit.md) is our own internal review, not a third-party audit.
- **Collector:** `just -f off-chain/Justfile collect` is the collector; [`collector.yml`](.github/workflows/collector.yml) runs it from GitHub Actions on a schedule or by hand.

## Business

The contract is open and free to use, with no on-chain fee. We sell merchants a hosted collector that charges each period, retries and keeps the accounting: [docs/design.md](docs/design.md#6-business-for-the-pitch).

## Team

Team Sobrevivientes:

- Lorenzo Luna · [`lorenzoluna31`](https://github.com/lorenzoluna31)
- Santino Falco · [`falkito07`](https://github.com/falkito07)
- Santino Capdevila · [`Santino-Capdevila`](https://github.com/Santino-Capdevila)
- Lucas Lopez Pino · [`lucasgith21`](https://github.com/lucasgith21)

## License

[Apache-2.0](LICENSE). Copyright 2026 Team Sobrevivientes.
