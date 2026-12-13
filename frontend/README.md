# OneSign — web app

The browser side of OneSign, for someone who has never used crypto: subscribe
from a merchant's link, see what each one charges, cancel with one button, and,
as a merchant, create a plan, share it and charge. It reads preprod through the
off-chain library of this repository ([`../off-chain/src`](../off-chain/src));
it does not reimplement any rule of the protocol. The specification is
[`../docs/design.md`](../docs/design.md).

**Status.** Everything an account does can be done from the app, on preprod,
with a CIP-30 wallet: create an account, add money, subscribe from a link,
cancel, send to someone, close the account, and, as a merchant, create plans
and charge customers. Each is a real transaction, built by the off-chain library
and signed in the person's wallet. What the screen shows is always read from
the chain: after a transaction it waits until the transaction is in a block,
and only then reads the account again.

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
| `npm run build` | Type-check, then a production build in `dist/`, with its Content Security Policy |
| `just build-public` | A production build for serving to the public: it refuses to build while a provider key is set, since Vite would write it into the page (OS-05) |
| `just e2e-preprod` | The whole flow in a headless Chrome, with real transactions on preprod (see [Tests](#tests)) |
| `just e2e-ui` | The splash, the sidebar, the changes of tab, the phone's pill, the activity sheet and the slide to confirm in a headless Chrome, against a development server it starts itself; then a pretend wallet with no account (`e2e/own-wallet.mjs`), which starts at zero, is sent to the faucet, follows a change of wallet and moves on once its test ADA is there; no real wallet and no transaction |
| `node e2e/screenshots.mjs` | The screenshots of `docs/screenshots`, from a running development server; it signs nothing. `--only <name>` takes some of them; `--motion` records instead the GIF of the home's motion on a phone (it needs ffmpeg) |
| `node scripts/icons.mjs` | The app's icons and its social preview image, drawn from the logo |

### Configuration

`.env` is ignored by git; `.env.example` lists the two variables.

| Variable | Value |
|---|---|
| `VITE_PROVIDER` | `demeter` (default), `blockfrost`, or `proxy` (the hosted app: no key, see below) |
| `VITE_PROVIDER_API_KEY` | A Demeter API key for preprod, or a Blockfrost project id that starts with `preprod`; none with `proxy` |

Vite inlines both into the bundle, where anyone who opens the page can read
them: use a key of a test network, never a mainnet key, and use
`just build-public` for anything served to others. The hosted app keeps the key
on the server instead (next section).

### Publishing

The app is published on Cloudflare Pages at <https://onesign.pages.dev>, from
the root of the repository:

```bash
just deploy-web            # the project `onesign`; `just deploy-web other` for another
```

It builds the validators (the blueprint is not in git), builds the app with
`VITE_PROVIDER=proxy` and a blank key, stops if `dist/` holds a Demeter key or
the key of `.env.local`, or if its policy lets the page reach another host,
and deploys `dist/` with the Pages Function of `functions/api/chain/`. The page
reads `/api/chain/<path>` on its own origin; the function
(`server/chainProxy.ts`) forwards only the paths the app uses to Demeter, with
the key the project holds as the secret `DEMETER_API_KEY`, and answers 404 to
anything else (deviation D9 of `docs/design.md`). The build also writes
`dist/_headers`: the Content Security Policy as an HTTP header, with
`frame-ancestors 'none'`.

The project's owner does three things once, in their own terminal, with
`npx wrangler@4.173.1`: `login`, `pages project create onesign
--production-branch master`, and `pages secret put DEMETER_API_KEY
--project-name onesign`, which asks for the key, so that it is in no file and
in no shell history. A secret applies to the deployments made after it is set.

### The wallet

CIP-30 wallets on preprod. Without one, the app links to Lace and Eternl. A
wallet on another network is told "Tu wallet está en otra red. Cambiala a
Preprod", and every button that would send something is disabled and says
why. The app reads the wallet's addresses, balance and network, and asks it
for one thing more, a confirmation per transaction (`signTx`); the signed
transaction is submitted through the app's provider. Single-address and
multi-address HD wallets are supported by collecting payment key hashes across
`getChangeAddress()`, `getUsedAddresses()` and `getUnusedAddresses()`. The
browser tests drive an injected CIP-30 provider backed by MeshJS; the
extensions' own interfaces (Lace, Eternl) were not driven by automated tests.

### Accounts

An account is defined by six public values (`AccountParams` in the off-chain
library). With no wallet connected the app shows the demo account, the one
deployed on preprod and recorded in `deployments/preprod.json`, marked as the
sample account. A connected wallet sees its own account, and a wallet with
none here starts at zero: no balance, subscriptions, movements or customers of
the demo, and the onboarding in place on the home page. "See the sample
account" shows the demo's for as long as the person wants, with "Back to my
account"; a change of wallet in the extension moves the view, without a
reload (`src/lib/myAccount.ts`, `chooseRecord`). Accounts are kept in the browser's
local storage; no key is ever stored. The onboarding has the person save a copy
of the account as a file ("Guardá esta copia: sin ella no podés manejar tu
cuenta desde otro navegador."), and the account menu exports and imports it,
asking before it replaces one that is already there (OS-04). The scripts and
addresses are always derived again from the parameters and the blueprint, and
a copy whose wallet address does not match is refused.

## The pages

Mobile first: bottom tabs on a phone, a top bar on a desktop, where the content
is a centred column of 1100 px. Four tabs:

- **Inicio** (`/`). Someone without an account first sees the promise,
  "Suscripciones que nunca te cobran de más. Cancelás cuando quieras.", and
  "Empezar". Then the account as a leather wallet in Cardano blue: its balance
  ("Saldo disponible", which can be hidden, and stays hidden), "Cargar saldo",
  "Enviar", and the running subscriptions peeking out of it as cards, three at
  most and then "+N"; with none, a dashed card "Sumá tu primera suscripción".
  A card opens its subscription. Under it: Suscribirme (paste a link),
  Actividad and Mi negocio, what was paid this month, the next charge, and
  "¿En qué se va tu plata?", what each merchant took.
- **Suscripciones** (`/subscriptions`). One card per subscription: the
  merchant's initial, the price, a bar to the next charge, the next charge,
  what was paid in total and since when, "Cancelar suscripción" (one
  confirmation), and "Más detalles", where the technical words live.
- **Actividad** (`/activity`). Every movement of the account with a human date
  ("hoy 14:05") and a signed amount; its detail has the link to the explorer.
- **Mi negocio** (`/business`). "Mis planes": a plan is a name, a price and a
  frequency (every minute or five minutes for the demo, a day, a week, a
  month); creating it gives a link and a QR code to share. "Mis clientes": each
  customer with the plan it is on, its status, what was charged in total and
  "Cobrar ahora", disabled with the reason when no charge can be made. A
  customer is matched to a plan by every term at once (price, frequency,
  token, destination); one that matches none is "Este cliente no está en
  ninguno de tus planes" and cannot be charged (OS-02, OS-23). A merchant learns
  of a customer from the link the app gives the customer when it subscribes,
  or by itself when both used the same browser.

Two more pages are reached from links:

- **The link of a plan** (`/subscribe?plan=…`): the merchant, "$20 por mes",
  "Nunca te va a cobrar más que esto", "Cancelás cuando quieras, desde la
  app", and one button, "Suscribirme", which says how many confirmations it
  will ask for and counts them ("1 de 3"). Without an account the onboarding
  opens in place and comes back to the subscription.
- **Empezar** (`/start`): the onboarding alone. Three steps with a progress
  bar: connect the wallet, create the account (two confirmations), add money
  (it gets test money first when the wallet has none, in the same click). A
  wallet with less than 10 test ADA is first asked for some, which creating an
  account takes: its address to copy, and Cardano's faucet, where it chooses
  Preprod. The wallet is read again every few seconds, and the step gives way
  to creating the account once the ADA is there. A wallet on mainnet is asked
  to switch to Preprod.

Always on top: "Red de prueba: el dinero no es real" and "Conseguir saldo de
prueba", which mints 100 tTEST to the wallet (preprod only, under a native
policy with no conditions). The **Playground** (`/playground`, development
builds only, linked from nowhere) shows the pieces in every state, the wallet
with 0, 2 and 5 cards among them.

The interface is in English by default and in Spanish (`src/i18n`), with no
protocol word outside "Más detalles" and the developer's setup screen
(`src/i18n/copy.test.ts` fails on any). Dark is the default theme; the light
one is a switch away.

### How it looks

Taken from the development server on preprod on 13 December 2026, with
`node e2e/screenshots.mjs`. Every view is also in the light theme and at
desktop width in [`../docs/screenshots`](../docs/screenshots).

| | | |
|---|---|---|
| ![Inicio: the balance in a leather wallet, a subscription peeking out, what the subscriptions cost](../docs/screenshots/home-dark-375.webp) Inicio | ![Suscripciones: a card with the bar to the next charge](../docs/screenshots/subscriptions-dark-375.webp) Suscripciones | ![The link of a plan: the price, the promise, the slide to confirm](../docs/screenshots/subscribe-dark-375.webp) The link of a plan |
| ![Mi negocio: plans and customers](../docs/screenshots/business-dark-375.webp) Mi negocio | ![The onboarding: three steps](../docs/screenshots/onboarding-dark-375.webp) The onboarding | ![Inicio in the light theme](../docs/screenshots/home-light-375.webp) The light theme |
| ![The activity, opened over the screen as a light sheet](../docs/screenshots/activity-sheet-dark-375.webp) The activity sheet | ![Enviar: the amount set large, with its keypad, and the slide to confirm](../docs/screenshots/send-dark-375.webp) Enviar | ![The home's motion: the activity sheet, a card flying to its subscription, Enviar with its keypad](../docs/screenshots/motion-375.gif) In motion |

On a desktop, the sidebar of glass, at rest and open:

![Inicio on a desktop, the sidebar at rest](../docs/screenshots/sidebar-closed-dark.webp)

![Inicio on a desktop, the sidebar open over the content](../docs/screenshots/sidebar-open-dark.webp)

## How it is put together

```
src/
  config/      the network (tUSDM, tTEST, the faucet), the demo plans
  lib/         the provider, the CIP-30 wallet, the adapter over the off-chain
               library, sending a transaction (tx), every operation (actions),
               where a flow of several transactions stands (flows), the links
               of plans and customers (planLink), a merchant's plans and
               customers (business), subscriptions as the person sees them,
               the account's backup, reading a node's refusal, the history,
               errors in plain words
  hooks/       reading an account and its history, the wallet, the chain's
               clock, the account on screen (useMyAccount), formatting money
               and dates, and running one transaction at a time (useTx)
  ui/          the design tokens and the small pieces built from them
  components/  app/ (the shell, the dialogs, the onboarding), home/ (the
               leather wallet), pages/ (one per route)
  i18n/        every word of the interface, in Spanish and in English
  dev/         sample data and the playground
e2e/           the browser test against preprod, and the screenshots
scripts/       the icons and the social preview
public/        the font, the icons, the manifest
```

- **The off-chain library is imported as source**, through the `@off-chain`
  alias (`vite.config.ts`, `tsconfig.json`). Only its browser-safe modules are
  used; `node.ts`, `wallets.ts` and `cli.ts` need Node and are never imported.
- **The blueprint is read from `../blueprint/plutus.json`** by a small Vite
  plugin, which serves it as the module the library expects. A missing
  blueprint becomes `null`, not a build failure.
- **A plan's link carries the plan**, as base64url JSON in `?plan=`: no server
  keeps it. It is checked (`planProblem`) before it is shown, and the
  subscription it makes is the plan, term for term. Only tUSDM and tTEST,
  the tokens the network configuration names, are money (OS-03); any other is
  "token desconocido".
- **A charge says what was sold.** `charge` passes the plan's terms to the
  off-chain `buildPull`, which refuses with `TERMS_MISMATCH` before anything is
  built when the permission on chain is not that plan (OS-02).
- **Sending refuses what would be lost**: a OneSign account ("Esa es una cuenta
  OneSign. Para cargarle saldo, el dueño usa Cargar saldo.") and any script
  address (OS-01).
- **Money is never made up.** Balances, subscriptions and history are read
  from the chain. The sample data of `src/dev/fixtures.ts` is used by the
  tests and by the playground, which a production build leaves out;
  `src/dev/isolation.test.ts` checks that no page imports it.
- **Errors say what happened and what to do** (`lib/errors.ts`), with a
  button when there is something to do: add money, get test money, try again,
  connect the wallet. A confirmation the person declines is "Cancelaste la
  confirmación", and nothing more.

## Tests

- **Unit tests** (`npm test`, which `just test` at the root runs too): the
  start of a plan, the step a subscription or a cancellation stands at, the
  reading of a node's refusal and of a wallet's errors, the wait for a
  confirmation, the history, the formats, both dictionaries and the words they
  must not use, the contrast of both themes, the Content Security Policy of the
  build, and what the app's own code never does (`src/dev/audit_isolation.test.ts`).
- **The operations on a chain in memory** (`src/lib/actions.test.ts` and
  `audit_actions.test.ts`): creating an account, depositing, subscribing,
  charging, cancelling and paying run against the off-chain library's
  in-memory chain, with the compiled scripts evaluated on every transaction,
  and a flow cut short goes on from where it was. A charge whose terms are not
  the plan's is refused before anything is built.
- **The browser checks of the interface** (`just e2e-ui`, not part of
  `test`, which needs no browser): in a headless Chrome, against a development
  server the script starts itself, with no wallet and no transaction. The
  splash shows the mark from the first paint and fades once the app is drawn,
  without fading for whoever asks for less motion; the
  sidebar opens with the keyboard's focus and closes with Escape, and opens
  for a mouse that rests on it; a change of tab moves only the page that comes
  in, with no picture drawn over the sidebar, and within a phone's width; a
  phone has the floating pill, and its activity sheet opens over the whole
  screen and closes with Escape; on the
  playground, the slider confirms with Enter, does not confirm when let go
  early, comes back after a failure, and offers a visible "Confirmar" to the
  keyboard.
- **The browser test on preprod** (`just e2e-preprod`, not part of `test`):
  the app in a headless Chrome, with real transactions. A CIP-30 provider
  injected by the test stands in for a wallet extension; it signs with the
  test wallets of `../off-chain/.env`, whose mnemonics stay in the test's own
  process. [`../docs/DEVELOPMENT.md`](../docs/DEVELOPMENT.md#frontend-vite--react)
  says what it needs.

## Design system

Dark by default, one gradient from Cardano blue (`#0033AD`) to pink
(`#BE185D`), numbers set large in tabular figures, and the account as a
leather wallet drawn in CSS. Green, amber and red say how something stands and
nothing else. Motion follows the hand (a sheet under the finger, a card that
flies to its subscription, digits that roll, a slide to confirm and a circle
that grows from where it was let go), moves only `transform`, `opacity` and
`clip-path`, and stops for whoever asks for less.
The tokens are theme variables in `src/index.css`, the recipes built from them
are in `src/ui/tokens.ts`, and `src/ui/contrast.test.ts` computes the WCAG
contrast of both palettes. The whole of it is described in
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
| [uqr](https://github.com/unjs/uqr) 0.1.3 | The QR code of a plan's link | MIT |
| [Plus Jakarta Sans](https://github.com/tokotype/PlusJakartaSans) | The typeface, served from `public/fonts` (`OFL.txt` beside it) | OFL-1.1 |
| [vite-plugin-node-polyfills](https://github.com/davidmyersdev/vite-plugin-node-polyfills) | `buffer`, `crypto`, `events`, `process`, `stream` and `util` for MeshJS in the browser | MIT |
| [Puppeteer](https://pptr.dev) (`puppeteer-core`) | Driving Chrome in the browser test, the screenshots and the icons; not part of the app | Apache-2.0 |

No logo or trademark of a third party is used: merchants are shown by the
initials of their plan's name, and wallets by their names. OneSign's own mark
was drawn for this project (`src/ui/Logo.tsx`).
