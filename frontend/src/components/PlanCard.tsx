import { CircleCheck, Play, Plus } from "lucide-react";
import { useState } from "react";

import { unitOf } from "@off-chain/codec.js";

import { TUSDM } from "@/config/network";
import { type Plan, PLANS } from "@/config/plans";
import { useChain } from "@/hooks/useChain";
import { useFormat } from "@/hooks/useFormat";
import { useNow } from "@/hooks/useNow";
import { useTx } from "@/hooks/useTx";
import { useT } from "@/i18n";
import { type PlanTerms, subscribe } from "@/lib/actions";
import {
  permissionMatchesPlan,
  planStart,
  stepState,
  SUBSCRIBE_STEPS,
  type SubscribeStage,
  subscribeStage,
} from "@/lib/flows";
import { formatCountdown } from "@/lib/format";
import { tusdmToken } from "@/lib/onesign";
import type { AccountRecord, AccountView, TokenInfo } from "@/types";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { Notice, Reason } from "@/ui/Notice";
import { Status } from "@/ui/Status";
import { PROSE } from "@/ui/tokens";

import { Modal } from "./Modal";
import { MerchantDetails, MerchantMark } from "./PermissionRow";
import { type Step, Stepper } from "./Stepper";
import { TxProgress } from "./TxProgress";

/** What a person subscribes to: the terms of a plan, and what to call it. */
export type SubscribeTerms = PlanTerms & { name: string; token?: TokenInfo };

/** Full list of current and proposed members shown before signing a proposal (OS-11). */
export function MembersPreview({
  account,
  proposed,
}: {
  account: AccountView;
  proposed: readonly string[];
}) {
  const t = useT();
  const format = useFormat();
  const words = t.permissions.membersPreview;
  const known = new Set([
    account.owner,
    ...account.members,
    ...account.permissions.map((p) => p.puller),
  ]);
  const label = (key: string) =>
    key === account.owner ? words.owner : format.merchant(key);
  const unknown = proposed.filter((key) => !known.has(key));

  return (
    <div className="rounded-control border border-line bg-sunken px-3.5 py-2.5 text-small text-ink-2">
      <p>
        <span className="font-semibold text-ink">{words.current}:</span>{" "}
        {account.members.map(label).join(", ")}
      </p>
      <p className="mt-1">
        <span className="font-semibold text-ink">{words.proposed}:</span>{" "}
        {proposed.map(label).join(", ")}
      </p>
      {unknown.length > 0 && (
        <p className="mt-1 font-semibold text-danger">
          {words.unknown}: {unknown.map((k) => format.merchant(k)).join(", ")}
        </p>
      )}
    </div>
  );
}

type PlanCardProps = {
  plan: Plan;
  /** Where subscribing to it stands: `addPermission` when it was not begun. */
  stage: SubscribeStage;
  /** True when this merchant already holds a permission with different terms (OS-23). */
  otherTerms?: boolean;
  onSubscribe(plan: Plan): void;
};

/**
 * A plan of a demo merchant: what it costs each period, and the way to
 * subscribe. Who charges it and where it is paid are one press away.
 */
export function PlanCard({ plan, stage, otherTerms = false, onSubscribe }: PlanCardProps) {
  const t = useT();
  const format = useFormat();
  const begun = !otherTerms && stage !== "addPermission";
  return (
    <li data-plan-stage={otherTerms ? "otherTerms" : stage} className="py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
        <MerchantMark planId={plan.id} />
        <div className="min-w-0 flex-1 basis-36">
          <p className="truncate text-body font-semibold text-ink">{plan.name}</p>
          <span className="block text-small text-ink-2">
            <span className="font-semibold tabular-nums text-ink">
              {format.amount(plan.amount, 6)} tUSDM
            </span>{" "}
            {format.every(plan.periodMs)}
          </span>
        </div>
        {!otherTerms && stage === "done" ? (
          <Status>{t.plans.subscribed}</Status>
        ) : (
          begun && <Status tone="warn">{t.plans.inProgress}</Status>
        )}
        {!otherTerms && stage !== "done" && (
          <Button
            variant={begun ? "primary" : "secondary"}
            size="sm"
            icon={begun ? <Play /> : <Plus />}
            onClick={() => onSubscribe(plan)}
          >
            {begun ? t.common.continue : t.plans.subscribe}
          </Button>
        )}
      </div>
      {otherTerms && (
        <div className="mt-2">
          <Notice kind="warning">{t.plans.otherTerms}</Notice>
        </div>
      )}
      <div className="mt-1.5">
        <MerchantDetails puller={plan.merchantKeyHash} payee={plan.payee} />
      </div>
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
  const steps: Step[] = SUBSCRIBE_STEPS.map((step) => {
    return {
      ...text[step],
      state: stepState(SUBSCRIBE_STEPS, step, stage),
      aside:
        step === "wait" && stage === "wait" && pending !== null ? (
          <p className="text-heading tabular-nums text-ink" role="timer">
            {t.permissions.pending.appliesIn(formatCountdown(pending.applyAfter - now))}
          </p>
        ) : undefined,
    };
  });

  // When a permission is already on chain, show its actual on-chain terms (OS-23).
  const granted = account?.permissions.find((each) => each.puller === terms?.puller);
  const shownToken = granted?.token ?? terms?.token ?? tusdmToken(record?.tusdm ?? TUSDM);
  const shownAmount = granted?.amount ?? terms?.amount ?? 0n;
  const shownPeriodMs = granted?.periodMs ?? terms?.periodMs ?? 0;
  const baseMembers =
    account === null
      ? []
      : account.pendingMembers !== null
        ? [
            ...account.members.filter((m) => !account.pendingMembers!.removes.includes(m)),
            ...account.pendingMembers.adds,
          ]
        : account.members;
  const proposedMembers =
    terms === null
      ? baseMembers
      : baseMembers.includes(terms.puller)
        ? baseMembers
        : [...baseMembers, terms.puller];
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
          {reason !== null && !running && stage !== "done" && <Reason>{reason}</Reason>}
          <Button variant="secondary" onClick={close}>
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
          <p className={PROSE}>
            {t.subscribe.summary(
              format.token({ token: shownToken, quantity: shownAmount }),
              format.every(shownPeriodMs),
            )}
          </p>
          {account !== null && stage === "propose" && (
            <MembersPreview account={account} proposed={proposedMembers} />
          )}
          {account === null && <Notice kind="warning">{t.plans.needAccount}</Notice>}
          {stage === "done" ? (
            <div
              role="status"
              className="flex items-start gap-3 rounded-control border border-ok-line bg-ok-soft px-4 py-3.5"
            >
              <CircleCheck aria-hidden className="mt-0.5 size-6 shrink-0 text-ok" />
              <p className="text-[1.0625rem] font-semibold leading-6 text-ink">{t.subscribe.active}</p>
            </div>
          ) : (
            account !== null && (
              <p className="text-small text-ink-2">
                {begins} {t.subscribe.signatures}
              </p>
            )
          )}
          <Stepper steps={steps} />
          {running && tx.activity !== null && <TxProgress activity={tx.activity} />}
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
  className,
}: {
  account: AccountView | null;
  record: AccountRecord | null;
  className?: string;
}) {
  const t = useT();
  const now = useNow();
  const [chosen, setChosen] = useState<Plan | null>(null);
  return (
    <Card title={t.plans.title} hint={t.plans.hint} className={className}>
      <ul className="flex flex-col divide-y divide-line">
        {PLANS.map((plan) => {
          const existing = account?.permissions.find((p) => p.puller === plan.merchantKeyHash);
          const assetUnit = unitOf(record?.tusdm ?? TUSDM);
          const otherTerms =
            existing !== undefined &&
            !permissionMatchesPlan(existing, { ...plan, assetUnit });
          return (
            <PlanCard
              key={plan.id}
              plan={plan}
              stage={
                account === null ? "addPermission" : subscribeStage(account, plan.merchantKeyHash, now)
              }
              otherTerms={otherTerms}
              onSubscribe={setChosen}
            />
          );
        })}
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
