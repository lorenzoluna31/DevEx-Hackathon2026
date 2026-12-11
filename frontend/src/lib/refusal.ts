import type { AccountInstance } from "@off-chain/account.js";

// What a node says when it refuses a transaction, read for a person.
//
// A transaction whose scripts fail is refused with `ValidationTagMismatch`,
// and the node names the hash of every script that failed. One refused before
// any script runs carries a rule of the ledger instead, such as
// `OutsideValidityIntervalUTxO`. The same reading is done by the battery of
// attacks on the devnet (`off-chain/src/attacks.integration.test.ts`).
//
// This module is pure: text in, data out.

/** The scripts of an account, as the app names them. */
export type ScriptName = "pullPermissions" | "ownerDeposit" | "smartWallet" | "settings";

/** What turned a transaction down, as the node says it. */
export type NodeRefusal =
  /** Its scripts ran and these failed (phase 2). `unknown` holds hashes of other scripts. */
  | { by: "scripts"; scripts: ScriptName[]; unknown: string[] }
  /** A rule of the ledger, before any script ran (phase 1); null when none is named. */
  | { by: "ledger"; rule: string | null };

/** The scripts of an account, by hash. */
export function scriptsOf(instance: AccountInstance): Map<string, ScriptName> {
  return new Map<string, ScriptName>([
    [instance.pullPermissions.scriptHash, "pullPermissions"],
    [instance.ownerDeposit.scriptHash, "ownerDeposit"],
    [instance.wallet.scriptHash, "smartWallet"],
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
 * @param scripts The scripts whose hashes are worth a name (`scriptsOf`).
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
    const hashes = named.length > 0 ? named : [...scripts.keys()].filter((hash) => text.includes(hash));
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

/**
 * The start of a long technical text, for a detail a person can unfold. A
 * provider's key, which Demeter carries in the hostname and Blockfrost in a
 * project id, is left out of it: the detail is made to be read and copied.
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
