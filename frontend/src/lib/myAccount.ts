import type { AccountRecord } from "@/types";

// Whose account the home, the subscriptions and the activity show.
//
// Someone who only looks, with no wallet connected, sees the account this
// browser chose, which starts as the demo's: the sample account, marked as
// such. Someone who connects a wallet sees that wallet's own account, and
// starts from zero when it has none here: the demo's figures are never shown
// as theirs. They can still look at the sample account, when they ask to,
// and come back to their own.

/** The account to show, from what this browser keeps and the wallet connected. */
export function chooseRecord(input: {
  /** The accounts this browser keeps. */
  accounts: readonly AccountRecord[];
  /** The address of the one chosen for the wallet view, or null. */
  selected: string | null;
  /** The payment key hashes of the connected wallet; null when none is connected. */
  walletKeys: readonly string[] | null;
  /** The demo account, when this build has it. */
  demo: AccountRecord | null;
  /** Whether the person asked to look at the sample account. */
  peekingDemo: boolean;
}): AccountRecord | null {
  const selected = input.accounts.find((record) => record.address === input.selected) ?? null;
  if (input.walletKeys === null) return selected;
  if (input.peekingDemo && input.demo !== null) return input.demo;
  const keys = input.walletKeys;
  const mine = input.accounts.filter((record) => keys.includes(record.params.owner));
  if (selected !== null && mine.includes(selected)) return selected;
  return mine[0] ?? null;
}

/**
 * Whether "My business" lists the demo account among the customers: with no
 * wallet, as part of the sample; with one, only for a merchant of the demo's
 * plans, which is the only one who can charge it.
 */
export function listsDemoCustomer(walletKeys: readonly string[] | null, demoMerchants: readonly string[]): boolean {
  return walletKeys === null || walletKeys.some((key) => demoMerchants.includes(key));
}

/**
 * Below this many lovelace (10 test ADA) a wallet cannot create an account:
 * the network fees, the two deposits the account returns when it is closed,
 * what its outputs hold, and the 5 ADA a wallet sets aside as a guarantee for
 * a contract. Onboarding then asks for test ADA first.
 */
export const LOVELACE_TO_START = 10_000_000n;

/** Whether a wallet holding `lovelace` needs test ADA before it can create an account. */
export function needsTestAda(lovelace: bigint): boolean {
  return lovelace < LOVELACE_TO_START;
}

/**
 * The wallet for which the person chose to look at the sample account, by
 * its address; null when they look at their own. It lives as long as the
 * page: a visit starts on the person's own view, and a change of wallet ends
 * the look, since the address is no longer the same.
 */
let peekingFor: string | null = null;
const listeners = new Set<() => void>();

export const demoPeek = {
  get: (): string | null => peekingFor,
  set(address: string | null): void {
    if (peekingFor === address) return;
    peekingFor = address;
    for (const listener of listeners) listener();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
