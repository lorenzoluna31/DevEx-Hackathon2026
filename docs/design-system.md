# OneSign — design system

How the web app looks, and why. The values are in
[`frontend/src/index.css`](../frontend/src/index.css) (theme variables) and
the recipes built from them in
[`frontend/src/ui/tokens.ts`](../frontend/src/ui/tokens.ts); the pieces are in
`frontend/src/ui/`, the leather wallet in `frontend/src/components/home/`. In
a development build, `/playground` shows the pieces in every state, with
sample data.

## Direction

OneSign is for someone who has never used crypto. They should understand what
it is in five seconds, and subscribe, charge or cancel without reading one
technical word.

- **Say it as a person would.** "Saldo disponible", "Cargar saldo",
  "Cancelar suscripción", "Cobrar ahora". The words of the protocol (key
  hashes, addresses, a node's own words) are folded under "Más detalles" and
  nowhere else; `frontend/src/i18n/copy.test.ts` fails on any of them outside
  it. Every error says what happened and what to do, with a button when there
  is something to do.
- **The account is a wallet.** The balance sits on the front of a leather
  wallet in Cardano blue, and the subscriptions peek out of it as cards: the
  one thing on screen with a texture, so it reads as the person's own.
- **Numbers lead.** A balance and a price are the largest things on their
  panel, in tabular figures, so they do not jump as they change.
- **One gradient**, Cardano blue `#0033AD` to pink `#BE185D`, for the mark,
  the hero and the bars that run to the next charge. Blue alone marks the main
  action. Green, amber and red say how something stands and nothing else.
- **Dark by default.** The light theme is the same tokens, one switch away.
- **Motion answers an action** (a dialog opening, a toast, a card sliding into
  the wallet, a balance counting to its new value) and lasts 150 to 250 ms.
  Whoever asks for less motion (`prefers-reduced-motion`) gets none.

## Colour

Semantic names, each with a light and a dark value. Tailwind turns every
`--color-*` variable into utilities (`bg-surface`, `text-ink-2`,
`border-line`).

| Token | Light | Dark | Used for |
|---|---|---|---|
| `canvas` | `#F3F5FB` | `#080B14` | The page |
| `surface` | `#FFFFFF` | `#111726` | Panels, dialogs, the top bar's controls |
| `sunken` | `#F1F3F9` | `#171E30` | Wells inside a panel |
| `line` / `line-strong` | `#E3E7F0` / `#C9D0DE` | `#232C42` / `#35415E` | Hairlines, the edge of a secondary button |
| `line-control` | `#7F8B9D` | `#6F7F9E` | The edge of a field: at least 3:1 against its ground |
| `ink` / `ink-2` / `ink-3` | `#0B1020` / `#3B4558` / `#5A6478` | `#F2F5FB` / `#BAC3D6` / `#8E99B2` | Text in three strengths |
| `brand` | `#0033AD` | `#0033AD` | Fills with white on them: the main action |
| `brand-ink` | `#0033AD` | `#9DB8FF` | The brand read on a surface: links, the open tab, the focus ring |
| `accent` / `accent-ink` | `#BE185D` / `#BE185D` | `#BE185D` / `#F9A8D4` | The pink end of the gradient, and the second line of the promise |
| `ok` | `#0A6A3B` | `#5FD39A` | It went well or is live: charged, ready to charge |
| `warn` | `#87490A` | `#F5C561` | It waits, or it is a test: the testnet band, a backup to save |
| `bad` | `#B42318` | `#FF8F85` | It failed, or takes something away: cancelling |
| `off` / `off-ink` | `#E9EDF2` / `#6B7888` | `#1B2438` / `#7E8AA3` | A control that cannot be used |

Each state colour has a `-soft` tint and a `-line` edge for notices, and an
`-on-dark` shade for toasts. The cards in the wallet take one of a few
gradients, chosen from the merchant's key so that a merchant keeps its colour
(`components/home/walletColors.ts`, whose test checks the contrast of each).

Every pair of text and ground above meets WCAG 2.2 AA (4.5:1), and every mark
that carries meaning meets 3:1, in both themes.
[`frontend/src/ui/contrast.test.ts`](../frontend/src/ui/contrast.test.ts)
computes them, and checks that `tokens.ts` and `index.css` hold the same
values. A state is never told by colour alone: a status is a dot and a word.

**Themes.** Dark is the default. The light theme redefines nothing but the
variables; the choice is kept in the browser (`onesign.theme`), and an inline
script in `index.html` applies it before the first paint.

## Type

One family, **Plus Jakarta Sans** (variable, Latin subset, served from
`frontend/public/fonts` and preloaded; SIL Open Font License, `OFL.txt` beside
it). Identifiers use the system's monospaced face, and only under "Más
detalles".

| Token | Size / leading | Used for |
|---|---|---|
| `text-display` | 48 px / 1, bold | The balance, the price of a plan |
| `text-figure` | 28 px / 1.15, bold | A summary figure: paid this month, the next charge |
| `text-title` | 28 px / 1.2, bold | The title of a page |
| `text-heading` | 18 px / 1.35, bold | The title of a section or a card |
| `text-body` | 15 px / 1.55 | Running text, controls |
| `text-small` | 13 px / 1.45 | Labels, hints, metadata |
| `text-caption` | 12 px / 1.4 | The smallest: a kicker, an axis |

Figures use `tabular-nums`. Labels are in sentence case.

## Space and shape

- Mobile first, designed at 375 px. On a desktop the content is one centred
  column of at most 1100 px.
- Tailwind's 4 px scale. Related things sit closer: 4–8 px inside a group,
  12–16 px between groups, 24 px between sections.
- Radii: 14 px for controls (`rounded-control`), 24 px for cards
  (`rounded-card`), 28 px for dialogs and the hero (`rounded-panel`); pills are
  round.
- Three depths: a card rests on the page (`shadow-card`), the wallet is raised
  (`shadow-raised`), a dialog and a toast are above everything
  (`shadow-overlay`).
- Touch targets are at least 44 px where the pointer is a finger.

## The leather wallet

`components/home/LeatherWallet.tsx` and `leather.css`, drawn in CSS and SVG
(no image; about 11 KB of CSS): a back panel and a front pocket in Cardano
blue with a pink sheen at its edges, a grain, and a stitched seam. The front
says "Saldo disponible", the balance (which counts to a new value, and can be
hidden behind dots; the choice is kept in `onesign.balance.hidden`), the dollar
it is in, and three buttons: "Cargar saldo", Enviar (⇄) and hide/show (👁).

The running subscriptions stand in the pocket as cards, the newest in front,
three at most; with more, the front card says "+N". With none, one dashed card
says "Sumá tu primera suscripción". The wallet is as tall as the cards it
holds. Each card is a button with its merchant and price as its name, and opens
that subscription; the whole wallet is a region named with the balance and the
number of subscriptions.

## Components

- **Button** (`ui/Button.tsx`): `primary` (one per group), `secondary`,
  `ghost`, `danger` where something is taken away and confirmed (cancelling),
  `dangerQuiet` where it is only offered. A disabled button has its reason
  written next to it. A working one shows a spinner.
- **Notice** (`ui/Notice.tsx`): information, success, something to do, an
  error; with a title, a sentence and an optional action.
- **Status** (`ui/Status.tsx`): a dot and a word.
- **Card, Empty, skeletons** (`ui/Card.tsx`): a titled panel; what a list says
  when it is empty, always with the action that fills it; the outline of what
  is being read.
- **Field** (`ui/Field.tsx`): the label always above the field, and under it
  what is wrong with the value, or a hint.
- **Disclosure and Detail** (`ui/Disclosure.tsx`, `ui/Detail.tsx`): "Más
  detalles", where each identifier is whole, with a copy button.
- **Modal and Toasts** (`components/`): a dialog is the browser's own
  `<dialog>` (focus kept inside, Escape closes); a toast says what happened,
  stays while a transaction is on its way, and carries the button of an error
  ("Cargar saldo", "Conectar wallet", "Reintentar").
- **The merchant's badge** (`MerchantBadge` in `pages/SubscriptionsPage.tsx`):
  a circle with the initial of the plan's name, in the merchant's colours. No
  logo of a third party is used.
- **The QR code** (`components/app/QrCode.tsx`): a plan's link as an SVG path
  on a white tile, so that it scans in both themes.

## Layout

- **Phone:** the testnet band, a top bar with the mark, the theme, the account
  and the wallet, and the four tabs in a bar along the bottom, each a full tab.
- **Desktop:** the same band, a top bar with the mark, the four tabs, the
  network's state on wide screens, the language, the theme, the account and
  the wallet.
- **Inicio:** the hero for whoever has no account yet; then "Hola", the wallet,
  three tiles (Suscribirme, Actividad, Mi negocio), and beside them on a
  desktop what was paid this month, the next charge and "¿En qué se va tu
  plata?".
- **Suscripciones:** one card per subscription, in a grid of up to two
  columns.
- **Mi negocio:** "Mis planes" with "Nuevo plan", then "Mis clientes" with
  "Agregar cliente".
- **The link of a plan:** one card: the merchant, the price set large, the two
  promises, one button.

## Accessibility

Every control has an accessible name; the wallet's cards are buttons; the
tabs say which one is current (`aria-current`); a link skips to the content;
focus is always visible (a 2 px ring in `brand-ink`); dialogs keep the focus
and give it back. Everything works from the keyboard. Contrast is computed as
above, in both themes.

## The mark

OneSign's mark was drawn for this project: a ring and one stroke leaving it,
which is a lowercase sigma, the letter cryptography writes a signature with,
and the "O" of "One" signed once. White on a tile with the brand's gradient
(`frontend/src/ui/Logo.tsx`, `frontend/public/favicon.svg`). The app's icons
and its social preview are drawn from it by `frontend/scripts/icons.mjs`.
