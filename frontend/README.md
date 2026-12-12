# OneSign — web app

The browser side of OneSign: the wallet view of a user, the collector view of a
merchant, and a page that lists the attacks the contracts refuse. It reads
preprod through the off-chain library of this repository
([`../off-chain/src`](../off-chain/src)); it does not reimplement any rule of
the protocol. The specification is [`../docs/design.md`](../docs/design.md).

**Status.** Everything an account does can be done from the app, on preprod,
with a CIP-30 wallet: create an account, deposit, subscribe to a plan, charge
as the merchant, revoke, pay someone, and send three attacks that the node
refuses. Each is a real transaction, built by the off-chain library and signed
in the person's wallet. What the screen shows is always read from the chain:
after a transaction it says "Confirming…" with the hash until the transaction
is in a block, and only then reads the account again.

## Run it

From the root of the repository:

```bash
cp frontend/.env.example frontend/.env    # then set VITE_PROVIDER_API_KEY
just frontend                             # http://localhost:5173
```

`just frontend` installs the dependencies when they are missing, says how to
make `frontend/.env` when it is not there, builds the validators when
`blueprint/plutus.json` is missing (that needs [Aiken](https://aiken-lang.org)),
and starts the development server. It needs Node 22 or later. Without a key
the app starts and asks for one; without the blueprint it starts and says that
the validators are missing.

| Command, in `frontend/` | What it does |
|---|---|
| `npm run dev` | Development server, with the `/playground` page |
| `npm test` | Unit tests (Vitest) |
| `npm run typecheck` | TypeScript, strict, over the app and the off-chain sources it imports |
| `npm run build` | Type-check, then a production build in `dist/` |
| `just e2e-preprod` | The whole flow in a headless Chrome, with real transactions on preprod (see [Tests](#tests)) |

### Configuration

`.env` is ignored by git; `.env.example` lists the two variables.

| Variable | Value |
|---|---|
| `VITE_PROVIDER` | `demeter` (default) or `blockfrost` |
| `VITE_PROVIDER_API_KEY` | A Demeter API key for preprod, or a Blockfrost project id that starts with `preprod` |

Vite inlines both into the bundle, where anyone who opens the page can read
them: use a key of a test network, never a mainnet key. `.env.example` says
where each provider gives its key. For a production deployment, put a backend
proxy in front of the provider so the API key stays on the server instead of
entering the client bundle.

### The wallet

CIP-30 wallets on preprod. The E2E suite (`e2e-preprod`) verifies the full flow
against an in-process CIP-30 provider backed by MeshJS; in browser sessions,
single-address and multi-address HD wallets are supported by collecting payment
key hashes across `getChangeAddress()`, `getUsedAddresses()`, and
`getUnusedAddresses()` (browser extension UIs such as Lace and Eternl were not
driven by automated tests). The app reads its addresses, its balance and its
network, and asks it for one thing more, a signature per transaction (`signTx`).
A signed transaction is submitted through the app's provider, not through the
wallet. A wallet on mainnet is told to switch: every button that would send
something is disabled and says "Switch your wallet to Preprod". CIP-30 does not
tell preprod from preview: a wallet with nothing on preprod is asked to check
its network.

### Accounts

An account is defined by six public values (`AccountParams` in the off-chain
library). A browser that has kept none starts with the demo account, the one
deployed on preprod and recorded in `deployments/preprod.json`. An account
made in the app is kept as it is made, and another one can be pasted in, as
the JSON the development CLI keeps in `off-chain/account.json` or as a whole
deployment record. The scripts and addresses are always derived again from
the parameters and the blueprint, and a record whose wallet address does not
match is refused. Accounts are kept in the browser's local storage; no key is
ever stored.

## The views

- **My wallet** (`/`). Without an account: what OneSign is, and the way to get
  one. With one: the account panel with the balance, the permissions (each with a
  countdown to its next chargeable period, from the library's `pullWindow`),
  a pending change of members, the demo plans, the history and a strip of the
  periods since the plan started, 24 at most: charged, lost or in course. A
  period that went by uncharged is lost to the merchant, and the strip says so.
  - **Create account**: two transactions. The second is built only once the
    first is in a block, since some wallets do not sign over outputs they have
    not seen confirmed. An account left between the two is picked up again.
  - **Deposit** and **Pay someone**: a dialog each, for the amount and where
    it goes.
  - **Subscribe**: a stepper of three transactions and a wait (add the
    permission, propose the merchant as a member, wait for the account's
    delay, apply). Period 0 of the plan starts at the first edge of a period
    after now, the delay and three minutes, so that it is still whole when the
    merchant can first charge. Where a subscription stands is read from the
    chain: close the tab halfway, and the stepper goes on from there.
  - **Revoke**: the permission dies with the first transaction ("Revoked. The
    merchant can no longer charge."); two more take the merchant out of the
    account's members.
- **Merchant** (`/merchant`). The merchant picks a customer's Smart Wallet and
  sees its own permission and the charges made. **Charge** sends the charge of
  the current period, and where it stands is said next to the button, with its
  hash; when it cannot be made the button is disabled and says why, in the
  builder's own terms: already charged, not started, too little of the period
  left, not a member yet, no balance. A merchant whose permission was revoked
  is told so, with the transaction that did it.
- **Security** (`/security`). The fact first: how many attacks were tried
  and how many the node refused. Then **Try to cheat**, and under it the
  attacks of [`../docs/security.md`](../docs/security.md) as a table: the
  attempt, the rule that closes it and what refused it. Try to cheat: with the
  merchant's wallet connected, three buttons that each send a real attack to
  preprod (charge twice in a period, charge more than the permission, charge
  another address). The transaction is built without running its scripts, so
  that the node has to refuse it; the page shows who refused it, the node's
  own words, and that the account's balance did not change.
- **Playground** (`/playground`, development builds only, reached by its
  address: nothing in the app links to it). Every component in every state,
  with sample data.

The interface is in Spanish by default and in English (`src/i18n`), and has a
light and a dark theme; both switches are at the foot of the sidebar.

### How it looks

Taken on preprod on 11 December 2026: the first six and the charge after a
revocation by the browser test while it ran, the rest from the app as it opens.

| | |
|---|---|
| ![The merchant's view: a permission that can be charged now](../docs/screenshots/merchant.webp) The merchant's view: a period that can be charged | ![A charge being confirmed, with its hash](../docs/screenshots/charge-confirming.webp) "Confirming…", with the hash, until the charge is in a block |
| ![The stepper of a subscription, waiting for the delay](../docs/screenshots/subscribe-stepper.webp) Subscribing: two steps done, the delay counting down | ![The revocation: the permission is gone after the first transaction](../docs/screenshots/revoke.webp) Revoking: the permission dies with the first transaction |
| ![Three attacks refused by the node](../docs/screenshots/security-cheat.webp) Try to cheat: three attacks sent to preprod, each refused by `pull_permissions` | ![The wallet view after the whole flow](../docs/screenshots/wallet-after.webp) An account after the whole flow of the browser test |
| ![The wallet view with the demo account](../docs/screenshots/wallet.webp) My wallet, with the demo account | ![The same view in English](../docs/screenshots/wallet-en.webp) The same, in English |
| ![The wallet view without an account](../docs/screenshots/wallet-no-account.webp) Without an account | ![The wallet view on a phone](../docs/screenshots/wallet-mobile.webp) On a phone |

| ![The merchant after the revocation: the button cannot be pressed, and says why](../docs/screenshots/charge-after-revoke.webp) After the revocation: the merchant's button is off, with the reason | ![The wallet view in the dark theme](../docs/screenshots/wallet-dark.webp) The dark theme |

The whole security view is in [`docs/screenshots/security.webp`](../docs/screenshots/security.webp).

## How it is put together

```
src/
  config/      the network, the demo plans, the attacks of the security view
  lib/         the provider, the CIP-30 wallet, the adapter over the off-chain
               library, sending a transaction (tx), every operation (actions),
               where a flow of several transactions stands (flows), reading a
               node's refusal, the history, formatting, errors in plain words
  hooks/       reading an account and its history, the wallet, the chain's
               clock, and running one transaction at a time (useTx)
  ui/          the design tokens and the small pieces built from them
  components/  the shell and the three views
  i18n/        every word of the interface, in Spanish and in English
  dev/         sample data and the playground
e2e/           the browser test against preprod
```

- **The off-chain library is imported as source**, through the `@off-chain`
  alias (`vite.config.ts`, `tsconfig.json`). Only its browser-safe modules are
  used; `node.ts`, `wallets.ts` and `cli.ts` need Node and are never imported.
- **The blueprint is read from `../blueprint/plutus.json`** by a small Vite
  plugin, which serves it as the module the library expects. A missing
  blueprint becomes `null`, not a build failure.
- **Money is never made up.** Balances, permissions and history are read from
  the chain. The sample data of `src/dev/fixtures.ts` is used by the tests and
  by the playground, which a production build leaves out;
  `src/dev/isolation.test.ts` checks that no view imports it.
- **Reading is polled.** An account is read again every 20 seconds, and as
  soon as a transaction of the page is confirmed (`useAccount`); its history
  only when its UTxO changes (`useHistory`).
- **A transaction is sent in four steps** (`lib/tx.ts`). The payer is the
  connected wallet, its UTxOs read on the chain; the wallet signs; the
  provider submits, so that a refusal comes back in the node's own words; and
  the transaction is looked for until it is in a block and indexed, for five
  minutes at most. One operation runs at a time (`useTx`), and a toast says
  where it stands.
- **Errors are said in plain words** (`lib/errors.ts`): what the off-chain
  library refuses, what the node refuses (the script or the ledger rule, read
  by `lib/refusal.ts`), and what the wallet answers. A signature that the
  person declines is "You cancelled the signature", and nothing more.

## Tests

- **Unit tests** (`npm test`, which `just test` at the root runs too): the
  start of a plan, the step a subscription or a revocation stands at, the
  reading of a node's refusal and of a wallet's errors, the wait for a
  confirmation, the periods of the strip, the history, the formats, both
  dictionaries and the contrast of both themes.
- **The operations on a chain in memory** (`src/lib/actions.test.ts`, part of
  the unit tests): creating an account, depositing, subscribing, charging,
  revoking and paying run against the off-chain library's in-memory chain,
  with the compiled scripts evaluated on every transaction, and a flow cut
  short goes on from where it was. The three attacks are refused there by
  `pull_permissions`, each differing from a charge that passes in one thing.
- **The browser test on preprod** (`just e2e-preprod`, not part of `test`):
  the app in a headless Chrome, with real transactions. A CIP-30 provider
  injected by the test stands in for a wallet extension; it signs with the
  test wallets of `../off-chain/.env`, whose mnemonics stay in the test's own
  process. [`../docs/DEVELOPMENT.md`](../docs/DEVELOPMENT.md#frontend-vite--react)
  says what it needs.

## Design system

A ledger, not a showcase: flat panels on a pale canvas, one brand colour
(Cardano blue, `#0033AD`), numbers set large in tabular figures, and technical
text folded under "Technical detail". Green, amber and red say how something
stands and nothing else. There is a light and a dark theme over the same
tokens. The tokens are theme variables in `src/index.css`, the recipes built
from them are in `src/ui/tokens.ts`, and `src/ui/contrast.test.ts` computes
the WCAG contrast of both palettes. The whole of it is described in
[`../docs/design-system.md`](../docs/design-system.md).

## Third-party code

| What | Used for | License |
|---|---|---|
| [React](https://react.dev) 19 | The interface | MIT |
| [Vite](https://vite.dev) 8, [Vitest](https://vitest.dev) 5, [TypeScript](https://www.typescriptlang.org) 7 | Build, tests, types | MIT, MIT, Apache-2.0 |
| [Tailwind CSS](https://tailwindcss.com) 4 | Styles | MIT |
| [MeshJS](https://meshjs.dev) (`@meshsdk/core` 2.0.1) | The provider, the CIP-30 wallet (`BrowserWallet`), and everything the off-chain library builds on | Apache-2.0 |
| [ContractsLibrary](https://github.com/input-output-hk/contracts-library) (`@contracts-library/meshjs` 0.2.0) | The Smart Wallet and Settings the off-chain library uses | Apache-2.0 |
| [Lucide](https://lucide.dev) | Icons | ISC |
| [IBM Plex Sans](https://github.com/IBM/plex) (via Fontsource) | The typeface, bundled with the app | OFL-1.1 |
| [vite-plugin-node-polyfills](https://github.com/davidmyersdev/vite-plugin-node-polyfills) | `buffer`, `crypto`, `events`, `process`, `stream` and `util` for MeshJS in the browser | MIT |
| [Puppeteer](https://pptr.dev) (`puppeteer-core`) | Driving Chrome in the browser test; not part of the app | Apache-2.0 |

No logo or trademark of a third party is used: merchants are shown by the
initials of generic plan names, and wallets by their names. OneSign's own mark
was drawn for this project (`src/ui/Logo.tsx`).
