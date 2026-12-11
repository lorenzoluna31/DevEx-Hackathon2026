import { Check, Play, Plus } from "lucide-react";
import { useState } from "react";

import { TUSDM } from "@/config/network";
import { type Plan, PLANS } from "@/config/plans";
import { useChain } from "@/hooks/useChain";
import { useFormat } from "@/hooks/useFormat";
import { useNow } from "@/hooks/useNow";
import { useTx } from "@/hooks/useTx";
import { useT } from "@/i18n";
import { type PlanTerms, subscribe } from "@/lib/actions";
import { planStart, SUBSCRIBE_STEPS, type SubscribeStage, subscribeStage, stepState } from "@/lib/flows";
import { formatCountdown, shorten } from "@/lib/format";
import { tusdmToken } from "@/lib/onesign";
import type { AccountRecord, AccountView } from "@/types";
import { Badge } from "@/ui/Badge";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { Notice, Soon } from "@/ui/Notice";
import { META, MONO } from "@/ui/tokens";

import { Modal } from "./Modal";
import { MerchantMark } from "./PermissionRow";
import { type Step, Stepper } from "./Stepper";

/** What a person subscribes to: the terms of a plan, and what to call it. */
export type SubscribeTerms = PlanTerms & { name: string };

type PlanCardProps = {
  plan: Plan;
  /** Where subscribing to it stands: `addPermission` when it was not begun. */
  stage: SubscribeStage;
  onSubscribe(plan: Plan): void;
};

/** A plan of a demo merchant: what it costs each period, and who charges it. */
export function PlanCard({ plan, stage, onSubscribe }: PlanCardProps) {
  const t = useT();
  const format = useFormat();
  const begun = stage !== "addPermission";
  return (
    <li className="flex flex-col gap-4 rounded-2xl border border-white/85 bg-white/60 p-4 shadow-[inset_0_1.5px_1px_rgba(255,255,255,0.9),0_6px_16px_-12px_rgba(15,23,42,0.18)]">
      <div className="flex items-center gap-3">
        <MerchantMark planId={plan.id} />
        <p className="min-w-0 flex-1 truncate font-bold text-[#0F172A]">{plan.name}</p>
        {stage === "done" ? (
          <Badge tone="pink" dot>
            {t.plans.subscribed}
          </Badge>
        ) : (
          begun && <Badge>{t.plans.inProgress}</Badge>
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
        icon={stage === "done" ? <Check /> : begun ? <Play /> : <Plus />}
        disabled={stage === "done"}
        onClick={() => onSubscribe(plan)}
      >
        {begun && stage !== "done" ? t.common.continue : t.plans.subscribe}
      </Button>
    </li>
  );
}

/**
 * Subscribing, step by step. It takes three transactions and a wait
 * (docs/design.md, deviation D2): the permission, the proposal that makes the
 * merchant a member of the wallet, the delay, and the apply.
 *
 * Where it stands is read from the account: a dialog opened on a subscription
 * left halfway shows what was done and goes on from there.
 */
export function SubscribeDialog({
  terms,
  account,
  record,
  onClose,
}: {
  /** What to subscribe to. Null closes the dialog. */
  terms: SubscribeTerms | null;
  /** The account that subscribes, or null when there is none yet. */
  account: AccountView | null;
  /** Its parameters. Without them the dialog only shows: sample data. */
  record: AccountRecord | null;
  onClose(): void;
}) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const tx = useTx();
  const { skew } = useChain();
  const [failure, setFailure] = useState<string | null>(null);

  const stage: SubscribeStage =
    terms === null || account === null ? "addPermission" : subscribeStage(account, terms.puller, now);
  const running = terms !== null && tx.activity?.key === `subscribe:${terms.puller}`;
  const pending = account?.pendingMembers ?? null;
  // The delay is a parameter of each account; the demo's accounts wait 60 s.
  const applyDelayMs = account?.applyDelayMs ?? 60_000;
  const words = t.subscribe.steps;
  const text = {
    addPermission: words.addPermission,
    propose: words.propose,
    wait: words.wait(format.duration(applyDelayMs)),
    apply: words.apply,
  };
  const steps: Step[] = SUBSCRIBE_STEPS.map((step) => ({
    ...text[step],
    state: stepState(SUBSCRIBE_STEPS, step, stage),
    aside:
      step === "wait" && stage === "wait" && pending !== null ? (
        <p className="text-sm font-bold tabular-nums text-[#0F172A]" role="timer">
          {t.permissions.pending.appliesIn(formatCountdown(pending.applyAfter - now))}
        </p>
      ) : undefined,
  }));

  // When period 0 starts: the permission's own start once it is on chain, and
  // until then the one it would be given now.
  const granted = account?.permissions.find((each) => each.puller === terms?.puller);
  const begins =
    terms === null
      ? null
      : granted !== undefined
        ? t.subscribe.startsAt(format.dateTime(granted.start))
        : (() => {
            const start = planStart(now, applyDelayMs, terms.periodMs);
            return t.subscribe.starts(format.clock(start), formatCountdown(start - now));
          })();

  const reason =
    account === null
      ? null
      : record === null
        ? t.merchant.reasons.sample
        : tx.gate({ owner: account.owner });
  const start = async () => {
    if (terms === null || record === null) return;
    setFailure(null);
    const result = await tx.run(
      {
        key: `subscribe:${terms.puller}`,
        title: t.subscribe.running(terms.name),
        success: t.subscribe.done(terms.name),
        record,
      },
      // The present on the chain's clock, at the moment each step is built.
      (session) => subscribe(session, record, terms, () => Date.now() + skew),
    );
    if (!result.ok && !result.error.quiet) setFailure(result.error.message);
  };
  const close = () => {
    setFailure(null);
    onClose();
  };

  return (
    <Modal
      open={terms !== null}
      onClose={close}
      title={t.subscribe.title(terms?.name ?? "")}
      size="wide"
      footer={
        <>
          {reason !== null && !running && stage !== "done" && <Soon>{reason}</Soon>}
          <Button variant="glass" onClick={close}>
            {stage === "done" ? t.common.close : t.common.cancel}
          </Button>
          {stage !== "done" && (
            <Button
              disabled={account === null || reason !== null}
              loading={running}
              onClick={start}
            >
              {stage === "addPermission" ? t.subscribe.submit : t.common.continue}
            </Button>
          )}
        </>
      }
    >
      {terms !== null && (
        <div className="flex flex-col gap-5">
          <p className="text-sm leading-6 text-slate-600">
            {t.subscribe.summary(
              format.token({ token: tusdmToken(record?.tusdm ?? TUSDM), quantity: terms.amount }),
              format.every(terms.periodMs),
            )}
          </p>
          {account === null && <Notice>{t.plans.needAccount}</Notice>}
          {stage === "done" ? (
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone="pink">
                <Check aria-hidden className="size-3.5" strokeWidth={3} />
                {t.plans.subscribed}
              </Badge>
              <p className="font-semibold text-[#0F172A]">{t.subscribe.active}</p>
            </div>
          ) : (
            account !== null && (
              <p className="text-sm leading-6 text-slate-600">
                {begins} {t.subscribe.signatures}
              </p>
            )
          )}
          <Stepper steps={steps} />
          {failure !== null && <Notice kind="error">{failure}</Notice>}
        </div>
      )}
    </Modal>
  );
}

/** The plans a person can subscribe to, and the stepper that subscribes. */
export function PlansCard({
  account,
  record,
  order,
  className,
}: {
  account: AccountView | null;
  record: AccountRecord | null;
  order?: number;
  className?: string;
}) {
  const t = useT();
  const now = useNow();
  const [chosen, setChosen] = useState<Plan | null>(null);
  return (
    <Card title={t.plans.title} order={order} className={className}>
      <ul className="grid gap-3 @lg:grid-cols-2">
        {PLANS.map((plan) => (
          <PlanCard
            key={plan.id}
            plan={plan}
            stage={
              account === null ? "addPermission" : subscribeStage(account, plan.merchantKeyHash, now)
            }
            onSubscribe={setChosen}
          />
        ))}
      </ul>
      <SubscribeDialog
        terms={
          chosen === null
            ? null
            : {
                name: chosen.name,
                puller: chosen.merchantKeyHash,
                payee: chosen.payee,
                amount: chosen.amount,
                periodMs: chosen.periodMs,
              }
        }
        account={account}
        record={record}
        onClose={() => setChosen(null)}
      />
    </Card>
  );
}
