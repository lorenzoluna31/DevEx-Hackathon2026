# OneSign — design system

How the web app looks, and why. The values are in
[`frontend/src/index.css`](../frontend/src/index.css) (theme variables) and
the recipes built from them in
[`frontend/src/ui/tokens.ts`](../frontend/src/ui/tokens.ts); the pieces are in
`frontend/src/ui/`. In a development build, `/playground` shows every
component in every state, with sample data.

## Direction

OneSign moves people's money, so the interface is **trustworthy, exact and
calm**: closer to a bank statement than to a game.

- **Numbers lead.** A balance, an amount per period and a countdown are the
  largest things on their panel, in tabular figures, so they do not jump as
  they change.
- **One brand colour**, Cardano blue `#0033AD`. It marks the main action, the
  view that is open and the account. Other colours say how something stands
  and nothing else.
- **Flat surfaces.** Panels are told apart by a hairline and by space. There
  is no glass, no blur and no background decoration. The account panel is the
  one surface with a colour of its own, and holds the app's one gradient.
- **Technical text is one press away.** Key hashes, whole addresses and a
  node's own words are folded under "Technical detail"; what is on screen is
  a name, an amount and a time.
- **Motion answers an action**: a dialog opening, a toast, a transaction
  moving on. Nothing animates on entering the page, and everything respects
  `prefers-reduced-motion`.

## Colour

Semantic names, each with a light and a dark value. Tailwind turns every
`--color-*` variable into utilities (`bg-surface`, `text-ink-2`,
`border-line`).

| Token | Light | Dark | Used for |
|---|---|---|---|
| `canvas` | `#F4F6F9` | `#070C18` | The page |
| `surface` | `#FFFFFF` | `#0E1526` | Panels, dialogs, the sidebar |
| `sunken` | `#F6F8FA` | `#131C31` | Wells inside a panel, the foot of a dialog |
| `line` / `line-strong` | `#E2E7EE` / `#C4CCD8` | `#222D45` / `#34415E` | Hairlines, the edge of a secondary button |
| `line-control` | `#7F8B9D` | `#6F7F9E` | The edge of a field: at least 3:1 against its ground |
| `ink` / `ink-2` / `ink-3` | `#0B1220` / `#3B4758` / `#5A6878` | `#EEF2F9` / `#B9C3D6` / `#8D9AB3` | Text in three strengths |
| `brand` | `#0033AD` | `#0033AD` | Fills with white on them: the main action, the account |
| `brand-ink` | `#0033AD` | `#9DB8FF` | The brand read or drawn on a surface: links, the open view, marks, the focus ring |
| `ok` | `#0A6A3B` | `#5FD39A` | It went well or is live: charged, active, funds untouched |
| `warn` | `#87490A` | `#F5C561` | It waits: a delay, a step that is left |
| `bad` | `#B42318` | `#FF8F85` | It failed, was refused, or takes something away |
| `account-end` | `#BE185D` | `#BE185D` | Where the account panel's gradient ends, and nowhere else |
| `off` / `off-ink` | `#E9EDF2` / `#6B7888` | `#1B2438` / `#7E8AA3` | A control that cannot be used |

Each state colour has a `-soft` tint and a `-line` edge for notices and tags,
and an `-on-dark` shade for the account panel and toasts.

Every pair of text and ground above meets WCAG 2.2 AA (4.5:1), and every
mark that carries meaning meets 3:1.
[`frontend/src/ui/contrast.test.ts`](../frontend/src/ui/contrast.test.ts)
computes them for both themes, and checks that `tokens.ts` and `index.css`
hold the same values. A state is never told by colour alone: a status is a dot
and a word, a step has a tick or its number, the periods of the strip differ
in shape.

**Themes.** The dark theme redefines the same variables under
`[data-theme="dark"]`, over a night blue. The app follows the system until
the person chooses with the switch next to the language, and keeps the choice
in the browser.

## Type

One family, **IBM Plex Sans** (variable, Latin subset, served with the app
and preloaded), with a fallback face whose metrics match it, so nothing moves
when it arrives. Hashes and addresses use the system's monospaced face.

| Token | Size / leading | Used for |
|---|---|---|
| `text-display` | 52 px / 1, semibold | The balance |
| `text-figure` | 28 px / 1.15, semibold | A countdown, a count, an amount |
| `text-title` | 24 px / 1.25, semibold | The title of a view |
| `text-heading` | 17 px / 1.4, semibold | The title of a section |
| `text-body` | 15 px / 1.55 | Running text, controls |
| `text-small` | 13 px / 1.45 | Labels, hints, metadata |
| `text-caption` | 12 px / 1.4 | The smallest: a tag, an axis |

Figures use `tabular-nums`. Hierarchy comes from size, weight and place
before it comes from a lighter grey. Labels are in sentence case.

## Space and shape

- Tailwind's 4 px scale. Related things sit closer: 4–8 px inside a group,
  12–16 px between groups, 20 px between panels.
- The content is at most 78 rem wide, next to a 15 rem sidebar.
- Radii: 10 px for controls (`rounded-control`), 14 px for panels
  (`rounded-card`), 18 px for the account panel and dialogs (`rounded-panel`).
- Three depths: a panel rests on the page (`shadow-card`), the account is
  raised (`shadow-raised`), a dialog and a toast are above everything
  (`shadow-overlay`).
- Motion: 120 ms for a press, 180–200 ms for what opens, one easing curve.

## Components

- **Button** (`ui/Button.tsx`): `primary` (one per group), `secondary`,
  `ghost`, `danger` where something is taken away and confirmed (Revoke in its
  dialog), `dangerQuiet` where it is only offered (Revoke in a row), and
  `inverse` / `inverseQuiet` on the account panel. Three sizes; the small one
  grows to 44 px where the pointer is a finger. A disabled button is flat and
  grey and has its reason written next to it. A working one shows a spinner.
- **Status and Tag** (`ui/Status.tsx`): a status is a dot and a word, without
  a box; a tag is a small boxed label for a count or the name of a script.
- **Notice** (`ui/Notice.tsx`): information, success, something to do, an
  error; with a title, a sentence and an optional action.
- **Card, Empty, SkeletonRows** (`ui/Card.tsx`): a titled panel; what a list
  says when it is empty; the outline of a list being read, with the shape of
  its rows.
- **Field** (`ui/Field.tsx`): the label always above the field, and under it
  what is wrong with the value, or a hint.
- **Disclosure and Detail** (`ui/Disclosure.tsx`, `ui/Detail.tsx`): what is
  folded under "Technical detail", each identifier whole, with a copy button.
- **Modal, Stepper, Toasts** (`components/`): a dialog is the browser's own
  `<dialog>` (focus kept inside, Escape closes); the stepper marks done,
  current, upcoming and failed steps; a toast says what happened and stays
  while a transaction is on its way.
- **TxProgress** (`components/TxProgress.tsx`): where a transaction stands
  (built, signed, submitted, confirming), with its hash, next to the button
  that sent it and inside the step of a stepper.
- **The strip of periods** (`components/PeriodsCard.tsx`): one cell per
  period of a permission. A charge is the whole amount or nothing, so a cell
  is solid (charged), crossed out (lost to the merchant) or ringed (the one in
  course). The same numbers are in a table for screen readers.

## Layout

- **Wide screens:** a sidebar with the mark, the three views, the state of
  the network with its latest block, the language and the theme.
- **Narrow screens:** the mark, the title and the wallet on top; the network,
  theme and language under them; the three views in a bar along the bottom,
  each a full tab.
- **My wallet:** the account panel says the balance once, with its two
  actions; under it, two columns that each take the height of what they hold.
- **Merchant:** the permission and its charge button lead; the customer
  picker is beside it.
- **Security:** the fact first ("15 attacks tested, 15 refused by the
  node"), then "Try to cheat", then the battery as a table.

## The mark

OneSign's mark was drawn for this project: a ring and one stroke leaving it,
which is a lowercase sigma, the letter cryptography writes a signature with,
and the "O" of "One" signed once. White on a tile of the brand's blue
(`frontend/src/ui/Logo.tsx`, `frontend/public/favicon.svg`).
