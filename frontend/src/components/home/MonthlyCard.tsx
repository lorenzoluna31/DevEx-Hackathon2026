import { ChevronRight } from "lucide-react";

import { CountUpMoney } from "@/components/CountUpMoney";
import { MerchantBadge } from "@/components/pages/SubscriptionsPage";
import { useFormat } from "@/hooks/useFormat";
import { useT } from "@/i18n";
import { TTEST_TOKEN } from "@/lib/onesign";
import { go } from "@/lib/router";
import { recurringCost, type SubscriptionState } from "@/lib/subscriptions";
import type { PermissionView } from "@/types";
import { FOCUS, SURFACE } from "@/ui/tokens";

/** How many merchant faces the card shows before "+N". */
const FACES = 3;

export type MonthlyCardProps = {
  subscriptions: readonly {
    state: SubscriptionState;
    permission: Pick<PermissionView, "amount" | "periodMs" | "token" | "puller">;
  }[];
  /** The balance is hidden: the figure is too. */
  hidden: boolean;
};

/**
 * "Pagás por mes": what the running subscriptions cost together, with the
 * faces of their merchants, as one way into the subscriptions. Nothing when
 * no subscription is running: the wallet already says how to add the first.
 */
export function MonthlyCard({ subscriptions, hidden }: MonthlyCardProps) {
  const t = useT();
  const format = useFormat();
  const cost = recurringCost(subscriptions);
  if (cost === null) return null;
  const merchants = [
    ...new Set(subscriptions.filter((each) => each.state !== "ended").map((each) => each.permission.puller)),
  ];
  const faces = merchants.slice(0, FACES);
  const more = merchants.length - faces.length;
  const names = faces.map((puller) => format.merchant(puller)).join(", ");
  return (
    <a
      href="/subscriptions"
      onClick={go("subscriptions")}
      className={`group flex items-center gap-4 p-4 transition-[transform,border-color] duration-200 ease-standard hover:-translate-y-0.5 hover:border-line-strong motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:px-5 ${SURFACE} ${FOCUS}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-small font-medium text-ink-3">{t.home.monthly.title(format.per(cost.spanMs))}</span>
        <span className="mt-0.5 block text-figure tabular-nums text-ink">
          {hidden ? "••••" : <CountUpMoney id="home.monthly" quantity={cost.total} token={TTEST_TOKEN} />}
        </span>
      </span>
      <span aria-hidden className="flex shrink-0 items-center">
        {faces.map((puller, index) => (
          <span
            key={puller}
            className="rounded-full ring-2 ring-surface [&:not(:first-child)]:-ml-1.5"
            style={{ zIndex: FACES - index }}
          >
            <MerchantBadge keyHash={puller} name={format.merchant(puller)} size="size-10" />
          </span>
        ))}
        {more > 0 && (
          <span className="-ml-1.5 flex size-10 items-center justify-center rounded-full bg-brand-soft text-small font-bold tabular-nums text-brand-ink ring-2 ring-surface">
            +{more}
          </span>
        )}
      </span>
      <span className="sr-only">
        {names}
        {more > 0 ? ` ${t.home.monthly.more(more)}` : ""}. {t.home.monthly.open}
      </span>
      <ChevronRight
        aria-hidden
        className="size-5 shrink-0 text-ink-3 transition-transform duration-200 ease-standard group-hover:translate-x-0.5 motion-reduce:transition-none"
      />
    </a>
  );
}
