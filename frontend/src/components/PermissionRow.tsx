import { Ban, Play, Store } from "lucide-react";
import type { ReactNode } from "react";

import { periodStart } from "@off-chain/time.js";

import { planById } from "@/config/plans";
import { useFormat } from "@/hooks/useFormat";
import { useNow } from "@/hooks/useNow";
import { useT } from "@/i18n";
import { formatCountdown, shorten } from "@/lib/format";
import { chargeStatus } from "@/lib/onesign";
import type { ChargeView, PermissionView } from "@/types";
import { Badge, type BadgeTone } from "@/ui/Badge";
import { Button } from "@/ui/Button";
import { META, MONO } from "@/ui/tokens";

/** The letters that stand for a merchant: those of its plan, without "Demo". */
export function monogramOf(name: string): string {
  return name
    .split(/\s+/)
    .filter((word) => word !== "Demo")
    .map((word) => word.charAt(0).toUpperCase())
    .join("")
    .slice(0, 2);
}

/** A merchant's mark: the letters of its plan, or a shop for one without a plan. */
export function MerchantMark({ planId }: { planId: string | null }) {
  const plan = planById(planId);
  return (
    <span
      aria-hidden
      className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-white/80 bg-[#0033AD]/8 text-sm font-extrabold text-[#0033AD] shadow-[inset_0_1.5px_1px_rgba(255,255,255,0.9)]"
    >
      {plan === undefined ? <Store className="size-5" /> : monogramOf(plan.name)}
    </span>
  );
}

/** The one word that says how a permission stands. */
function badgeOf(
  permission: PermissionView,
  charge: ChargeView,
  t: ReturnType<typeof useT>,
): { tone: BadgeTone; label: string } {
  const { badges } = t.permissions;
  if (charge.status === "ended") return { tone: "neutral", label: badges.ended };
  if (!permission.pullerIsMember) return { tone: "neutral", label: badges.pending };
  if (charge.status === "waiting") {
    return charge.reason === "notStarted"
      ? { tone: "neutral", label: badges.pending }
      : { tone: "pink", label: badges.charged };
  }
  return { tone: "pink", label: badges.active };
}

function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className={META}>{label}</p>
      <div className="mt-0.5 text-sm leading-5 text-[#0F172A]">{children}</div>
    </div>
  );
}

type PermissionRowProps = {
  permission: PermissionView;
  /** Asked for by the Revoke button. Without it the row has no button. */
  onRevoke?(permission: PermissionView): void;
  /**
   * Asked for by a permission whose merchant is not a member yet: the rest of
   * subscribing is still to be done.
   */
  onFinish?(permission: PermissionView): void;
};

/**
 * One permission of the wallet, for its owner: who may charge, how much and
 * how often, when the next charge can happen, and the way to take it back.
 *
 * "When" is `pullWindow` of the off-chain library, asked again every second:
 * the countdown runs to the start of the next period that can be charged.
 */
export function PermissionRow({ permission, onRevoke, onFinish }: PermissionRowProps) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const charge = chargeStatus(permission, now);
  const badge = badgeOf(permission, charge, t);
  const name = format.merchant(permission.puller);
  const status = t.permissions.status;

  let next: ReactNode;
  if (charge.status === "ended") {
    next = status.ended;
  } else if (!permission.pullerIsMember) {
    next = (
      <>
        <span className="font-semibold">{status.notMember}</span>
        <span className="block text-slate-500">{status.notMemberHint}</span>
      </>
    );
  } else if (charge.status === "chargeable") {
    next = (
      <>
        <span className="font-semibold">{status.chargeable}</span>
        <span className="block tabular-nums text-slate-500">
          {status.closesIn(formatCountdown(charge.closesAt - now))}
        </span>
      </>
    );
  } else {
    const countdown = formatCountdown(charge.opensAt - now);
    next = (
      <>
        <span className="text-lg font-bold tabular-nums">
          {charge.reason === "notStarted" ? status.startsIn(countdown) : status.opensIn(countdown)}
        </span>
        <span className="block text-slate-500">{t.common.period(charge.nextPeriod)}</span>
      </>
    );
  }

  return (
    <li className="rounded-2xl border border-white/85 bg-white/60 p-4 shadow-[inset_0_1.5px_1px_rgba(255,255,255,0.9),0_6px_16px_-12px_rgba(15,23,42,0.18)]">
      <div className="flex flex-wrap items-center gap-3">
        <MerchantMark planId={permission.planId} />
        <div className="min-w-0 flex-1 basis-40">
          <p className="truncate font-bold text-[#0F172A]">{name}</p>
          <p className="text-sm text-slate-600">
            {t.permissions.amountEvery(
              format.token({ token: permission.token, quantity: permission.amount }),
              format.every(permission.periodMs),
            )}
          </p>
        </div>
        <Badge tone={badge.tone} dot>
          {badge.label}
        </Badge>
      </div>

      <div className="mt-4 grid items-end gap-x-5 gap-y-3 @lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_auto]">
        <Cell label={t.permissions.nextCharge}>{next}</Cell>
        <Cell label={t.permissions.lastCharge}>
          {permission.lastPeriod < 0 ? (
            t.permissions.lastNever
          ) : (
            <>
              <span className="font-semibold">{t.common.period(permission.lastPeriod)}</span>
              <span className="block text-slate-500">
                {format.dateTime(periodStart(permission, permission.lastPeriod))}
              </span>
            </>
          )}
        </Cell>
        <div className="flex flex-wrap gap-2">
          {onFinish !== undefined && !permission.pullerIsMember && charge.status !== "ended" && (
            <Button size="sm" icon={<Play />} onClick={() => onFinish(permission)}>
              {t.permissions.finish}
            </Button>
          )}
          {onRevoke !== undefined && (
            <Button
              variant="revoke"
              size="sm"
              icon={<Ban className="text-[#DC2626]" strokeWidth={2.5} />}
              onClick={() => onRevoke(permission)}
            >
              {t.permissions.revoke}
            </Button>
          )}
        </div>
      </div>

      <p className={`mt-3 truncate text-slate-500 ${MONO}`} title={permission.puller}>
        {shorten(permission.puller, 10, 8)}
      </p>
    </li>
  );
}
