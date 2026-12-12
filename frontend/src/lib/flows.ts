import { unitOf } from "@off-chain/codec.js";

import type { AccountView, PermissionView } from "@/types";

// What takes several transactions, and where each one stands.
//
// Subscribing is `AddPermission`, then a proposal that makes the merchant a
// member of the wallet, then a wait, then its apply; revoking is `Revoke`,
// then a proposal without the merchant, the wait and the apply
// (docs/design.md, deviation D2). Nothing about a flow is kept in the
// browser: the step it stands at is read from the account as the chain holds
// it, so a flow left halfway goes on from there, on any device.
//
// This module is pure: data in, data out.

/**
 * How long after the user starts to subscribe the merchant can be expected to
 * be a member, the apply delay aside: the validity of the proposal (two
 * minutes), and the time its three transactions take to reach a block.
 * Subscribing took about four minutes on preprod with a delay of one
 * (docs/design.md, section 12.7).
 */
export const SUBSCRIBE_MARGIN_MS = 180_000;

/**
 * When period 0 of a new plan starts, POSIX ms: the first edge of a period
 * after `now + applyDelayMs + marginMs`, so that the first period is still
 * whole when the merchant can first charge it. A period that started with the
 * permission would be over, or nearly, before the apply.
 *
 * The edges are the multiples of the period since the epoch: a plan of five
 * minutes opens its periods at :00, :05, :10, whoever subscribes and when.
 */
export function planStart(
  now: number,
  applyDelayMs: number,
  periodMs: number,
  marginMs = SUBSCRIBE_MARGIN_MS,
): number {
  if (!Number.isSafeInteger(periodMs) || periodMs <= 0) {
    throw new RangeError("The period of a plan is a positive whole number of milliseconds");
  }
  const earliest = now + Math.max(0, applyDelayMs) + marginMs;
  // Strictly after: a period that opens at that very instant has no margin.
  return (Math.floor(earliest / periodMs) + 1) * periodMs;
}

/** What is left to do so that a merchant can charge: the next step, or none. */
export type SubscribeStage =
  /** The wallet holds no permission for the merchant. */
  | "addPermission"
  /** The permission is there; no change that adds the merchant is pending. */
  | "propose"
  /** The change that adds it is pending, and its delay has not passed. */
  | "wait"
  /** The change can be applied. */
  | "apply"
  /** The merchant has a permission and is a member: it can charge. */
  | "done";

/** What is left to do so that a merchant is out of the account. */
export type RevokeStage =
  /** The merchant still has its permission: it can charge. */
  | "revoke"
  /** The permission is gone; no change that removes the merchant is pending. */
  | "propose"
  /** The change that removes it is pending, and its delay has not passed. */
  | "wait"
  /** The change can be applied. */
  | "apply"
  /** No permission, and not a member: nothing is left of it. */
  | "done";

type Standing = Pick<AccountView, "permissions" | "members" | "pendingMembers">;

/**
 * Where subscribing to `puller` stands, from the account alone.
 *
 * A merchant that is a member with a permission can charge, whatever else is
 * pending: a change that would take it out is shown where it waits, and is
 * the owner's to apply or to leave.
 *
 * @param now POSIX ms on the chain's clock
 */
export function subscribeStage(account: Standing, puller: string, now: number): SubscribeStage {
  if (!account.permissions.some((permission) => permission.puller === puller)) {
    return "addPermission";
  }
  if (account.members.includes(puller)) return "done";
  const pending = account.pendingMembers;
  if (pending !== null && pending.adds.includes(puller)) {
    return now >= pending.applyAfter ? "apply" : "wait";
  }
  return "propose";
}

/**
 * Where revoking `puller` stands, from the account alone. The permission dies
 * with the first step: from `propose` on, the merchant cannot charge.
 *
 * A merchant that is not a member is done with, even while a change that
 * would add it is pending: the Settings refuses a proposal of the members
 * already in force, so that change cannot simply be taken back. Applied, it
 * makes a member without a permission, which `leftoverMembers` lists.
 *
 * @param now POSIX ms on the chain's clock
 */
export function revokeStage(account: Standing, puller: string, now: number): RevokeStage {
  if (account.permissions.some((permission) => permission.puller === puller)) return "revoke";
  if (!account.members.includes(puller)) return "done";
  const pending = account.pendingMembers;
  if (pending !== null && pending.removes.includes(puller)) {
    return now >= pending.applyAfter ? "apply" : "wait";
  }
  return "propose";
}

/**
 * The members that are left over: merchants still in the wallet's `members`
 * with no permission, which no pending change takes out. Being a member lets
 * such a merchant charge nothing; it is listed so that the owner can finish
 * removing it.
 */
export function leftoverMembers(account: Standing & Pick<AccountView, "owner">): string[] {
  const removed = account.pendingMembers?.removes ?? [];
  return account.members.filter(
    (member) =>
      member !== account.owner &&
      !removed.includes(member) &&
      !account.permissions.some((permission) => permission.puller === member),
  );
}

/** The order of the steps of each flow, as a stepper lists them. */
export const SUBSCRIBE_STEPS = ["addPermission", "propose", "wait", "apply"] as const;
export const REVOKE_STEPS = ["revoke", "propose", "wait", "apply"] as const;

/**
 * Whether an on-chain permission matches a plan's exact terms (puller, payee,
 * asset unit, amount, and period length). Prevents a custom permission for the
 * same merchant with different terms from posing as an active plan.
 */
export function permissionMatchesPlan(
  permission: Pick<PermissionView, "puller" | "payee" | "asset" | "amount" | "periodMs">,
  plan: { merchantKeyHash: string; payee: string; amount: bigint; periodMs: number; assetUnit: string },
): boolean {
  return (
    permission.puller === plan.merchantKeyHash &&
    permission.payee === plan.payee &&
    unitOf(permission.asset) === plan.assetUnit &&
    permission.amount === plan.amount &&
    permission.periodMs === plan.periodMs
  );
}

/** How a step of a flow stands, given the stage the flow is at. */
export function stepState<S extends string>(
  steps: readonly S[],
  step: S,
  stage: S | "done",
): "done" | "current" | "upcoming" {
  if (stage === "done") return "done";
  const at = steps.indexOf(stage);
  const index = steps.indexOf(step);
  return index < at ? "done" : index === at ? "current" : "upcoming";
}
