# OneSign — web app

The browser side of OneSign: the wallet view of a user, the collector view of a
merchant, and a page that lists the attacks the contracts refuse. It reads
preprod through the off-chain library of this repository
([`../off-chain/src`](../off-chain/src)); it does not reimplement any rule of
the protocol. The specification is [`../docs/design.md`](../docs/design.md).

**Status.** The app reads: an account's balance, its permissions, its pending
change of members and its history all come from the chain, and a CIP-30 wallet
can be connected to read its address and its balance. It does not sign or
submit anything yet. Every button that would send a transaction (create an
account, deposit, pay, subscribe, apply, revoke, charge) is disabled and says
so.

## Run it

Needs Node 22 or later, and the on-chain blueprint, which `just build` at the
root of the repository writes to `blueprint/plutus.json`. Without the blueprint
the app starts and says that the validators are missing.

```bash
cd frontend
cp .env.example .env    # then set VITE_PROVIDER_API_KEY
npm install
npm run dev             # http://localhost:5173
```

| Command | What it does |
|---|---|
| `npm run dev` | Development server, with the `/playground` page |
| `npm test` | Unit tests (Vitest) |
| `npm run typecheck` | TypeScript, strict, over the app and the off-chain sources it imports |
| `npm run build` | Type-check, then a production build in `dist/` |

### Configuration

`.env` is ignored by git; `.env.example` lists the two variables.

| Variable | Value |
|---|---|
| `VITE_PROVIDER` | `demeter` (default) or `blockfrost` |
| `VITE_PROVIDER_API_KEY` | A Demeter API key for preprod, or a Blockfrost project id that starts with `preprod` |

Vite inlines both into the bundle: use a key of a test network.

### Loading an account

An account is defined by six public values (`AccountParams` in the off-chain
library). The wallet view has a field where they are pasted, as the JSON the
development CLI keeps in `off-chain/account.json` or as a whole deployment
record. The scripts and addresses are derived again from the parameters and
the blueprint, and a record whose wallet address does not match is refused.
Accounts are kept in the browser's local storage; no key is ever stored.

## The views

- **My wallet** (`/`). Without an account: what OneSign is, and the way to get
  one. With one: the account card, the balance, the permissions (each with a
  countdown to its next chargeable period, from the library's `pullWindow`),
  a pending change of members, the demo plans, the history and a chart of what
  was charged per period against the permission's limit.
- **Merchant** (`/merchant`). The merchant picks a customer's Smart Wallet and
  sees its own permission, whether the current period can be charged, the
  reason when it cannot, and the charges made.
- **Security** (`/security`). The attacks of
  [`../docs/security.md`](../docs/security.md) as cards: the attempt, the rule
  that closes it and what refused it.
- **Playground** (`/playground`, development builds only). Every component in
  every state, with sample data.

The interface is in Spanish by default and in English; the toggle is in the
header (`src/i18n`).

## How it is put together

```
src/
  config/      the network, the demo plans, the attacks of the security view
  lib/         the provider, the CIP-30 wallet, the adapter over the off-chain
               library, the history, formatting, errors in plain words
  hooks/       reading an account and its history, the wallet, the chain's clock
  ui/          the design tokens and the small pieces built from them
  components/  the shell and the three views
  i18n/        every word of the interface, in Spanish and in English
  dev/         sample data and the playground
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
- **Reading is polled.** An account is read again every 20 seconds
  (`useAccount`); its history only when its UTxO changes (`useHistory`).

## Design system

Liquid Glass with 3D reliefs, in `src/ui/tokens.ts`: translucent cards with a
bright bevel, buttons lit from above that sink a pixel when pressed. Blue
(`#0033AD`) is the brand and the main action; pink (`#EC4899`) marks what is
alive (active, charged, live); what was revoked or refused is dark with a red
edge; solid red is kept for real errors. `src/ui/contrast.test.ts` computes the
WCAG contrast of the palette: white on the pink passes AA for large text only,
which is why the pink button has no small size.

## Third-party code

| What | Used for | License |
|---|---|---|
| [React](https://react.dev) 19 | The interface | MIT |
| [Vite](https://vite.dev) 8, [Vitest](https://vitest.dev) 5, [TypeScript](https://www.typescriptlang.org) 7 | Build, tests, types | MIT, MIT, Apache-2.0 |
| [Tailwind CSS](https://tailwindcss.com) 4 | Styles | MIT |
| [MeshJS](https://meshjs.dev) (`@meshsdk/core` 2.0.1) | The provider, the CIP-30 wallet (`BrowserWallet`), and everything the off-chain library builds on | Apache-2.0 |
| [ContractsLibrary](https://github.com/input-output-hk/contracts-library) (`@contracts-library/meshjs` 0.2.0) | The Smart Wallet and Settings the off-chain library uses | Apache-2.0 |
| [Recharts](https://recharts.org) 3 | The chart of charges | MIT |
| [Lucide](https://lucide.dev) | Icons | ISC |
| [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) (via Fontsource) | The typeface, bundled with the app | OFL-1.1 |
| [vite-plugin-node-polyfills](https://github.com/davidmyersdev/vite-plugin-node-polyfills) | `buffer`, `crypto`, `events`, `process`, `stream` and `util` for MeshJS in the browser | MIT |

No logo or trademark of a third party is used: merchants are shown by the
initials of generic plan names, and wallets by their names.
