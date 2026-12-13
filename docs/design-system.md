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
- **Motion answers an action and follows the hand**: a sheet that comes up
  under the finger, a card that flies to its subscription, a digit that rolls
  to its new value, a circle that grows from where the slider was let go. Only
  `transform`, `opacity` and `clip-path` move (and the sidebar's width, which
  floats over the content and pushes nothing). Whoever asks for less motion
  (`prefers-reduced-motion`) gets none. The list is under [Motion](#motion).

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
says "Saldo disponible", the balance (its dollars large and its cents small and
grey; each digit rolls to a new value, and the whole can be hidden behind dots,
the choice kept in `onesign.balance.hidden`), the dollar it is in, a light pill
"Cargar saldo", a dark pill "Enviar" (↗), and hide/show (👁).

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
  what is wrong with the value, or a hint. In an amount, each digit typed
  rises into place: the input keeps its caret, its selection and what screen
  readers read, its own text unseen, and the same text is drawn over it with
  digits of one width, so that both fall in the same place.
- **Disclosure and Detail** (`ui/Disclosure.tsx`, `ui/Detail.tsx`): "Más
  detalles", where each identifier is whole, with a copy button.
- **Modal and Toasts** (`components/`): a dialog is the browser's own
  `<dialog>` (focus kept inside, Escape closes). On a phone it is a sheet that
  rises from the bottom with a grip on top, and the page behind steps back: it
  darkens, shrinks to 0.96 and rounds its corners (`components/modal.css`). A
  toast says what happened, stays while a transaction is on its way, and
  carries the button of an error ("Cargar saldo", "Conectar wallet",
  "Reintentar").
- **Slide to confirm** (`ui/SlideToConfirm.tsx`, its rules in `lib/slide.ts`,
  `ui/confirm.css`): before anything is signed in Enviar, Suscribirme and
  Cancelar suscripción. The knob follows the finger and confirms past 85% of
  the track; let go earlier, it springs back. It is a `slider` for the
  keyboard (Enter, Space or End confirm; the arrows move it a quarter), and a
  "Confirmar" button, unseen until it has the focus, is there for screen
  readers. After the slide, the dialog stays open and the slider says how the
  transaction stands ("Confirmando…", the phases of `TxProgress`). If it
  fails, there is no circle: the error is the usual one, and the slider comes
  back to its start.
- **Success screen** (`ui/SuccessOverlay.tsx`): only once the chain confirmed.
  A circle grows from where the slider was let go until it fills the screen,
  then "✓ $20,00 enviados", "✓ Te suscribiste a Demo API Pro", "✓ $20,00
  cargados" in the success green, or "✓ Suscripción cancelada" in the brand's
  calm blue (a cancellation is not a celebration); "Tocá para cerrar", Escape
  too. It is a modal dialog of its own, above any other.
- **Rolling digits** (`ui/RollingDigits.tsx`): a figure whose digits are
  columns of 0 to 9 that slide to the new value; only the digits that change
  move. A balance counts its columns from the right (60 → 160 leaves the 6 and
  the 0 still); what is typed counts them from the left, so the digit typed at
  the end is the new one, and rises. Drawn for the eye: screen readers read
  the figure in words.
- **Splash** (`frontend/index.html`, `lib/reveal.ts`): the mark alone, 56 px,
  on the canvas of the theme, from the first paint, before any script. It
  stays at least 600 ms from the start of the page and at most 1.5 s: until
  the app has drawn itself and the wallet of the last visit is back, so the
  first page shown is the right one. Meanwhile the home and the top bar show
  their skeleton, never the page of a visitor for an instant.
- **Figures that count up** (`ui/useCountUp.ts`, `components/CountUpMoney.tsx`):
  the first time after the app opens, the balance, "Pagás por mes", "Pagaste
  este mes", the amounts of "¿En qué se va tu plata?" and the balance of the
  top bar start at 0 and run up to what they are. Each figure counts once per
  visit, from when it first has a value (one whose data is still on its way
  waits at 0), and screen readers are given the amount itself while it counts.
- **"Pagás por mes"** (`components/home/MonthlyCard.tsx`): under the wallet,
  what the running subscriptions cost, with the faces of up to three merchants
  and "+N"; it opens Suscripciones. When every running plan charges once a day
  or less often, the total is for a month of 30 days ("Pagás por mes"). A plan
  that charges more often than daily (the demo's, every 5 minutes) would make
  a monthly figure huge and false: then the span is the longest period among
  the plans, and each plan counts what it charges in that span ("Pagás cada 5
  minutos $20,00"). Only plans in test dollars are added up
  (`recurringCost` in `lib/subscriptions.ts`).
- **The activity sheet** (`components/home/ActivitySheet.tsx`, `sheet.css`):
  on a phone, the home's latest movements sit on a light sheet at the bottom of
  the page, in light colours in both themes. Its grip, a tap or a drag upwards
  opens it over the whole screen, where the page behind stops scrolling; a
  drag down, Escape or the grip closes it. It filters by Todo, Entradas and
  Salidas and searches by name. Each movement has a dot that says how it
  stands (green done, amber on its way, red failed) in words for screen
  readers too. On a desktop it is a panel with a link to Actividad.
- **Enviar** (`components/app/SendParts.tsx`, `send.css`): two steps. Whom:
  the people the account paid lately, each a round badge a tap away, or an
  address. How much: the recipient with "Cambiar", the dollar, the amount set
  large as "$0", and on a phone a keypad of its own (digits, the language's
  separator, delete) that writes into it while the phone's keyboard stays
  away; on a desktop the keyboard types it. Once the payment is on its way the
  amount turns green.
- **The merchant's badge** (`MerchantBadge` in `pages/SubscriptionsPage.tsx`):
  a circle with the initials of the plan's name (the first letters of its
  first and last words), in the merchant's colours. An address gets the same
  circle, with its last two characters. No logo of a third party is used.
- **The QR code** (`components/app/QrCode.tsx`): a plan's link as an SVG path
  on a white tile, so that it scans in both themes.

## Layout

- **Desktop (1024 px and up):** the content sits on a panel with rounded
  corners, over the brand's gradient with a few faint specks. On its left, a
  sidebar of frosted glass: 64 px wide, the mark and the four tabs as icons in
  translucent circles of 40 px. It opens to 184 px, over the content, with each
  tab's name in 14 px: for a mouse that rests on it 120 ms (one that crosses it on its way
  does not open it), closing 300 ms after the mouse leaves; for the keyboard as
  soon as the focus is inside, closing when it leaves; with Escape it closes
  whatever opened it; on a tablet, a tap on the mark opens it. The current tab
  is a pill of the panel's own colour that leaves the sidebar and joins the
  panel, with inverted corners, like the tab of a folder; it slides to the tab
  that is chosen. The top bar keeps the language, the theme, the account and
  the wallet (`components/app/Sidebar.tsx`, `nav.css`, the rules in
  `lib/sidebar.ts`).
- **Phone and tablet (below 1024 px):** the testnet band, a top bar with the
  mark, the theme, the account and the wallet, and the four tabs as icons in a
  dark pill that floats at the bottom, the current one in a white circle that
  slides to the tab that is chosen. Each is 64 px wide and has its name for
  screen readers.
- **Changes of page:** only the page that comes in moves, the next tab from
  the right and an earlier one from the left, in its place under the sidebar,
  the top bar and the pill, which stay still; the page that goes, goes at once.
  The panel clips it, so that it never widens the screen. A wallet card that
  is pressed flies to its place in Suscripciones, the one view transition,
  while the next page fades in; where the browser has no view transitions, the
  page only fades in. (A view transition for every change drew both pages as
  one picture above the whole screen, the open sidebar and the top bar
  included, the one fading over the other.)
- **Inicio:** the hero for whoever has no account yet; then "Hola", the wallet,
  "Pagás por mes", three tiles (Suscribirme, Actividad, Mi negocio), what was
  paid this month, the next charge, "¿En qué se va tu plata?" and the activity
  sheet; on a desktop the figures and the activity sit in a column beside the
  wallet.
- **Suscripciones:** one card per subscription, in a grid of up to two
  columns.
- **Mi negocio:** "Mis planes" with "Nuevo plan", then "Mis clientes" with
  "Agregar cliente".
- **The link of a plan:** one card: the merchant, the price set large, the two
  promises, one button.

## Motion

What moves, and how. The curves are of two kinds: a quick settle,
`cubic-bezier(0.2, 0, 0, 1)`, and a spring with a hint of overshoot for what
the hand moved or let go.

| What | What moves | Time | Curve |
|---|---|---|---|
| The splash comes in / goes | the mark, up 6 px from 0.9; then the whole splash fades while the mark grows to 1.08 | 420 / 340 ms | quick settle / ease-in |
| A figure counts up from zero | the number itself, fast at first and slowing into place (ease-out quart) | 1100 ms | — |
| The sidebar opens and closes | its width; the names fade in one after the other | 200 ms (names 160 ms, 25 ms apart) | ease-out |
| The pill of the current tab (sidebar, phone) | `transform` | 320 ms | spring `cubic-bezier(0.34, 1.32, 0.52, 1)` |
| A change of tab | the page that comes in, from 40 px aside and fading in; the one that goes, at once | 250 ms | quick settle |
| A wallet card that becomes its subscription | the card, from its place to the other (view transition) | 400 ms | quick settle |
| A figure that changes | each digit's column | 300 ms | quick settle |
| A digit typed into an amount | `opacity`, and up from 0.35 em | 180 ms | quick settle |
| The activity sheet opens / closes | `transform` (measured, then played from where it was); a drag follows the finger | 460 / 340 ms | spring `cubic-bezier(0.32, 1.25, 0.5, 1)` |
| A dialog on a phone | the sheet up from below; the page behind to 0.96 with rounded corners (`clip-path`) | 320 / 300 ms | quick settle |
| The slider | knob and fill follow the finger; let go early, back | 420 ms | spring `cubic-bezier(0.34, 1.4, 0.5, 1)` |
| The success screen | a circle (`clip-path`) from where it was let go; then the check, the title, the body and "Tocá para cerrar" | 450 ms; 330, 400, 460 and 700 ms after | quick settle (the check, a spring) |
| A key of the keypad | shrinks to 0.94 while pressed | 120 ms | quick settle |

With `prefers-reduced-motion`, none of this moves: the splash goes as soon as
the app is there, the sidebar, the sheets and the pages change at once,
figures show their value without counting, and the success screen simply
appears. No animation library is used: CSS, the View
Transitions API where there is one, and a few lines of pointer handling.

**Performance.** Checked in Chrome with the CPU slowed four times: the activity
sheet, a dialog rising on a phone, the keypad's digits, the sidebar, the slider
and the success screen keep 60 frames a second; a change of tab keeps 56 to
61, with one frame of up to 50 ms at its start while the new page is drawn.
The splash moves only `transform` and `opacity`, so its mark comes in
smoothly while the app's script is still loading; the figures that count up
keep a frame every 16 ms, on a phone too.

## Accessibility

Every control has an accessible name; the wallet's cards are buttons; the
tabs say which one is current (`aria-current`), in the sidebar and in the
phone's pill; a link skips to the content; focus is always visible (a 2 px ring
in `brand-ink`, on the glass too); dialogs keep the focus and give it back.
Everything works from the keyboard: the sidebar opens with the focus and
closes with Escape, the slider confirms with Enter, the activity sheet opens
from its grip and closes with Escape. A dot of state always has its word.
Contrast is computed as above, in both themes, and for the slider and the
success screens too.

## The mark

OneSign's mark was drawn for this project: a ring and one stroke leaving it,
which is a lowercase sigma, the letter cryptography writes a signature with,
and the "O" of "One" signed once. White on a tile with the brand's gradient
(`frontend/src/ui/Logo.tsx`, `frontend/public/favicon.svg`). The app's icons
and its social preview are drawn from it by `frontend/scripts/icons.mjs`.
