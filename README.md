# OneSign

[![CI](https://github.com/lorenzoluna31/DevEx-Hackathon2026/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/lorenzoluna31/DevEx-Hackathon2026/actions/workflows/ci.yml)

**Direct debit for Cardano: merchants pull a capped amount each period, and users revoke with one signature.**

Recurring crypto payments with no prepayment: your funds stay in your wallet until the day you're charged.

**Live app (preprod): [onesign.pages.dev](https://onesign.pages.dev)**. It opens on the demo account, read live from the chain; connect a Lace or Eternl wallet set to Preprod to use your own ([how](#try-it-with-your-own-wallet)).

![The web app on preprod: the home screen, with the account's balance in a wallet and its subscriptions peeking out of it](docs/screenshots/home-dark-desktop.webp)

## The problem

Paying a monthly service with crypto on Cardano means either **signing every payment by hand** (forget once and the service stops) or **locking funds in escrow up front** for each merchant. No Cardano wallet offers direct debit.

## How it works

1. **You grant a permission** to a merchant, for example *"up to 20 USDM every 30 days, always to this address"*.
2. **The merchant charges on its own** each period. You sign nothing.
3. **A smart contract enforces the limits:** no more than the cap, no second charge in a period, no collecting a period that was missed, no other destination.
4. **You revoke with one signature**, and the next charge fails.
5. **Your funds stay in your wallet** all along, and keep working for any other payment.

```mermaid
sequenceDiagram
    actor User
    participant Wallet as Smart Wallet<br/>with pull_permissions
    actor Merchant
    participant Payee
    User->>Wallet: grants a permission with a cap, a period and a payee (one signature)
    loop every period
        Merchant->>Wallet: charges (the user signs nothing)
        Wallet->>Payee: the capped amount, once
    end
    User->>Wallet: revokes (one signature)
    Merchant--xWallet: the next charge is refused
```

The user's account is a **Smart Wallet** from IOG's [ContractsLibrary](https://github.com/input-output-hk/contracts-library), used as it is, with the library's **Settings** as its list of members. Our validator `pull_permissions` plugs into the wallet as its delegated spending script and checks every charge against the permissions the user signed. A second one, `owner_deposit`, lets only the owner deposit. The specification is [docs/design.md](docs/design.md).

## Try it with your own wallet

Everything happens on Cardano's preprod test network: the ADA and the dollars are test money, free and worth nothing.

1. **Install [Lace](https://www.lace.io)** (or Eternl) and set it to **Preprod**: in Lace, Settings → Network → Preprod. On mainnet the app says so and asks for Preprod.
2. **Open [onesign.pages.dev](https://onesign.pages.dev) and connect the wallet.** A wallet with no account here starts at zero: no balance, no subscriptions, no movements. The demo account stays one tap away, "See the sample account", with "Back to my account" to return.
3. **Get free test ADA.** With none in the wallet, the first step says so: "Copy my address", open [Cardano's faucet](https://docs.cardano.org/cardano-testnets/tools/faucet), choose **Preprod** and paste the address. The app reads the wallet every few seconds and moves on by itself when the ADA arrives.
4. **Create the account**: two signatures in the wallet, under 3 test ADA in fees. Keep the copy it offers to download: it finds the account from another browser.
5. **Add money.** "Get test money" sends test money to the wallet; "Add money" moves it into the account, where subscriptions are charged from.
6. **Subscribe from a link.** Paste a merchant's plan link ("Paste a merchant's link" in Subscriptions), check the price and how often, and subscribe. Cancel is one button and one signature.
7. **Charge as a merchant with a second wallet.** In another browser profile, or another Lace account, open My business, create a plan and share its link with the first wallet. Once it has subscribed, add the customer with the link the app gave it and press "Charge now": the amount moves from the customer's account to the merchant, never more than the plan's price per period.

If a step says the wallet needs about 5 free test ADA as a guarantee, turn on collateral in Lace's settings, which sets those 5 ADA aside.

## Run it locally

You need [Node](https://nodejs.org) 22 or later, [`just`](https://just.systems), [Aiken](https://aiken-lang.org) v1.1.24 (the version `on-chain/aiken.toml` names) and a provider key for preprod: a [Demeter](https://demeter.run) API key or a [Blockfrost](https://blockfrost.io) project id.

```bash
git clone https://github.com/lorenzoluna31/DevEx-Hackathon2026
cd DevEx-Hackathon2026
cp frontend/.env.example frontend/.env   # then set VITE_PROVIDER_API_KEY in it
just frontend                            # http://localhost:5173
```

- **The key** goes in `frontend/.env` as `VITE_PROVIDER_API_KEY`; for a Blockfrost project id, also set `VITE_PROVIDER=blockfrost` (Demeter is the default). [`frontend/.env.example`](frontend/.env.example) says where each provider shows its key. It has to be a key of a test network: Vite puts it in the page.
- **`just frontend`** installs the dependencies, builds the validators and starts the app. It opens on the [demo account](#deployed-on-preprod), read live from preprod: looking needs no wallet.
- **The app speaks to someone who has never used crypto**, in English by default and in Spanish: four places (Home, Subscriptions, Activity, My business) in a sidebar of glass on a desktop and a floating pill on a phone, a three-step onboarding (connect a wallet, create the account, add money; a wallet with no test ADA is first sent to the faucet), and no protocol word outside a "Technical details" disclosure.
- **With a CIP-30 wallet on preprod** (Lace, Eternl and others) every button sends a real transaction, signed in the wallet: create an account, add money, subscribe from a plan's link, cancel, send to someone.
- **Test money** is one button away on preprod: "Get test money" mints 100 tTEST, a test token under a native policy with no conditions, to the connected wallet. No validator was redeployed for it.
- **Any wallet can be a merchant.** In My business it creates a plan (name, price, how often), shares its link or QR code, and charges its customers with "Charge now". A charge is refused before anything is signed when the customer's subscription is not one of the merchant's plans, at that price, that frequency and that destination.
- **The three attacks** that the earlier Security view sent are now a command of the off-chain CLI, against the demo account on preprod: `just -f off-chain/Justfile attack <double|over|elsewhere>`. To play every role yourself, run the same flow on a local devnet: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#try-it-on-a-local-devnet).

![On a phone: the activity sheet opens over the screen, a card of the wallet flies to its subscription, and Enviar takes the amount from its own keypad before the slide to confirm](docs/screenshots/motion-375.gif)

*The app on a phone, with the demo account read live from preprod (`node frontend/e2e/screenshots.mjs --motion`). The slider is let go before its end, so nothing is sent.*

More about the app, with screenshots of every view: [frontend/README.md](frontend/README.md).

## Deployed on preprod

A demo account is live on Cardano's preprod testnet: a user's Smart Wallet, subscribed to merchant B's plan of 20 tUSDM every 5 minutes. Merchant B charged its first period on 11 December 2026. The account stays in use for the demo, so what it holds now is on the explorer. tUSDM is our test token and has no value.

**The demo's collector.** A collector runs on GitHub Actions every 5 minutes: [`collector.yml`](.github/workflows/collector.yml) runs `just -f off-chain/Justfile collect`, which charges the demo account's current period when it is open and was not charged yet, and otherwise says when the next charge is due. GitHub sometimes delays or skips scheduled runs, so some periods go uncharged: a period that is over can never be collected, which is the contract protecting the user. The collector signs with merchant B's key, a secret of the repository, which lets it charge what the permission allows and nothing more ([docs/security.md](docs/security.md#the-collector)). A charge it made from GitHub Actions, on 13 December 2026 in a run started by hand: [`9fed0253…`](https://preprod.cexplorer.io/tx/9fed02535711b3cc5c85147d1e311d7987b51fcfb032b9a30415e6b2f75eb987), period 659. Its runs are [on the repository's Actions page](https://github.com/lorenzoluna31/DevEx-Hackathon2026/actions/workflows/collector.yml), and [onesign.pages.dev](https://onesign.pages.dev) shows the account's latest charges with no wallet connected.

**There is no single protocol address.** Each user has their own Smart Wallet, and our two validators are instantiated for that wallet alone, with the wallet's identity and its owner's key as parameters, the same way ContractsLibrary instantiates the Smart Wallet itself. So every account has its own script hashes and its own address. These are the demo account's:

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

The account was minted in [`1b36dec6…`](https://preprod.cexplorer.io/tx/1b36dec6e2bca5b4235ae56e0cd9dc84f521450830597c0db079f13ff2a148e5), and merchant B's first charge is [`b4228e51…`](https://preprod.cexplorer.io/tx/b4228e51cbdfd4b33ba158ee964ef5d8d4a3f6cefa59c279f1cf26096b60af3a). Every transaction that made it is listed in [docs/design.md, section 12.7](docs/design.md#127-deployment-on-preprod) and recorded in [`deployments/preprod.json`](deployments/preprod.json). `just verify-deployment` checks that the scripts on chain are the ones this repository builds: see [Tests](#tests).

## Security

A merchant holds a permission, not the money: once per period it can move one capped amount of one token to one address, and nothing else.

A battery of 16 attacks runs as an end-to-end test: a merchant that charges twice in a period, charges more than the cap, redirects the payment or collects a period it missed, a stranger that charges or deposits, and more. Each attack is a real transaction submitted to a local node, which refuses it, and the test checks what refused it and that the wallet did not change. Three of them can be sent against preprod with `just -f off-chain/Justfile attack <double|over|elsewhere>`.

[docs/security.md](docs/security.md) lists the attacks, the rule that stops each one, the tests and the known limitations.

## Tests

| Layer | Tests | What they cover |
|---|---|---|
| On-chain (Aiken) | 232 | `pull_permissions` and `owner_deposit`: every rule and every invariant, one case per test. 21 are property tests, which brings it to 2,311 checks |
| Off-chain, no network (Vitest) | 240 | The encoders against Aiken's bytes, the periods, every transaction of an account built in memory, with the compiled scripts run on each, and what the collector decides |
| End to end, on a local devnet (Yaci DevKit) | 38 | The happy path, the battery of attacks, the known limitations and the collector, as real transactions on a real node |
| Frontend (Vitest) | 373 | The app's operations on the same in-memory chain, the plan links, the steps of a subscription, the reading of a node's refusal, errors in plain words, and a check that no protocol word reaches the screen |

```bash
just build               # build the validators, the off-chain library and the web app
just test                # run all of the above; the end-to-end tests get a throwaway devnet
just verify-deployment   # check that the account on preprod is what this source builds
```

The end-to-end tests need [Yaci DevKit](https://devkit.yaci.xyz): `npm install -g @bloxbean/yaci-devkit` (Linux x64 or macOS arm64). Without it `just test` says that it skipped them, and still passes. `just verify-deployment` builds the validators, applies the parameters recorded in `deployments/preprod.json` and compares every script hash, policy and address with the recorded ones, which are the ones in the table above. It needs no network and no key.

The web app's whole flow also ran in a browser against preprod, with real transactions: [docs/design.md, section 13.6](docs/design.md#136-tests).

## Business model

The contract is open and free to use: there is no on-chain fee. The same model already runs on other chains, as Coinbase's Spend Permissions on Base and the Solana Foundation's Subscriptions & Allowances.

Our business is the hosted collector for merchants, a monthly subscription for what a merchant would otherwise run itself: charging when each period opens, retrying, the accounting, webhooks, and cutting access when a user revokes. More in [docs/design.md, section 6](docs/design.md#6-business-for-the-pitch).

The demo's collector is its first version: one merchant's plan on one account, named in a record, run by GitHub on a schedule. For any merchant it is the product we sell, and what comes next: a key of the collector's own as the permission's `puller`, with the merchant's address as the fixed `payee`, the merchant's customers found from its plan links, the accounting, webhooks, and telling the merchant when a user revokes.

## Built with, and third-party code

Not ours:

- **IOG's [ContractsLibrary](https://github.com/input-output-hk/contracts-library)** v0.2.0: the Smart Wallet and Settings validators, the Aiken withdrawal helpers our two validators are built on, and the MeshJS transaction parts. Used as published, not forked: `contracts-library-aiken` in `on-chain/aiken.toml` and `@contracts-library/meshjs` in the `package.json` files.
- **[cardano-init](https://github.com/input-output-hk/cardano-init)** generated the project scaffold, which is the first commit: the Justfiles, the `devnet/` component, `AGENTS.md` and `CLAUDE.md`, and in `off-chain/` the blueprint bundling and the environment and provider set-up of `src/node.ts`. Its example contract was removed.
- **[MeshJS](https://meshjs.dev)** (`@meshsdk/core` 2.0.1) builds, evaluates and signs the transactions. The **[Aiken standard library](https://github.com/aiken-lang/stdlib)** v4.0.0 is under the validators, and **[aiken-lang/fuzz](https://github.com/aiken-lang/fuzz)** v3.0.0 drives the property tests. **[Yaci DevKit](https://devkit.yaci.xyz)** runs the devnet.
- The workflows, [`ci.yml`](.github/workflows/ci.yml) and [`collector.yml`](.github/workflows/collector.yml), run on GitHub Actions with `actions/checkout`, `actions/setup-node`, `aiken-lang/setup-aiken` and `taiki-e/install-action`.
- The web app is built with **[Vite](https://vite.dev)**, **[React](https://react.dev)**, **[Tailwind CSS](https://tailwindcss.com)**, **[Lucide](https://lucide.dev)** (icons) and **[uqr](https://github.com/unjs/uqr)** (the QR codes, MIT), and set in **[Plus Jakarta Sans](https://github.com/tokotype/PlusJakartaSans)** (SIL Open Font License 1.1, served from the app itself). [frontend/README.md](frontend/README.md#third-party-code) lists every dependency with its licence.

Ours, written during the hackathon: the `pull_permissions` and `owner_deposit` validators (`on-chain/`), the OneSign off-chain library and its CLI (`off-chain/src/`), the tests of every layer, and the web app (`frontend/`).

## Team

**Team Sobrevivientes**

- Lorenzo Luna
- Santino Falco
- Santino Capdevila
- Lucas Lopez Pino

## License

[Apache-2.0](LICENSE), the licence of ContractsLibrary, MeshJS and the Aiken standard library. Copyright 2026 Team Sobrevivientes.
