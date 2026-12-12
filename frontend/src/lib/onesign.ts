import { TxBuilder } from "@meshsdk/core";

import { type AccountInstance, type AccountParams, instantiate } from "@off-chain/account.js";
import { type AssetId, type Permission, unitOf } from "@off-chain/codec.js";
import { isOneSignError } from "@off-chain/errors.js";
import { type AccountState, fetchAccountState, pullAdaShortfall } from "@off-chain/state.js";
import { periodEnd, pullWindow, type PullWindowOptions, type SlotClock } from "@off-chain/time.js";
import { TUSDM_DECIMALS } from "@off-chain/tx/tusdm.js";

import { configuredTusdm, NETWORK, NETWORK_ID, TUSDM } from "@/config/network";
import { planOfMerchant } from "@/config/plans";
import type { AccountRecord, AccountView, ChargeView, TokenInfo } from "@/types";

import { shorten } from "./format";
import { freshState } from "./landed";
import type { ChainReader } from "./provider";

// The adapter between the off-chain library and the views. The library reads
// the chain and decides what can be done (`fetchAccountState`, `pullWindow`);
// this module only names the account to read and puts the answer in the shape
// a screen needs. No rule of the protocol is written here.

// ------------------------------------------------------------------ tokens

/** Test ADA, as preprod has it. */
export const TADA: TokenInfo = { unit: "lovelace", symbol: "tADA", decimals: 6 };

/** tUSDM under `asset`, or the one deployed on preprod. */
export function tusdmToken(asset: AssetId = TUSDM): TokenInfo {
  return { unit: unitOf(asset), symbol: "tUSDM", decimals: TUSDM_DECIMALS };
}

/** The asset name of a unit as text, when it is printable ASCII. */
function assetNameText(unit: string): string | null {
  const hex = unit.slice(56);
  if (hex.length === 0 || hex.length % 2 !== 0 || hex.length > 64) return null;
  let text = "";
  for (let i = 0; i < hex.length; i += 2) {
    const code = Number.parseInt(hex.slice(i, i + 2), 16);
    if (Number.isNaN(code) || code < 0x20 || code > 0x7e) return null;
    text += String.fromCharCode(code);
  }
  return text;
}

/**
 * How a unit is shown. A token the app does not know is counted in base
 * units, with no decimals assumed, and under its name together with the start
 * of its policy: anyone can mint a token called "tUSDM", and it must not pass
 * for the one of the demo.
 */
export function tokenOf(unit: string, tusdm: AssetId | null = null): TokenInfo {
  if (unit === TADA.unit) return TADA;
  if (tusdm !== null && unit === unitOf(tusdm)) return tusdmToken(tusdm);
  if (unit === TUSDM.unit) return tusdmToken();
  const name = assetNameText(unit);
  const symbol = name === null ? shorten(unit, 8, 4) : `${name} (${unit.slice(0, 6)}…)`;
  return { unit, symbol, decimals: 0 };
}

// ------------------------------------------------------------------- chain

/** The connection to the chain: what reads it, and the builder of its network. */
export type Chain = {
  reader: ChainReader;
  /**
   * The MeshJS builder for preprod. Reading an account uses it as the slot
   * clock; the transaction builders of the off-chain library take it as it is.
   */
  builder: TxBuilder;
};

export function openChain(reader: ChainReader): Chain {
  return { reader, builder: new TxBuilder({ network: NETWORK, provider: reader }) };
}

const blindBuilders = new WeakMap<Chain, TxBuilder>();

/**
 * A builder that runs no script: what it builds is left for the node to
 * accept or refuse. Every redeemer has to state its execution units, which
 * are taken unchecked. It is what the security view sends its attacks with,
 * as the battery of attacks on the devnet does: the ordinary builder would
 * refuse them before the node could.
 */
export function blindBuilder(chain: Chain): TxBuilder {
  let blind = blindBuilders.get(chain);
  if (blind === undefined) {
    blind = new TxBuilder({ network: NETWORK, provider: chain.reader, evaluator: null });
    blindBuilders.set(chain, blind);
  }
  return blind;
}

let clock: SlotClock | undefined;

/**
 * The slot clock of preprod. A MeshJS `TxBuilder` is one, and without a
 * provider it never touches the network.
 */
export function networkClock(): SlotClock {
  clock ??= new TxBuilder({ network: NETWORK });
  return clock;
}

// ---------------------------------------------------------------- accounts

/** Why a pasted text is not an account this app can read. */
export type AccountInputProblem =
  | "notJson"
  | "notAnAccount"
  | "wrongNetwork"
  | "addressMismatch"
  | "invalidParameters"
  | "blueprintMissing";

export class AccountInputError extends Error {
  readonly problem: AccountInputProblem;

  constructor(problem: AccountInputProblem, message: string) {
    super(message);
    this.name = "AccountInputError";
    this.problem = problem;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isHex = (value: unknown, bytes: number): value is string =>
  typeof value === "string" && new RegExp(`^[0-9a-f]{${bytes * 2}}$`).test(value);

function readOutRef(value: unknown): AccountParams["settingsSeed"] | null {
  if (!isRecord(value)) return null;
  const { txHash, outputIndex } = value;
  if (!isHex(txHash, 32)) return null;
  if (typeof outputIndex !== "number" || !Number.isSafeInteger(outputIndex) || outputIndex < 0) {
    return null;
  }
  return { txHash, outputIndex };
}

/** The six values that define an account, or null when `value` is not them. */
function readParams(value: unknown): AccountParams | null {
  if (!isRecord(value)) return null;
  const settingsSeed = readOutRef(value.settingsSeed);
  const walletSeed = readOutRef(value.walletSeed);
  const { owner, applyDelayMs, minPeriodMs, maxPermissions } = value;
  if (settingsSeed === null || walletSeed === null || !isHex(owner, 28)) return null;
  if (
    typeof applyDelayMs !== "number" ||
    typeof minPeriodMs !== "number" ||
    typeof maxPermissions !== "number"
  ) {
    return null;
  }
  return { owner, settingsSeed, applyDelayMs, walletSeed, minPeriodMs, maxPermissions };
}

function readAsset(value: unknown): AssetId | null {
  if (!isRecord(value)) return null;
  const { policyId, assetName } = value;
  if (!isHex(policyId, 28) || typeof assetName !== "string") return null;
  if (!/^([0-9a-f]{2}){0,32}$/.test(assetName)) return null;
  return { policyId, assetName };
}

const instances = new Map<string, AccountInstance>();

/** The scripts, hashes and addresses of an account: `instantiate`, kept. */
export function instanceOf(params: AccountParams): AccountInstance {
  const key = JSON.stringify(params);
  let instance = instances.get(key);
  if (instance === undefined) {
    instance = instantiate(params, NETWORK_ID);
    instances.set(key, instance);
  }
  return instance;
}

/**
 * An account from what a person pasted: the parameters of an account (what
 * the off-chain CLI keeps in `account.json`), or a whole deployment record
 * (`deployments/preprod.json`).
 *
 * Nothing of a record is taken on trust. Its scripts are derived again from
 * its parameters and this build's validators, and a deployment record whose
 * wallet, Settings, or delegate script hashes/addresses differ is refused: it
 * was made from other validators or parameters.
 *
 * @throws AccountInputError with the reason, for a text that is not an
 *   account of this network
 */
export function parseAccountRecord(text: string): AccountRecord {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new AccountInputError("notJson", "The text is not JSON");
  }
  if (!isRecord(json)) throw new AccountInputError("notAnAccount", "Not an account");

  const isDeployment = isRecord(json.parameters);
  if (isDeployment && typeof json.network === "string" && json.network !== NETWORK) {
    throw new AccountInputError("wrongNetwork", `The record is for ${json.network}`);
  }
  const params = readParams(isDeployment ? json.parameters : json);
  if (params === null) throw new AccountInputError("notAnAccount", "Not an account");

  let instance: AccountInstance;
  try {
    instance = instanceOf(params);
  } catch (error) {
    if (isOneSignError(error, "BLUEPRINT_MISSING")) {
      throw new AccountInputError("blueprintMissing", error.message);
    }
    throw new AccountInputError(
      "invalidParameters",
      error instanceof Error ? error.message : String(error),
    );
  }

  if (isDeployment) {
    const mismatch = (what: string, got: unknown, expected: string): void => {
      if (got !== expected) {
        throw new AccountInputError(
          "addressMismatch",
          `${what} says ${String(got)} and its parameters give ${expected}`,
        );
      }
    };
    if (isRecord(json.wallet)) {
      if (typeof json.wallet.address === "string") {
        mismatch("wallet.address", json.wallet.address, instance.wallet.address);
      }
      if ("policyId" in json.wallet) {
        mismatch("wallet.policyId", json.wallet.policyId, instance.wallet.scriptHash);
      }
    }
    if (isRecord(json.settings)) {
      mismatch("settings.address", json.settings.address, instance.settings.address);
      mismatch("settings.policyId", json.settings.policyId, instance.settings.policyId);
    }
    if (isRecord(json.scripts)) {
      const pull = isRecord(json.scripts.pullPermissions) ? json.scripts.pullPermissions : null;
      const dep = isRecord(json.scripts.ownerDeposit) ? json.scripts.ownerDeposit : null;
      mismatch(
        "scripts.pullPermissions.scriptHash",
        pull?.scriptHash,
        instance.pullPermissions.scriptHash,
      );
      mismatch(
        "scripts.pullPermissions.rewardAddress",
        pull?.rewardAddress,
        instance.pullPermissions.rewardAddress,
      );
      mismatch(
        "scripts.ownerDeposit.scriptHash",
        dep?.scriptHash,
        instance.ownerDeposit.scriptHash,
      );
      mismatch(
        "scripts.ownerDeposit.rewardAddress",
        dep?.rewardAddress,
        instance.ownerDeposit.rewardAddress,
      );
    }
  }
  return {
    address: instance.wallet.address,
    params,
    tusdm: isDeployment ? configuredTusdm(readAsset(json.tusdm)) : null,
  };
}

/** Whether a text is a Cardano payment address, by its looks alone. */
export function looksLikeAddress(text: string): boolean {
  return /^addr(_test)?1[02-9ac-hj-np-z]{20,}$/.test(text.trim());
}

// ----------------------------------------------------------------- reading

/**
 * Whether the UTxO that holds `unit` is at `address`, asked through the
 * provider's plain `get`, which reports a failure as a failure.
 */
async function isOnChain(reader: ChainReader, address: string, unit: string): Promise<boolean> {
  try {
    const found: unknown = await reader.get(`addresses/${address}/utxos/${unit}`);
    return Array.isArray(found) && found.length > 0;
  } catch (failure) {
    // Blockfrost answers 404 for an address the chain has never seen.
    if (/"status":\s*404\b|"status_code":\s*404\b/.test(String(failure))) return false;
    throw failure;
  }
}

/**
 * Make sure an account the library reported as missing really is. MeshJS's
 * Blockfrost provider answers an address it could not read with an empty
 * list, so a request that failed looks exactly like an account that does not
 * exist. Both UTxOs are asked for once more: when both are there, the first
 * answer was a failure of the provider, not the state of the chain.
 */
async function confirmAbsent(reader: ChainReader, instance: AccountInstance): Promise<void> {
  const [wallet, settings] = await Promise.all([
    isOnChain(reader, instance.wallet.address, instance.wallet.unit),
    isOnChain(reader, instance.settings.address, instance.settings.unit),
  ]);
  if (wallet && settings) {
    throw new Error("The provider answered an account with nothing, then with its UTxOs");
  }
}

/**
 * Read an account from the chain, as the views show it.
 *
 * @throws OneSignError ACCOUNT_NOT_FOUND when the account is not on preprod;
 *   ProviderBehindError when the provider keeps answering from before a
 *   transaction this page saw confirmed; whatever the provider throws when it
 *   cannot be reached
 */
export async function readAccount(chain: Chain, record: AccountRecord): Promise<AccountView> {
  const instance = instanceOf(record.params);
  const read = () => fetchAccountState(chain.reader, instance, chain.builder);
  let state: AccountState;
  try {
    // Not an answer from before a transaction this page just saw confirmed:
    // the screen must not go back in time (`lib/landed.ts`).
    state = await freshState(read, { attempts: 6, pollMs: 2_500 });
  } catch (error) {
    if (isOneSignError(error, "ACCOUNT_NOT_FOUND")) await confirmAbsent(chain.reader, instance);
    throw error;
  }
  const view = toAccountView(state, record.tusdm);
  const shortfalls = await Promise.all(
    state.permissions.map(async (p) =>
      p.charge.chargeable
        ? await pullAdaShortfall(chain.builder, state, p.index, p.charge.period).catch(() => 0n)
        : 0n,
    ),
  );
  if (shortfalls.some((s) => s > 0n)) {
    return {
      ...view,
      permissions: view.permissions.map((p, i) =>
        (shortfalls[i] ?? 0n) > 0n ? { ...p, adaShortfall: shortfalls[i] } : p,
      ),
    };
  }
  return view;
}

/** An account as the library read it, in the shape the views take. */
export function toAccountView(state: AccountState, tusdm: AssetId | null = null): AccountView {
  const { instance, members, pendingMembers } = state;
  const tusdmUnit = unitOf(tusdm ?? TUSDM);

  const tokens = Object.entries(state.tokens)
    .map(([unit, quantity]) => ({ token: tokenOf(unit, tusdm), quantity }))
    // tUSDM first: it is the money of the demo.
    .sort((a, b) => Number(b.token.unit === tusdmUnit) - Number(a.token.unit === tusdmUnit));

  return {
    address: instance.wallet.address,
    settingsAddress: instance.settings.address,
    owner: instance.params.owner,
    readAt: state.now,
    lovelace: state.lovelace,
    tusdm: state.tokens[tusdmUnit] ?? 0n,
    tokens,
    // `charge` is left out: it is only true at `state.now`, and the views
    // ask again every second (`chargeStatus`).
    permissions: state.permissions.map(({ charge: _atReadTime, ...permission }) => ({
      ...permission,
      token: tokenOf(unitOf(permission.asset), tusdm),
      planId: planOfMerchant(permission.puller)?.id ?? null,
    })),
    maxPermissions: instance.params.maxPermissions,
    minPeriodMs: instance.params.minPeriodMs,
    applyDelayMs: instance.params.applyDelayMs,
    members,
    pendingMembers:
      pendingMembers === null
        ? null
        : {
            applyAfter: pendingMembers.applyAfter,
            adds: pendingMembers.members.filter((member) => !members.includes(member)),
            removes: members.filter((member) => !pendingMembers.members.includes(member)),
          },
    lastTxHash: state.walletUtxo.input.txHash,
  };
}

// ------------------------------------------------------------------ charge

/**
 * What can be done with a permission at `now`: the library's `pullWindow`,
 * in the words of a screen. Chargeable now and until when, or the instant the
 * next period opens, or never again.
 *
 * @param now POSIX ms, on the chain's clock
 * @param options How the range of a charge is chosen: a merchant about to
 *   send one asks that enough of the period be left for it to land.
 */
export function chargeStatus(
  permission: Permission,
  now: number,
  slotClock: SlotClock = networkClock(),
  options: PullWindowOptions = {},
): ChargeView {
  const window = pullWindow(permission, now, slotClock, options);
  if (window.chargeable) {
    return {
      status: "chargeable",
      period: window.period,
      closesAt: Math.min(
        periodEnd(permission, window.period),
        permission.end ?? Number.POSITIVE_INFINITY,
      ),
    };
  }
  if (window.reason === "ended" || window.nextPeriod === null || window.chargeableFrom === null) {
    return { status: "ended" };
  }
  return {
    status: "waiting",
    reason: window.reason,
    nextPeriod: window.nextPeriod,
    opensAt: window.chargeableFrom,
  };
}

export { isOneSignError };
