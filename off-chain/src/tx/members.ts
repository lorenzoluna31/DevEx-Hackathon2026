import type { TxBuilder } from "@meshsdk/core";
import {
  applyParts,
  proposalTiming,
  proposeParts,
  walletConfigToData,
} from "@contracts-library/meshjs";

import { isHash28Hex, toCbor } from "../codec.js";
import { OneSignError } from "../errors.js";
import type { AccountState } from "../state.js";
import { slotStart } from "../time.js";
import { buildUnsigned, type Payer, type UnsignedTx } from "./common.js";

// The wallet's `members`: who may sign a spend at all. They live in the
// account's Settings, a ContractsLibrary contract, and change in two steps:
// the owner proposes a new list, and applies it once the Settings' delay has
// passed. Both transactions are the library's own parts (`proposeParts`,
// `applyParts`), unchanged.
//
// A merchant charges only while it is a member: subscribing is
// `buildAddPermission`, then a proposal with the merchant added, then its
// apply. Revoking is `buildRevoke`, which takes effect at once, then a
// proposal without the merchant.
//
// This module has no Node-only dependencies.

/** How long a proposal stays valid when the caller does not say: 3 minutes. */
export const DEFAULT_PROPOSE_TTL_MS = 180_000;

/**
 * The list a new proposal starts from. A proposal replaces a pending one
 * without warning, so while a change is pending the next list is built from
 * it, not from the members in force.
 */
function proposalBase(state: AccountState): string[] {
  return state.pendingMembers?.members ?? state.members;
}

/** The members to propose so that `keyHash` becomes one. */
export function membersWith(state: AccountState, keyHash: string): string[] {
  const base = proposalBase(state);
  return base.includes(keyHash) ? base : [...base, keyHash];
}

/** The members to propose so that `keyHash` stops being one. */
export function membersWithout(state: AccountState, keyHash: string): string[] {
  return proposalBase(state).filter((member) => member !== keyHash);
}

export type ProposeMembersInput = {
  state: AccountState;
  /** The owner: pays the fee. */
  payer: Payer;
  /** The whole new list, the owner included. See `membersWith`. */
  members: string[];
  /**
   * How long the transaction stays valid, in ms. The delay before the apply
   * counts from the end of this window, so a shorter one applies sooner.
   */
  ttlMs?: number;
};

export type ProposeMembersTx = UnsignedTx & {
  members: string[];
  /** The earliest time (POSIX ms) the proposal can be applied. */
  applyAfter: number;
};

/**
 * Build the transaction that proposes a new `members` list, with threshold 1.
 *
 * @throws OneSignError INVALID_ARGUMENT for a list without the owner, who
 *   could then no longer use the wallet; MEMBERS_UNCHANGED for the list
 *   already in force, which the Settings validator refuses
 */
export async function buildProposeMembers(
  builder: TxBuilder,
  input: ProposeMembersInput,
): Promise<ProposeMembersTx> {
  const { state } = input;
  const { instance } = state;
  const owner = instance.params.owner;
  const allowed = new Set<string>([
    owner,
    ...state.members,
    ...state.permissions.map((p) => p.puller),
  ]);
  for (const member of input.members) {
    if (!isHash28Hex(member)) {
      throw new OneSignError(
        "INVALID_ARGUMENT",
        "Each member must be a 28-byte hash in lower-case hex",
      );
    }
    if (!allowed.has(member)) {
      throw new OneSignError(
        "INVALID_ARGUMENT",
        `Member ${member} is not the owner, a current member, or a permitted puller`,
      );
    }
  }
  if (!input.members.includes(owner)) {
    throw new OneSignError(
      "INVALID_ARGUMENT",
      "The owner must stay a member: without it the wallet refuses the owner's own spends",
    );
  }
  if (new Set(input.members).size !== input.members.length) {
    throw new OneSignError("INVALID_ARGUMENT", "A member is listed twice");
  }
  const newValue = walletConfigToData({ members: input.members, threshold: 1 });
  if (toCbor(newValue) === toCbor(state.settingsDatum.current)) {
    throw new OneSignError(
      "MEMBERS_UNCHANGED",
      "These are the members already in force: there is nothing to propose",
    );
  }

  const timing = {
    validFrom: slotStart(builder, state.now),
    applyDelay: instance.params.applyDelayMs,
    ttlMs: input.ttlMs ?? DEFAULT_PROPOSE_TTL_MS,
  };
  const parts = proposeParts({
    ...timing,
    script: instance.settings.script,
    settingsUtxo: state.settingsUtxo,
    datum: state.settingsDatum,
    newValue,
    proposeAuth: { kind: "key", hash: owner },
  });
  const tx = await buildUnsigned(builder, parts, input.payer);
  return { ...tx, members: input.members, applyAfter: proposalTiming(timing).nextApply };
}

export type ApplyMembersInput = {
  state: AccountState;
  /** The owner: pays the fee. */
  payer: Payer;
};

export type ApplyMembersTx = UnsignedTx & {
  /** The members in force once the transaction is on chain. */
  members: string[];
};

/**
 * Build the transaction that makes the pending `members` the ones in force.
 *
 * @throws OneSignError NO_PENDING_CHANGE when nothing was proposed;
 *   TOO_EARLY_TO_APPLY (`details.applyAfter`) while the delay has not passed
 */
export async function buildApplyMembers(
  builder: TxBuilder,
  input: ApplyMembersInput,
): Promise<ApplyMembersTx> {
  const { state } = input;
  const { instance } = state;
  const pending = state.pendingMembers;
  if (pending === null) {
    throw new OneSignError("NO_PENDING_CHANGE", "No change of members is pending");
  }
  const validFrom = slotStart(builder, state.now);
  if (validFrom < pending.applyAfter) {
    throw new OneSignError(
      "TOO_EARLY_TO_APPLY",
      `The pending members can be applied from ${new Date(pending.applyAfter).toISOString()}`,
      { applyAfter: pending.applyAfter },
    );
  }
  const parts = applyParts({
    script: instance.settings.script,
    settingsUtxo: state.settingsUtxo,
    datum: state.settingsDatum,
    validFrom,
    applyAuth: { kind: "key", hash: instance.params.owner },
  });
  const tx = await buildUnsigned(builder, parts, input.payer);
  return { ...tx, members: pending.members };
}
