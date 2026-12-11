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
| Preprod deployment: [a demo account](#deployed-on-preprod), verifiable against this source | ✅ Done |
| [Web app](#web-app): the user's wallet, the merchant's collector and a security page, signing with a CIP-30 wallet | ✅ Done |
| The web app's whole flow in a browser, with real transactions on preprod (`just -f frontend/Justfile e2e-preprod`) | ✅ Done |

## Deployed on preprod

A demo account is live on Cardano's preprod testnet: a user's Smart Wallet, subscribed to merchant B's plan of 20 tUSDM every 5 minutes. On 11 December 2026 merchant B charged the first period on its own, which left 80 of the 100 tUSDM deposited. The account stays in use for the demo, so what it holds now is on the explorer. tUSDM is our test token and has no value.

**There is no single protocol address.** OneSign is not one contract that every user sends funds to. Each user has their own Smart Wallet, and our two validators are instantiated for that wallet alone, with the wallet's identity and its owner's key built in, the same way ContractsLibrary instantiates the Smart Wallet itself. So every account has its own script hashes and its own address, and this table shows the ones of the demo account.

| What | On preprod |
|---|---|
| Smart Wallet address, where the user's funds are | [`addr_test1wrk9tdq5zv2ykfyhpdekmfv8z5h2szug8crmmhxke8xyr0sprkl55`](https://preprod.cexplorer.io/address/addr_test1wrk9tdq5zv2ykfyhpdekmfv8z5h2szug8crmmhxke8xyr0sprkl55) |
| Smart Wallet NFT: policy · name | [`ec55b41413144b24970b736da587152ea80b883e07bddcd6c9cc41be`](https://preprod.cexplorer.io/policy/ec55b41413144b24970b736da587152ea80b883e07bddcd6c9cc41be) · `OneSign` |
| `pull_permissions`: script hash | [`3499b4a74f0452539c44d766e000b909ba749460bd3f592435063950`](https://preprod.cexplorer.io/script/3499b4a74f0452539c44d766e000b909ba749460bd3f592435063950) |
| `pull_permissions`: reward address | `stake_test17q6fnd98fuz9y5uugntkdcqqhyym5ay5vz7n7kfyx5rrj5q4x2707` |
| `owner_deposit`: script hash | [`38ed60d561e815c4342e87a063586c5862b28b2e72ee63f90786285d`](https://preprod.cexplorer.io/script/38ed60d561e815c4342e87a063586c5862b28b2e72ee63f90786285d) |
| `owner_deposit`: reward address | `stake_test17quw6cx4v85pt3p596r6qc6cd3vx9v5t9eewucleq7rzshgtueygm` |
| Settings address | [`addr_test1wzzzway4v6fc5pt2xvkcq0qm8jzna7c3p7wdjcfmf5e4kuq5gqmcq`](https://preprod.cexplorer.io/address/addr_test1wzzzway4v6fc5pt2xvkcq0qm8jzna7c3p7wdjcfmf5e4kuq5gqmcq) |
| Settings NFT: policy · name | [`8427749566938a056a332d803c1b3c853efb110f9cd9613b4d335b70`](https://preprod.cexplorer.io/policy/8427749566938a056a332d803c1b3c853efb110f9cd9613b4d335b70) · `settings` |
| tUSDM, the test token: policy · name | [`daaa0a6cd66f8284863bb404e5a07599dc08b6df85a8cdf441f6c246`](https://preprod.cexplorer.io/policy/daaa0a6cd66f8284863bb404e5a07599dc08b6df85a8cdf441f6c246) · `tUSDM` |

It was created with an apply delay of 60 seconds, a minimum period of 60 seconds and room for 3 permissions. These are the transactions that made it, in order:

| Step | Signed by | Transaction |
|---|---|---|
| Mint 1,000 tUSDM for the user | team | [`b55e6e0e816fe32ccf6f9c551b488a130da2fd288fb6b3d560f908d32285cfb3`](https://preprod.cexplorer.io/tx/b55e6e0e816fe32ccf6f9c551b488a130da2fd288fb6b3d560f908d32285cfb3) |
| Mint 100 tUSDM for merchant B | team | [`6928092f9a52c844174c21b48dac6663818dfef6a42535fe67296779f662cb45`](https://preprod.cexplorer.io/tx/6928092f9a52c844174c21b48dac6663818dfef6a42535fe67296779f662cb45) |
| Mint 100 tUSDM for merchant C | team | [`79386b61d0c244420c6f415c9dd0b5149ea99a3601b39626eacf6481d42b8663`](https://preprod.cexplorer.io/tx/79386b61d0c244420c6f415c9dd0b5149ea99a3601b39626eacf6481d42b8663) |
| Create the account, 1 of 2: launch its Settings | user | [`21505ee5950ac92509327ec5cbd6396994946aeab0f854db01e8e6e663e23d34`](https://preprod.cexplorer.io/tx/21505ee5950ac92509327ec5cbd6396994946aeab0f854db01e8e6e663e23d34) |
| Create the account, 2 of 2: mint its Smart Wallet and register both validators | user | [`1b36dec6e2bca5b4235ae56e0cd9dc84f521450830597c0db079f13ff2a148e5`](https://preprod.cexplorer.io/tx/1b36dec6e2bca5b4235ae56e0cd9dc84f521450830597c0db079f13ff2a148e5) |
| Deposit 100 tUSDM, and the ADA a full list of permissions needs | user | [`f9e92afc1b39923b549a19223351e107c81153fce8b32fd860f1e42b01ddf3c3`](https://preprod.cexplorer.io/tx/f9e92afc1b39923b549a19223351e107c81153fce8b32fd860f1e42b01ddf3c3) |
| Subscribe to merchant B, 1 of 3: add its permission | user | [`66a74e1458cda43634ea09e641fe95eee2b9d5a09270eb80c2461226ab678803`](https://preprod.cexplorer.io/tx/66a74e1458cda43634ea09e641fe95eee2b9d5a09270eb80c2461226ab678803) |
| Subscribe to merchant B, 2 of 3: propose it as a member | user | [`df8c662f8be14387313a1d19d0821e58561c0d17d5ad0cdcde0c1d13df9a9a9c`](https://preprod.cexplorer.io/tx/df8c662f8be14387313a1d19d0821e58561c0d17d5ad0cdcde0c1d13df9a9a9c) |
| Subscribe to merchant B, 3 of 3: apply the members, after the delay | user | [`68567ba40ff91c9df4c2edc97929d2a5bf2a0bdb2590e317d65d8e0384b0c744`](https://preprod.cexplorer.io/tx/68567ba40ff91c9df4c2edc97929d2a5bf2a0bdb2590e317d65d8e0384b0c744) |
| Merchant B charges period 0: 20 tUSDM | merchant B | [`b4228e51cbdfd4b33ba158ee964ef5d8d4a3f6cefa59c279f1cf26096b60af3a`](https://preprod.cexplorer.io/tx/b4228e51cbdfd4b33ba158ee964ef5d8d4a3f6cefa59c279f1cf26096b60af3a) |

All of it is recorded in [`deployments/preprod.json`](deployments/preprod.json). To check that the scripts on chain are the ones in this repository:

```bash
just verify-deployment
```

It builds the validators from source, applies the parameters recorded in that file, and compares every script hash, policy and address with the recorded ones, which are the ones in the table. It fails if a validator or a parameter is not the one the account was made from. Once the dependencies are installed, which `just build` does, it uses no network and no key. The links above show the same values on a block explorer.

## Web app

`frontend/` is the browser side of OneSign, on preprod. It opens on the demo account above, read from the chain: its balance, who may charge it and when the next period opens, what was charged in each period, and its history. With a CIP-30 wallet on preprod (Lace, Eternl and others) every operation is a real transaction, built by the same off-chain library the CLI uses and signed in the wallet:

- **My wallet**: create an account, deposit, subscribe to a plan step by step, revoke a merchant, pay someone.
- **Merchant**: charge the current period of a permission. When it cannot be charged, the button says why.
- **Security**: the battery of attacks as cards, and three of them to try yourself. Each is a real transaction sent to preprod; the node refuses it, and the page shows what refused it and that the balance did not change.

```bash
cp frontend/.env.example frontend/.env   # then set VITE_PROVIDER_API_KEY: a preprod key of Demeter or Blockfrost
just frontend                            # http://localhost:5173
```

`just frontend` installs the dependencies and builds the validators when they are missing. More in [frontend/README.md](frontend/README.md).

## Team Sobrevivientes

- Lorenzo Luna
- Santino Falco
- Santino Capdevila
- Lucas Lopez Pino

## Run it

```bash
just build               # build everything (on-chain first)
just test                # run all tests, the end-to-end ones on a throwaway local devnet
just verify-deployment   # check the preprod deployment against this source
just frontend            # start the web app at http://localhost:5173 (see "Web app")
```

To try the whole flow by hand on a local devnet (create an account, subscribe to a merchant, charge, revoke), see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#try-it-on-a-local-devnet).

Design: [docs/design.md](docs/design.md). Security: [docs/security.md](docs/security.md). Developer details, and how the preprod account was deployed: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Third-party code

- **[cardano-init](https://github.com/input-output-hk/cardano-init)** generated the project scaffold: the Justfiles, the devnet scripts, and the blueprint bundling and environment set-up of the off-chain component. Its gift-card example was removed.
- **IOG's [ContractsLibrary](https://github.com/input-output-hk/contracts-library)** v0.2.0 provides the Smart Wallet and Settings validators, their Aiken library and their MeshJS builders. They are used as is, not forked.
- **[aiken-lang/stdlib](https://github.com/aiken-lang/stdlib)** v4.0.0 is the Aiken standard library, and **[aiken-lang/fuzz](https://github.com/aiken-lang/fuzz)** v3.0.0 drives the property tests. No validator imports the latter.
- **[MeshJS](https://meshjs.dev)** (`@meshsdk/core` 2.0.1) builds, evaluates and signs the transactions, and **[Yaci DevKit](https://devkit.yaci.xyz)** runs the local devnet of the end-to-end tests.
- The web app is built with **[React](https://react.dev)**, **[Vite](https://vite.dev)**, **[Tailwind CSS](https://tailwindcss.com)**, **[Recharts](https://recharts.org)** (the chart), **[Lucide](https://lucide.dev)** (icons) and the **[Bricolage Grotesque](https://github.com/ateliertriay/bricolage)** typeface, with **[vite-plugin-node-polyfills](https://github.com/davidmyersdev/vite-plugin-node-polyfills)** for what MeshJS needs in a browser; its browser test drives Chrome with **[Puppeteer](https://pptr.dev)**. [frontend/README.md](frontend/README.md#third-party-code) lists each with its licence.
