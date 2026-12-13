import { CircleCheck, Copy, ShieldCheck, Undo2 } from "lucide-react";
import { useState } from "react";

import { Onboarding, useOnboardingStep } from "@/components/app/Onboarding";
import { useToasts } from "@/components/Toasts";
import { TxProgress } from "@/components/TxProgress";
import { useFormat } from "@/hooks/useFormat";
import { useMyAccount } from "@/hooks/useMyAccount";
import { useTx } from "@/hooks/useTx";
import { useWallet } from "@/hooks/useWallet";
import { useT } from "@/i18n";
import { subscribe } from "@/lib/actions";
import { business } from "@/lib/business";
import { permissionMatchesPlan, type SubscribeStage } from "@/lib/flows";
import { assetOfUnit, tokenOf } from "@/lib/onesign";
import { customerUrl, decodePlan } from "@/lib/planLink";
import { navigate, useQuery } from "@/lib/router";
import { Button } from "@/ui/Button";
import { Notice, Reason } from "@/ui/Notice";
import { type ConfirmPoint, SlideToConfirm } from "@/ui/SlideToConfirm";
import { type Success, SuccessOverlay } from "@/ui/SuccessOverlay";
import { SURFACE } from "@/ui/tokens";

import { MerchantBadge } from "./SubscriptionsPage";

const CONFIRMATION: Record<SubscribeStage, number> = { addPermission: 1, propose: 2, wait: 2, apply: 3, done: 3 };

export function SubscribePage() {
  const t = useT();
  const tx = useTx();
  const toasts = useToasts();
  const { testWalletConnected } = useWallet();
  const format = useFormat();
  const code = useQuery("plan");
  const plan = code === null ? null : decodePlan(code);
  const { record, account, wallet } = useMyAccount();
  const step = useOnboardingStep(plan === null ? null : { unit: plan.unit, amount: plan.amount });
  const [onboarding, setOnboarding] = useState(false);
  const [stage, setStage] = useState<SubscribeStage | null>(null);
  const [total, setTotal] = useState(3);
  const [done, setDone] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // A new slider for each try; the price turns green once one is let go.
  const [attempt, setAttempt] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [success, setSuccess] = useState<Success | null>(null);

  if (plan === null) {
    return (
      <div className={`mx-auto max-w-lg p-6 ${SURFACE}`}>
        <h1 className="text-heading text-ink">{t.subscribe.invalidTitle}</h1>
        <p className="mt-2 text-body text-ink-2">{t.subscribe.invalidBody}</p>
        <Button className="mt-4" variant="secondary" onClick={() => navigate("home")}>
          {t.common.back}
        </Button>
      </div>
    );
  }

  const token = tokenOf(plan.unit);
  const existing = account?.permissions.find((p) => p.puller === plan.merchantKeyHash) ?? null;
  const same = existing !== null && permissionMatchesPlan(existing, { ...plan, assetUnit: plan.unit });
  const own = wallet !== null && wallet.keyHashes.includes(plan.merchantKeyHash);
  const tooShort = account !== null && plan.periodMs < account.minPeriodMs;
  const blocker = own
    ? t.subscribe.ownPlan
    : existing !== null && !same
      ? t.subscribe.otherTerms
      : tooShort && account !== null
        ? t.subscribe.tooShort(format.duration(account.minPeriodMs))
        : null;
  const running = tx.activity?.key === `subscribe:${plan.merchantKeyHash}`;
  const alreadyDone = same && existing?.pullerIsMember === true;

  const start = async (point: ConfirmPoint | null = null) => {
    setFailure(null);
    if (step !== "done") {
      setOnboarding(true);
      return;
    }
    const again = () => setAttempt((count) => count + 1);
    if (record === null || blocker !== null) return again();
    const gate = tx.gate({ owner: record.params.owner });
    if (gate !== null) {
      setFailure(gate);
      return again();
    }
    setConfirming(true);
    business.name(plan.merchantKeyHash, plan.name);
    setTotal(account?.members.includes(plan.merchantKeyHash) === true ? 1 : 3);
    const result = await tx.run(
      {
        key: `subscribe:${plan.merchantKeyHash}`,
        title: t.subscribe.working(plan.name),
        success: t.subscribe.success(plan.name),
        record,
      },
      (session) =>
        subscribe(
          session,
          record,
          {
            puller: plan.merchantKeyHash,
            payee: plan.payee,
            amount: plan.amount,
            periodMs: plan.periodMs,
            asset: assetOfUnit(plan.unit),
          },
          () => Date.now(),
          { onStage: setStage },
        ),
    );
    setStage(null);
    setConfirming(false);
    if (result.ok) {
      // A merchant in this same browser sees the new customer at once.
      if (business.get().plans.some((p) => p.merchantKeyHash === plan.merchantKeyHash)) {
        business.addCustomer(record.address);
      }
      setDone(true);
      setSuccess({ title: t.success.subscribed(plan.name), tone: "ok", point });
    } else {
      if (!result.error.quiet) setFailure(result.error.message);
      again();
    }
  };
  const overlay = <SuccessOverlay success={success} onClose={() => setSuccess(null)} />;

  if (done && record !== null) {
    const link = customerUrl(record.params);
    return (
      <div className={`mx-auto flex max-w-lg flex-col gap-5 p-6 text-center ${SURFACE}`}>
        {overlay}
        <CircleCheck aria-hidden className="mx-auto size-14 text-ok" />
        <div>
          <h1 className="text-title text-ink">{t.subscribe.success(plan.name)}</h1>
          <p className="mt-2 text-body text-ink-2">
            {t.subscribe.successBody(format.price(plan.amount, plan.unit, plan.periodMs))}
          </p>
        </div>
        <div className="rounded-control bg-sunken p-4 text-left">
          <p className="text-body font-semibold text-ink">{t.subscribe.notify}</p>
          <p className="mt-1 text-small text-ink-2">{t.subscribe.notifyBody}</p>
          <Button
            className="mt-3"
            variant="secondary"
            icon={<Copy />}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                toasts.push({ kind: "success", title: t.common.copied });
              } catch {
                toasts.push({ kind: "error", title: t.wallet.copyFailed });
              }
            }}
          >
            {t.subscribe.copyLink}
          </Button>
        </div>
        <Button variant="primary" size="lg" block onClick={() => navigate("subscriptions", { focus: plan.merchantKeyHash })}>
          {t.subscribe.goToSubscriptions}
        </Button>
      </div>
    );
  }

  const showOnboarding = onboarding && step !== "done";

  return (
    <div className="mx-auto grid max-w-4xl gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
      <section className={`mesh flex flex-col gap-5 p-6 ${SURFACE}`} aria-labelledby="plan-title">
        <p className="text-small font-semibold text-ink-3">{t.subscribe.pageTitle}</p>
        <div className="flex items-center gap-3">
          <MerchantBadge keyHash={plan.merchantKeyHash} name={plan.name} size="size-14" />
          <h1 id="plan-title" className="text-title text-ink">
            {plan.name}
          </h1>
        </div>
        <div>
          <p
            className={`text-display ${
              confirming ? "text-ok" : "text-ink"
            }`}
          >
            {format.money(plan.amount, token)}
          </p>
          <p className="text-heading text-ink-2">
            {format.per(plan.periodMs)} · <span className="text-small font-medium text-ink-3">{format.tag(token)}</span>
          </p>
        </div>
        <ul className="flex flex-col gap-2.5">
          <li className="flex items-start gap-2.5 text-body text-ink">
            <ShieldCheck aria-hidden className="mt-0.5 size-5 shrink-0 text-ok" />
            {t.subscribe.never}
          </li>
          <li className="flex items-start gap-2.5 text-body text-ink">
            <Undo2 aria-hidden className="mt-0.5 size-5 shrink-0 text-brand-ink" />
            {t.subscribe.anytime}
          </li>
        </ul>

        {alreadyDone ? (
          <Notice kind="success" action={<Button variant="secondary" size="sm" onClick={() => navigate("subscriptions")}>{t.subscribe.goToSubscriptions}</Button>}>
            {t.subscribe.already}
          </Notice>
        ) : (
          <div className="flex flex-col gap-2">
            {!showOnboarding && step === "done" && !running && blocker === null && (
              <p className="text-small font-medium text-ink-2">
                {/* The test wallet signs the whole operation once it is slid (lib/consent.ts). */}
                {t.onboarding.confirmations(testWalletConnected || account?.members.includes(plan.merchantKeyHash) === true ? 1 : 3)}
              </p>
            )}
            {running && stage !== null && (
              <p className="text-small font-semibold text-brand-ink" role="status">
                {t.onboarding.confirmOf(Math.min(CONFIRMATION[stage], total), total)}
                {stage === "wait" ? ` · ${t.onboarding.readyIn}` : ""}
              </p>
            )}
            {running && tx.activity !== null && <TxProgress activity={tx.activity} />}
            {step === "done" && blocker === null && !showOnboarding ? (
              <SlideToConfirm
                key={attempt}
                action={same ? t.subscribe.activatingContinue : t.subscribe.button}
                busy={running}
                status={tx.activity === null ? undefined : t.tx.phase[tx.activity.phase]}
                disabled={tx.busy && !running}
                onConfirm={(point) => void start(point)}
              />
            ) : (
              <Button
                variant="primary"
                size="lg"
                block
                disabled={blocker !== null || (tx.busy && !running) || showOnboarding}
                onClick={() => void start()}
              >
                {same ? t.subscribe.activatingContinue : t.subscribe.button}
              </Button>
            )}
            {blocker !== null && <Reason>{blocker}</Reason>}
            {step !== "done" && !showOnboarding && <p className="text-small text-ink-3">{t.subscribe.noAccountYet}</p>}
            {failure !== null && <Notice kind="error">{failure}</Notice>}
          </div>
        )}
      </section>

      {showOnboarding && (
        <div className="flex flex-col gap-3">
          <Onboarding need={{ unit: plan.unit, amount: plan.amount }} />
        </div>
      )}
      {onboarding && step === "done" && !running && !alreadyDone && (
        <Notice kind="success">{t.onboarding.backToPlan}</Notice>
      )}
      {overlay}
    </div>
  );
}
