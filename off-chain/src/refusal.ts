import type { AccountInstance } from "./account.js";

// What a node says when it refuses a transaction, read for a person.
//
// A transaction whose scripts fail is refused with `ValidationTagMismatch`,
// and the node names the hash of every script that failed. One refused before
// any script runs carries a rule of the ledger instead, such as
// `OutsideValidityIntervalUTxO`. The battery of attacks on the devnet
// (`attacks.integration.test.ts`) reads the same answers.
//
// This module is pure, text in and data out, and has no Node-only
// dependencies.

/** The scripts of an account, by the names the attack battery gives them. */
export type ScriptName = "pull_permissions" | "owner_deposit" | "smart wallet" | "settings";

/** What turned a transaction down, as the node says it. */
export type NodeRefusal =
  /** Its scripts ran and these failed (phase 2). `unknown` holds hashes of other scripts. */
  | { by: "scripts"; scripts: ScriptName[]; unknown: string[] }
  /** A rule of the ledger, before any script ran (phase 1); null when none is named. */
  | { by: "ledger"; rule: string | null };

/** The scripts of an account, by hash. */
export function scriptNamesOf(instance: AccountInstance): Map<string, ScriptName> {
  return new Map<string, ScriptName>([
    [instance.pullPermissions.scriptHash, "pull_permissions"],
    [instance.ownerDeposit.scriptHash, "owner_deposit"],
    [instance.wallet.scriptHash, "smart wallet"],
    [instance.settings.policyId, "settings"],
  ]);
}

/**
 * Everything an error says, the errors it was raised from included. A
 * provider's answer is often a JSON text inside a JSON text: its escaping is
 * taken off, so that what the node wrote can be read as it wrote it.
 */
export function errorText(error: unknown, depth = 0): string {
  let text: string;
  if (typeof error === "string") text = error;
  else if (error instanceof Error) {
    const cause = (error as { cause?: unknown }).cause;
    text = `${error.message}${cause === undefined || depth > 4 ? "" : ` ${errorText(cause, depth + 1)}`}`;
  } else {
    try {
      text = JSON.stringify(error ?? "") ?? "";
    } catch {
      text = String(error);
    }
  }
  return depth === 0 ? text.replace(/\\+"/g, '"').replace(/\\+n/g, " ") : text;
}

// The names that only wrap another failure, era by era and rule by rule.
const WRAPPERS =
  /^(?:Conway|Babbage|Alonzo|Shelley|Allegra|Mary)?(?:Utxow?|Utxos|Ledger|Certs?|Deleg|Gov|Pool|Mempool|Apply|Tx)\w*(?:Failure|Error|PredFailure)$/;

/** A rule of the ledger: a name such as `BadInputsUTxO` or `StakeKeyRegisteredDELEG`. */
const RULE =
  /\b([A-Z][A-Za-z]+(?:UTxO|UTXOW?|DELEG|POOL|GOV|CERTS?|Collateral\w*|WitnessesUTXOW|TooSmall\w*|TooBig\w*))\b/g;

/**
 * Read a refusal from what the node, or the provider in front of it, wrote.
 *
 * @param scripts The scripts whose hashes are worth a name (`scriptNamesOf`).
 * @returns null when the text is not a refusal of the ledger at all
 */
export function nodeRefusal(
  text: string,
  scripts: ReadonlyMap<string, ScriptName> = new Map(),
): NodeRefusal | null {
  if (/ValidationTagMismatch|PlutusFailure|FailedUnexpectedly/.test(text)) {
    const named = [...text.matchAll(/script hash is:\s*ScriptHash\s*"?([0-9a-f]{56})/gi)].map(
      (match) => match[1] as string,
    );
    // A node that words it otherwise still writes the hash somewhere.
    const hashes =
      named.length > 0 ? named : [...scripts.keys()].filter((hash) => text.includes(hash));
    const unique = [...new Set(hashes)];
    return {
      by: "scripts",
      scripts: unique
        .map((hash) => scripts.get(hash))
        .filter((name): name is ScriptName => name !== undefined)
        .sort(),
      unknown: unique.filter((hash) => !scripts.has(hash)),
    };
  }
  const rules = [...text.matchAll(RULE)].map((match) => match[1] as string);
  const rule = rules.find((name) => !WRAPPERS.test(name)) ?? null;
  if (rule !== null) return { by: "ledger", rule };
  // A refusal that names no rule this reader knows is still one when the
  // ledger's own wrappers are there.
  if (/(?:Utxow?|Ledger|Certs?|Deleg|Gov)Failure|ApplyTxError|ShelleyTxValidationError/.test(text)) {
    return { by: "ledger", rule: null };
  }
  return null;
}

/** What each script of an account checks, in a few words. */
const CHECKS: Record<ScriptName, string> = {
  pull_permissions:
    "pull_permissions, which lets a merchant move only its permission's amount, " +
    "once per period, to its payee",
  owner_deposit: "owner_deposit, which takes a deposit only with the owner's signature",
  "smart wallet": "the Smart Wallet, which takes only the signatures of its members",
  settings: "the Settings, which keep the list of members",
};

/** What some ledger rules mean, for the ones an attack is likely to meet. */
const RULES: Record<string, string> = {
  OutsideValidityIntervalUTxO:
    "the transaction reached the node outside its validity range",
  BadInputsUTxO: "one of its inputs was already spent",
  ValueNotConservedUTxO: "what it spends and what it creates do not add up",
  MissingVKeyWitnessesUTXOW: "a key that had to sign did not",
};

/** A refusal as one sentence a person can read. */
export function refusalSentence(refusal: NodeRefusal): string {
  const nothing = "Nothing reached a block: the wallet is as it was, and no fee was paid.";
  if (refusal.by === "ledger") {
    if (refusal.rule === null) {
      return `The ledger refused the transaction before any script ran. ${nothing}`;
    }
    const meaning = RULES[refusal.rule];
    return (
      `The ledger refused the transaction before any script ran (${refusal.rule}` +
      `${meaning === undefined ? "" : `: ${meaning}`}). ${nothing}`
    );
  }
  const names = [
    ...refusal.scripts.map((name) => CHECKS[name]),
    ...refusal.unknown.map((hash) => `a script with hash ${hash}`),
  ];
  if (names.length === 0) {
    return `A script refused the transaction, and the node did not say which. ${nothing}`;
  }
  const who = names.length === 1 ? names[0]! : `${names.slice(0, -1).join("; ")}; and ${names.at(-1)}`;
  return `The node ran the scripts and refused the transaction: it was stopped by ${who}. ${nothing}`;
}

/**
 * The start of a long technical text. A provider's key, which Demeter carries
 * in the hostname and Blockfrost in a project id, is left out of it.
 */
export function clip(text: string, limit = 1_200): string {
  const flat = text
    .replace(/[\w-]+(\.cardano-\w+\.blockfrost-m1\.demeter\.run)/g, "<key>$1")
    .replace(/\b(mainnet|preprod|preview)[0-9A-Za-z]{24,}\b/g, "$1<key>")
    // A node quotes the script it ran and its arguments, in base64 or hex,
    // thousands of characters each: they say nothing to a reader.
    .replace(/[A-Za-z0-9+/=]{160,}/g, (blob) => `${blob.slice(0, 12)}…(${blob.length} characters)`)
    .replace(/\s+/g, " ")
    .trim();
  return flat.length <= limit ? flat : `${flat.slice(0, limit)}…`;
}
