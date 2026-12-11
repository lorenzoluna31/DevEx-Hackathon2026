import type { Asset } from "@meshsdk/core";

import { OneSignError } from "./errors.js";

// Lovelace and tokens as quantities by unit: `lovelace`, or a policy id
// followed by an asset name, in hex. Pure; no Node-only dependencies.

/** Quantities by unit. A unit that is not held has no entry. */
export type Value = Record<string, bigint>;

/** The value of a Mesh asset list, as providers and wallets give it. */
export function valueOf(amount: readonly Asset[]): Value {
  const value: Value = {};
  for (const { unit, quantity } of amount) {
    value[unit] = (value[unit] ?? 0n) + BigInt(quantity);
  }
  return value;
}

/** A value as a Mesh asset list: lovelace first, then tokens by unit. */
export function assetsOf(value: Value): Asset[] {
  return Object.keys(value)
    .filter((unit) => value[unit] !== 0n)
    .sort((a, b) => {
      if (a === "lovelace") return -1;
      if (b === "lovelace") return 1;
      return a < b ? -1 : a > b ? 1 : 0;
    })
    .map((unit) => ({ unit, quantity: value[unit]!.toString() }));
}

/** How much of `unit` the value holds. */
export function quantityOf(value: Value, unit: string): bigint {
  return value[unit] ?? 0n;
}

/** `value` with `added` on top: what a wallet holds once a deposit is in. */
export function addValue(value: Value, added: Value): Value {
  const sum: Value = { ...value };
  for (const [unit, quantity] of Object.entries(added)) {
    if (quantity < 0n) {
      throw new OneSignError("INVALID_ARGUMENT", `The quantity of ${unit} is negative`);
    }
    if (quantity > 0n) sum[unit] = quantityOf(sum, unit) + quantity;
  }
  return sum;
}

/**
 * `value` less `taken`. Fails when the value does not hold what is taken: a
 * wallet cannot pay out what it does not have.
 */
export function subtractValue(value: Value, taken: Value): Value {
  const rest: Value = { ...value };
  for (const [unit, quantity] of Object.entries(taken)) {
    if (quantity < 0n) {
      throw new OneSignError("INVALID_ARGUMENT", `The quantity of ${unit} is negative`);
    }
    const left = quantityOf(rest, unit) - quantity;
    if (left < 0n) {
      throw new OneSignError(
        "INSUFFICIENT_WALLET_FUNDS",
        `The wallet holds ${quantityOf(value, unit)} of ${unit}, less than the ${quantity} needed`,
        { unit, held: quantityOf(value, unit), needed: quantity },
      );
    }
    if (left === 0n) delete rest[unit];
    else rest[unit] = left;
  }
  return rest;
}
