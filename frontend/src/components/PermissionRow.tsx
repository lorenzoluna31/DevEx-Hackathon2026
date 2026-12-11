import { Ban, Play, Store } from "lucide-react";
import type { ReactNode } from "react";

import { periodStart } from "@off-chain/time.js";

import { explorerAddressUrl } from "@/config/network";
import { planById } from "@/config/plans";
import { useFormat } from "@/hooks/useFormat";
import { useNow } from "@/hooks/useNow";
import { useT } from "@/i18n";
import { formatCountdown } from "@/lib/format";
import { chargeStatus } from "@/lib/onesign";
import type { ChargeView, PermissionView } from "@/types";
import { Button } from "@/ui/Button";
import { Detail } from "@/ui/Detail";
import { Disclosure } from "@/ui/Disclosure";
import { Status, type Tone } from "@/ui/Status";
import { CAPTION, FIGURE } from "@/ui/tokens";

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
      className="flex size-10 shrink-0 items-center justify-center rounded-control border border-line bg-sunken text-small font-semibold text-ink-2"
    >
      {plan === undefined ? <Store className="size-[1.125rem]" /> : monogramOf(plan.name)}
    </span>
  );
}

/** The key of a merchant and where it is paid: what most people never read. */
export function MerchantDetails({ puller, payee }: { puller: string; payee: string }) {
  const t = useT();
  const words = t.technical;
  return (
    <Disclosure summary={words.summary}>
      <dl className="pb-1">
        <Detail label={words.merchantKey} value={puller} copyLabel={words.copy(words.merchantKey)} />
        <Detail
          label={words.payee}
          value={payee}
          copyLabel={words.copy(words.payee)}
          href={explorerAddressUrl(payee)}
          linkLabel={words.open(words.payee)}
        />
      </dl>
    </Disclosure>
  );
}

/** The one word that says how a permission stands. */
function statusOf(
  permission: PermissionView,
  charge: ChargeView,
  t: ReturnType<typeof useT>,
): { tone: Tone; label: string } {
  const { badges } = t.permissions;
  if (charge.status === "ended") return { tone: "neutral", label: badges.ended };
  if (!permission.pullerIsMember) return { tone: "warn", label: badges.pending };
  if (charge.status === "waiting") {
    return charge.reason === "notStarted"
      ? { tone: "warn", label: badges.pending }
      : { tone: "ok", label: badges.charged };
  }
  return { tone: "ok", label: badges.active };
}

function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className={CAPTION}>{label}</dt>
      <dd className="mt-0.5 text-body text-ink">{children}</dd>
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
  const standing = statusOf(permission, charge, t);
  const name = format.merchant(permission.puller);
  const status = t.permissions.status;

  let next: ReactNode;
  if (charge.status === "ended") {
    next = status.ended;
  } else if (!permission.pullerIsMember) {
    next = (
      <>
        <span className="font-semibold">{status.notMember}</span>
        <span className="block text-small text-ink-3">{status.notMemberHint}</span>
      </>
    );
  } else if (charge.status === "chargeable") {
    next = (
      <>
        <span className="font-semibold">{status.chargeable}</span>
        <span className="block text-small tabular-nums text-ink-3">
          {status.closesIn(formatCountdown(charge.closesAt - now))}
        </span>
      </>
    );
  } else {
    const countdown = formatCountdown(charge.opensAt - now);
    next = (
      <>
        <span className={`block ${FIGURE}`} role="timer">
          {charge.reason === "notStarted" ? status.startsIn(countdown) : status.opensIn(countdown)}
        </span>
        <span className="block text-small text-ink-3">{t.common.period(charge.nextPeriod)}</span>
      </>
    );
  }

  const canFinish = onFinish !== undefined && !permission.pullerIsMember && charge.status !== "ended";

  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <MerchantMark planId={permission.planId} />
        <div className="min-w-0 flex-1 basis-40">
          <p className="truncate text-body font-semibold text-ink">{name}</p>
          <p className="text-small text-ink-2">
            {t.permissions.amountEvery(
              format.token({ token: permission.token, quantity: permission.amount }),
              format.every(permission.periodMs),
            )}
          </p>
        </div>
        <Status tone={standing.tone}>{standing.label}</Status>
      </div>

      <div className="mt-3.5 flex flex-wrap items-end gap-x-8 gap-y-3">
        <dl className="grid min-w-0 flex-1 basis-72 grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-x-8">
          <Cell label={t.permissions.nextCharge}>{next}</Cell>
          <Cell label={t.permissions.lastCharge}>
            {permission.lastPeriod < 0 ? (
              <span className="text-ink-2">{t.permissions.lastNever}</span>
            ) : (
              <>
                <span className="font-semibold">{t.common.period(permission.lastPeriod)}</span>
                <span className="block text-small tabular-nums text-ink-3">
                  {format.dateTime(periodStart(permission, permission.lastPeriod))}
                </span>
              </>
            )}
          </Cell>
        </dl>
        {(canFinish || onRevoke !== undefined) && (
          <div className="flex flex-wrap gap-2">
            {canFinish && (
              <Button size="sm" icon={<Play />} onClick={() => onFinish?.(permission)}>
                {t.permissions.finish}
              </Button>
            )}
            {onRevoke !== undefined && (
              <Button
                variant="dangerQuiet"
                size="sm"
                icon={<Ban />}
                onClick={() => onRevoke(permission)}
              >
                {t.permissions.revoke}
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="mt-2">
        <MerchantDetails puller={permission.puller} payee={permission.payee} />
      </div>
    </li>
  );
}
