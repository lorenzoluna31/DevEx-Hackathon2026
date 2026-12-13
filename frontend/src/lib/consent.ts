// What lets the test wallet of this browser sign: a gesture of the person's.
//
// An extension asks the person in its own window before it signs. The test
// wallet has no window: the app holds its key, so the app has to ask. It signs
// only inside an operation the person started (`useTx().run`), and only once
// that operation was confirmed with "Slide to confirm": the slider of the
// operation's own dialog, slid just before it started, or the slider of the
// test wallet's sheet, which the app shows when the operation has none.
//
// One gesture confirms one operation, and every transaction of it: "Create
// your account" is one confirmation, as it is one in an extension. Nothing
// here ever sees a key or a word of the wallet.

/** How long a slide confirms the operation that starts after it, in ms. */
export const SLIDE_FRESH_MS = 5_000;

/** An operation of the page: what the person is asked to confirm. */
export type Operation = {
  /** What is being done, in words: the operation's title. */
  title: string;
  confirmed: boolean;
};

/** Asks the person to confirm an operation; true when they slid to the end. */
export type ConsentPrompt = (operation: Operation) => Promise<boolean>;

let slidAt = Number.NEGATIVE_INFINITY;
let current: Operation | null = null;
let prompt: ConsentPrompt | null = null;

/** "Slide to confirm" reached its end: the operation that starts now is confirmed. */
export function noteSlide(now: number = Date.now()): void {
  slidAt = now;
}

/**
 * An operation starts. It is confirmed already when a slider was slid in the
 * last few seconds; that slide is then used up.
 */
export function beginOperation(title: string, now: number = Date.now()): Operation {
  const operation: Operation = { title, confirmed: now - slidAt <= SLIDE_FRESH_MS };
  slidAt = Number.NEGATIVE_INFINITY;
  current = operation;
  return operation;
}

/** The operation is over: nothing more is signed for it. */
export function endOperation(operation: Operation): void {
  if (current === operation) current = null;
}

/** Who shows the test wallet's sheet: the app, once it is on screen. */
export function setConsentPrompt(next: ConsentPrompt | null): void {
  prompt = next;
}

/**
 * Whether the test wallet may sign now: inside an operation the person
 * confirmed, or confirms now on the sheet. Outside an operation, never.
 */
export async function consentToSign(): Promise<boolean> {
  const operation = current;
  if (operation === null) return false;
  if (operation.confirmed) return true;
  if (prompt === null) return false;
  const confirmed = await prompt(operation);
  // The sheet's own slider noted a slide: it confirmed this operation, not the next one.
  slidAt = Number.NEGATIVE_INFINITY;
  if (current !== operation) return false;
  operation.confirmed = confirmed;
  return confirmed;
}
