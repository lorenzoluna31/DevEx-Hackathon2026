import { Plus } from "lucide-react";
import { useState } from "react";

import { TUSDM } from "@/config/network";
import { type Plan, PLANS } from "@/config/plans";
import { useFormat } from "@/hooks/useFormat";
import { useT } from "@/i18n";
import { shorten } from "@/lib/format";
import { tusdmToken } from "@/lib/onesign";
import type { AccountView } from "@/types";
import { Badge } from "@/ui/Badge";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { Notice, Soon } from "@/ui/Notice";
import { META, MONO } from "@/ui/tokens";

import { Modal } from "./Modal";
import { MerchantMark } from "./PermissionRow";
import { type Step, Stepper } from "./Stepper";

type PlanCardProps = {
  plan: Plan;
  /** Whether the account already gave this merchant a permission. */
  subscribed: boolean;
  onSubscribe(plan: Plan): void;
};

/** A plan of a demo merchant: what it costs each period, and who charges it. */
export function PlanCard({ plan, subscribed, onSubscribe }: PlanCardProps) {
  const t = useT();
  const format = useFormat();
  return (
    <li className="flex flex-col gap-4 rounded-2xl border border-white/85 bg-white/60 p-4 shadow-[inset_0_1.5px_1px_rgba(255,255,255,0.9),0_6px_16px_-12px_rgba(15,23,42,0.18)]">
      <div className="flex items-center gap-3">
        <MerchantMark planId={plan.id} />
        <p className="min-w-0 flex-1 truncate font-bold text-[#0F172A]">{plan.name}</p>
        {subscribed && (
          <Badge tone="pink" dot>
            {t.plans.subscribed}
          </Badge>
        )}
      </div>

      <p className="flex flex-wrap items-baseline gap-x-2 text-[#0F172A]">
        <span className="text-3xl font-extrabold tracking-[-0.02em] tabular-nums">
          {format.amount(plan.amount, 6)}
        </span>
        <span className="font-semibold text-slate-500">tUSDM</span>
        <span className="text-sm text-slate-600">{format.every(plan.periodMs)}</span>
      </p>

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
        <dt className={META}>{t.plans.merchant}</dt>
        <dd className={`truncate text-slate-600 ${MONO}`} title={plan.merchantKeyHash}>
          {shorten(plan.merchantKeyHash, 8, 6)}
        </dd>
        <dt className={META}>{t.plans.payee}</dt>
        <dd className={`truncate text-slate-600 ${MONO}`} title={plan.payee}>
          {shorten(plan.payee, 14, 6)}
        </dd>
      </dl>

      <Button
        block
        className="mt-auto"
        icon={<Plus />}
        disabled={subscribed}
        onClick={() => onSubscribe(plan)}
      >
        {t.plans.subscribe}
      </Button>
    </li>
  );
}

/**
 * Subscribing, step by step. It takes three transactions and a wait
 * (docs/design.md, deviation D2): the permission, the proposal that makes the
 * merchant a member of the wallet, the delay, and the apply.
 */
export function SubscribeDialog({
  plan,
  account,
  onClose,
}: {
  plan: Plan | null;
  /** The account that subscribes, or null when there is none yet. */
  account: AccountView | null;
  onClose(): void;
}) {
  const t = useT();
  const format = useFormat();
  // The delay is a parameter of each account; the demo's accounts wait 60 s.
  const delay = format.duration(account?.applyDelayMs ?? 60_000);
  const words = t.subscribe.steps;
  const steps: Step[] = [
    { ...words.addPermission, state: "current" },
    { ...words.propose, state: "upcoming" },
    { ...words.wait(delay), state: "upcoming" },
    { ...words.apply, state: "upcoming" },
  ];
  return (
    <Modal
      open={plan !== null}
      onClose={onClose}
      title={t.subscribe.title(plan?.name ?? "")}
      size="wide"
      footer={
        <>
          <Soon>{t.common.availableIn6b}</Soon>
          <Button variant="glass" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button disabled>{t.subscribe.submit}</Button>
        </>
      }
    >
      {plan !== null && (
        <div className="flex flex-col gap-5">
          <p className="text-sm leading-6 text-slate-600">
            {t.subscribe.summary(
              format.token({ token: tusdmToken(TUSDM), quantity: plan.amount }),
              format.every(plan.periodMs),
            )}
          </p>
          {account === null && <Notice>{t.plans.needAccount}</Notice>}
          <Stepper steps={steps} />
        </div>
      )}
    </Modal>
  );
}

/** The plans a person can subscribe to, and the stepper that subscribes. */
export function PlansCard({
  account,
  order,
  className,
}: {
  account: AccountView | null;
  order?: number;
  className?: string;
}) {
  const t = useT();
  const [chosen, setChosen] = useState<Plan | null>(null);
  const pullers = new Set(account?.permissions.map((permission) => permission.puller));
  return (
    <Card title={t.plans.title} order={order} className={className}>
      <ul className="grid gap-3 @lg:grid-cols-2">
        {PLANS.map((plan) => (
          <PlanCard
            key={plan.id}
            plan={plan}
            subscribed={pullers.has(plan.merchantKeyHash)}
            onSubscribe={setChosen}
          />
        ))}
      </ul>
      <SubscribeDialog plan={chosen} account={account} onClose={() => setChosen(null)} />
    </Card>
  );
}
