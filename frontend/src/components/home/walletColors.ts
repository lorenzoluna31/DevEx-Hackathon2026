// The colours of the cards that peek out of the wallet: one per subscription,
// picked from a small palette derived from OneSign's two colours, Cardano blue
// (#0033AD) and pink (#BE185D), with a teal and a violet made from them. The
// pick is deterministic, so a merchant's card keeps its colour between visits.
//
// Each entry carries the colour its text is set in, chosen so that it reaches
// WCAG AA (4.5:1) on both ends of the gradient, with the card's gloss laid
// over its lighter end (walletColors.test.ts checks it).

export type CardColor = {
  /** A name for the entry, for tests and debugging. */
  name: string;
  /** The gradient of the card, from its top-left to its bottom-right. */
  from: string;
  to: string;
  /** The colour of the text on the card. */
  ink: string;
  /** The opacity of the white gloss over the top of the card. */
  gloss: number;
};

export const CARD_PALETTE: readonly CardColor[] = [
  { name: "periwinkle", from: "#e3e9ff", to: "#a9bcff", ink: "#0a1a4f", gloss: 0.4 },
  { name: "rose", from: "#ffe3ee", to: "#f4a6c6", ink: "#4d0a28", gloss: 0.4 },
  { name: "cobalt", from: "#2f5ce0", to: "#0d36a8", ink: "#ffffff", gloss: 0.1 },
  { name: "berry", from: "#c42c70", to: "#8f1146", ink: "#ffffff", gloss: 0.1 },
  { name: "teal", from: "#d2f5ef", to: "#86d6c8", ink: "#05302b", gloss: 0.4 },
  { name: "violet", from: "#6f45cc", to: "#4d2399", ink: "#ffffff", gloss: 0.1 },
];

/** FNV-1a, 32 bits: a small, stable hash of a string. */
export function hashSeed(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** The index in CARD_PALETTE of the colour of a seed. */
export function cardColorIndex(seed: string): number {
  return hashSeed(seed) % CARD_PALETTE.length;
}

/** The colour of the card of a seed (a subscription's id, by default). */
export function cardColorFor(seed: string): CardColor {
  return CARD_PALETTE[cardColorIndex(seed)] as CardColor;
}

/**
 * The colours of cards stacked in this order: each one the colour of its
 * seed, unless the card right before it already has that colour, in which
 * case it takes the next entry of the palette, so two neighbours never match.
 */
export function stackColors(seeds: readonly string[]): CardColor[] {
  const indices: number[] = [];
  for (const seed of seeds) {
    let index = cardColorIndex(seed);
    const previous = indices[indices.length - 1];
    if (previous !== undefined && previous === index) index = (index + 1) % CARD_PALETTE.length;
    indices.push(index);
  }
  return indices.map((index) => CARD_PALETTE[index] as CardColor);
}
