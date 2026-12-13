import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useDialogs } from "@/components/app/Dialogs";
import { AutoCharge } from "@/components/AutoCharge";
import { cardColorFor } from "@/components/home/walletColors";
import { Modal } from "@/components/Modal";
import { TxProgress } from "@/components/TxProgress";
import { useFormat } from "@/hooks/useFormat";
import { useMyAccount } from "@/hooks/useMyAccount";
import { useNow } from "@/hooks/useNow";
import { useTx } from "@/hooks/useTx";
import { useT } from "@/i18n";
import { revoke, subscribe } from "@/lib/actions";
import { initialsOf } from "@/lib/format";
import { useQuery } from "@/lib/router";
import { leftovers, type Subscription, subscriptionsOf } from "@/lib/subscriptions";
import { Button } from "@/ui/Button";
import { Bone, Empty } from "@/ui/Card";
import { Detail } from "@/ui/Detail";
import { Disclosure } from "@/ui/Disclosure";
import { Notice, Reason } from "@/ui/Notice";
import { type ConfirmPoint, SlideToConfirm } from "@/ui/SlideToConfirm";
import { type Success, SuccessOverlay } from "@/ui/SuccessOverlay";
import { Status } from "@/ui/Status";
import { FOCUS, PROSE, SURFACE } from "@/ui/tokens";

/** The round initial of a merchant, in the colour of its card in the wallet. */
export function MerchantBadge({
  keyHash,
  name,
  size = "size-11",
  initials: given,
}: {
  keyHash: string;
  name: string;
  size?: string;
  /** What the badge says, when it is not the name's initials (an address's last characters). */
  initials?: string;
}) {
  const color = cardColorFor(keyHash);
  const initials = given ?? initialsOf(name);
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-full text-body font-bold ${size}`}
      // The card colours are data, as the wallet's are: an SVG paints them.
    >
      <svg viewBox="0 0 40 40" className="size-full">
        <defs>
          <linearGradient id={`badge-${keyHash}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={color.from} />
            <stop offset="1" stopColor={color.to} />
          </linearGradient>
        </defs>
        <circle cx="20" cy="20" r="20" fill={`url(#badge-${keyHash})`} />
        <text
          x="20"
          y="21"
          textAnchor="middle"
          dominantBaseline="middle"
          fill={color.ink}
          fontSize={initials.length > 1 ? "14" : "17"}
          fontWeight="700"
          fontFamily="inherit"
        >
          {initials}
        </text>
      </svg>
    </span>
  );
}

function CancelDialog({
  subscription,
  onClose,
}: {
  subscription: Subscription | null;
  onClose(): void;
}) {
  const t = useT();
  const tx = useTx();
  const format = useFormat();
  const { record } = useMyAccount();
  const puller = subscription?.permission.puller ?? null;
  const name = puller === null ? "" : format.merchant(puller);
  const gate = record === null ? t.tx.gate.connect : tx.gate({ owner: record.params.owner });
  const running = puller !== null && tx.activity?.key === `revoke:${puller}`;
  // A new slider for each try: one that failed comes back to its start.
  const [attempt, setAttempt] = useState(0);
  const [success, setSuccess] = useState<Success | null>(null);

  // The dialog stays open while the cancellation goes to the chain, and says
  // so; closed meanwhile, the cancellation goes on all the same.
  const confirm = async (point: ConfirmPoint) => {
    if (record === null || puller === null) return;
    const who = name;
    const result = await tx.run(
      { key: `revoke:${puller}`, title: t.cancel.running(who), success: t.cancel.done(who), record },
      (session) => revoke(session, record, puller),
    );
    if (result.ok) {
      onClose();
      setSuccess({ title: t.success.cancelled, body: t.success.cancelledBody(who), tone: "brand", point });
    } else {
      setAttempt((count) => count + 1);
    }
  };

  return (
    <>
      <Modal
        open={subscription !== null}
        onClose={onClose}
        title={t.cancel.title(name)}
        footer={
          <div className="flex w-full flex-col gap-3">
            {gate !== null && !running && <Reason>{gate}</Reason>}
            {running && tx.activity !== null && <TxProgress activity={tx.activity} />}
            <SlideToConfirm
              key={attempt}
              action={t.cancel.confirm}
              tone="danger"
              busy={running}
              status={tx.activity === null ? undefined : t.tx.phase[tx.activity.phase]}
              disabled={gate !== null && !running}
              onConfirm={(point) => void confirm(point)}
            />
            <Button variant="secondary" block onClick={onClose}>
              {t.cancel.keep}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-2">
          <p className={PROSE}>{t.cancel.body(name)}</p>
          <p className="text-small text-ink-3">{t.cancel.note}</p>
        </div>
      </Modal>
      <SuccessOverlay success={success} onClose={() => setSuccess(null)} />
    </>
  );
}

function SubscriptionCard({
  subscription,
  onCancel,
  focused,
}: {
  subscription: Subscription;
  onCancel(): void;
  focused: boolean;
}) {
  const t = useT();
  const tx = useTx();
  const format = useFormat();
  const now = useNow();
  const { record, owned } = useMyAccount();
  const ref = useRef<HTMLElement>(null);
  const { permission, state, dueNow, nextChargeAt, paidTotal } = subscription;
  // The bar runs to the next charge: when one is due, it is full.
  const progress = dueNow ? 1 : subscription.progress;
  const name = format.merchant(permission.puller);
  const price = format.price(permission.amount, permission.token.unit, permission.periodMs);
  const busyHere =
    tx.activity?.key === `revoke:${permission.puller}` || tx.activity?.key === `subscribe:${permission.puller}`;

  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focused]);
  // Arrived from the wallet, the card carries the name of the view transition
  // that brought it, and lets it go once it landed: the next change of page
  // takes it along with the rest.
  const [landing, setLanding] = useState(focused);
  useEffect(() => {
    if (!landing) return;
    const id = window.setTimeout(() => setLanding(false), 700);
    return () => window.clearTimeout(id);
  }, [landing]);

  const activate = () => {
    if (record === null) return;
    void tx.run(
      { key: `subscribe:${permission.puller}`, title: t.subscribe.working(name), success: t.subscribe.success(name), record },
      (session) =>
        subscribe(
          session,
          record,
          {
            puller: permission.puller,
            payee: permission.payee,
            amount: permission.amount,
            periodMs: permission.periodMs,
            asset: permission.asset,
          },
          () => Date.now(),
        ),
    );
  };

  const nextLabel =
    state === "ended"
      ? "—"
      : dueNow
        ? t.subscriptions.dueNow
        : nextChargeAt !== null
          ? format.when(nextChargeAt, now)
          : "—";

  return (
    <article
      ref={ref}
      aria-labelledby={`sub-${permission.puller}`}
      // The wallet card that was pressed becomes this one (`navigate`'s `shared`).
      style={landing ? { viewTransitionName: "subscription" } : undefined}
      className={`flex flex-col gap-4 p-5 transition-shadow duration-200 ${SURFACE} ${focused ? "ring-2 ring-brand-ink" : ""}`}
    >
      <header className="flex items-center gap-3">
        <MerchantBadge keyHash={permission.puller} name={name} />
        <div className="min-w-0 flex-1">
          <h2 id={`sub-${permission.puller}`} className="truncate text-heading text-ink">
            {name}
          </h2>
          <p className="text-body font-semibold text-ink-2">{price}</p>
        </div>
        {state === "activating" && <Status tone="warn">{t.business.customers.status.activating}</Status>}
        {state === "ended" && <Status tone="neutral">{t.business.customers.status.ended}</Status>}
      </header>

      {state === "active" && (
        <div>
          <div className="flex justify-between text-caption text-ink-3">
            <span>{t.subscriptions.untilNext}</span>
            <span>{dueNow ? t.subscriptions.dueNow : nextLabel}</span>
          </div>
          <div
            role="progressbar"
            aria-label={t.subscriptions.untilNext}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            className="mt-1.5 h-2 overflow-hidden rounded-full bg-sunken"
          >
            <div className="brand-gradient h-full rounded-full transition-[width] duration-200" style={{ width: `${Math.max(progress * 100, 3)}%` }} />
          </div>
        </div>
      )}
      {state === "active" && (
        <AutoCharge permission={permission} text={t.subscriptions.autoCharge(format.per(permission.periodMs))} />
      )}
      {state === "upcoming" && <p className="text-small text-ink-2">{t.subscriptions.startsAt(format.when(permission.start, now))}</p>}
      {state === "activating" && (
        <Notice
          kind="info"
          action={
            owned ? (
              <Button variant="secondary" size="sm" loading={busyHere} disabled={tx.busy && !busyHere} onClick={activate}>
                {t.subscriptions.activatingAction}
              </Button>
            ) : undefined
          }
        >
          {t.subscriptions.activating}
        </Notice>
      )}

      <dl className="grid grid-cols-3 gap-3 rounded-control bg-sunken p-3">
        <div>
          <dt className="text-caption text-ink-3">{t.subscriptions.nextCharge}</dt>
          <dd className="mt-0.5 text-small font-semibold text-ink">{nextLabel}</dd>
        </div>
        <div>
          <dt className="text-caption text-ink-3">{t.subscriptions.paidTotal}</dt>
          <dd className="mt-0.5 text-small font-semibold tabular-nums text-ink">{format.money(paidTotal, permission.token)}</dd>
        </div>
        <div>
          <dt className="text-caption text-ink-3">{t.subscriptions.since}</dt>
          <dd className="mt-0.5 text-small font-semibold text-ink">{format.dateTime(permission.start).split(",")[0]}</dd>
        </div>
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-3">
        {owned && state !== "ended" ? (
          <Button variant="dangerQuiet" loading={tx.activity?.key === `revoke:${permission.puller}`} disabled={tx.busy && !busyHere} onClick={onCancel}>
            {t.subscriptions.cancel}
          </Button>
        ) : (
          !owned && <Reason>{t.subscriptions.notYours}</Reason>
        )}
      </div>

      <Disclosure summary={t.common.moreDetails}>
        <div className="flex flex-col gap-3 pt-2">
          <Detail label={t.technical.merchantKey} value={permission.puller} copyLabel={t.technical.copy(t.technical.merchantKey)} />
          <Detail label={t.technical.payee} value={permission.payee} copyLabel={t.technical.copy(t.technical.payee)} />
          <Detail label={t.technical.asset} value={permission.token.unit} copyLabel={t.technical.copy(t.technical.asset)} />
          <Detail label={t.technical.amount} value={permission.amount.toString()} copyLabel={t.technical.copy(t.technical.amount)} />
          <Detail label={t.technical.period} value={`${permission.periodMs} ms`} copyLabel={t.technical.copy(t.technical.period)} />
          <Detail
            label={t.technical.member}
            value={permission.pullerIsMember ? t.technical.memberYes : t.technical.memberNo}
            copyLabel={t.technical.copy(t.technical.member)}
          />
        </div>
      </Disclosure>
    </article>
  );
}

export function SubscriptionsPage() {
  const t = useT();
  const tx = useTx();
  const format = useFormat();
  const dialogs = useDialogs();
  const now = useNow();
  const focus = useQuery("focus");
  const { record, account, query, owned, history } = useMyAccount();
  const [cancelling, setCancelling] = useState<Subscription | null>(null);
  const entries = history.status === "ready" ? history.history.entries : [];
  const subscriptions = account === null ? [] : subscriptionsOf(account, entries, now);
  const left = account === null ? [] : leftovers(account);

  const finishLeftover = (puller: string) => {
    if (record === null) return;
    const name = format.merchant(puller);
    void tx.run(
      { key: `revoke:${puller}`, title: t.subscriptions.leftoverRunning(name), success: t.subscriptions.leftoverDone(name), record },
      (session) => revoke(session, record, puller),
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-title text-ink">{t.subscriptions.title}</h1>
        <button
          type="button"
          onClick={() => dialogs.open("paste")}
          className={`flex items-center gap-3 rounded-full border border-dashed border-line-strong px-4 py-2 text-left transition-colors duration-150 hover:border-brand-ink hover:bg-brand-soft ${FOCUS}`}
        >
          <Plus aria-hidden className="size-5 text-brand-ink" />
          <span>
            <span className="block text-caption text-ink-3">{t.subscriptions.add.kicker}</span>
            <span className="block text-small font-bold text-ink">{t.subscriptions.add.title}</span>
          </span>
        </button>
      </div>

      {left.map((puller) => (
        <Notice
          key={puller}
          kind="info"
          action={
            owned ? (
              <Button variant="secondary" size="sm" disabled={tx.busy} onClick={() => finishLeftover(puller)}>
                {t.subscriptions.leftoverAction}
              </Button>
            ) : undefined
          }
        >
          {t.subscriptions.leftover(format.merchant(puller))}
        </Notice>
      ))}

      {query.status === "loading" || (record !== null && query.status === "idle") ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Bone className="h-64 rounded-card" />
          <Bone className="h-64 rounded-card" />
        </div>
      ) : subscriptions.length === 0 ? (
        <div className={SURFACE}>
          <Empty
            action={
              <Button variant="primary" onClick={() => dialogs.open("paste")}>
                {t.subscriptions.emptyAction}
              </Button>
            }
          >
            {t.subscriptions.empty}
          </Empty>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {subscriptions.map((subscription) => (
            <SubscriptionCard
              key={subscription.permission.puller}
              subscription={subscription}
              focused={focus === subscription.permission.puller}
              onCancel={() => setCancelling(subscription)}
            />
          ))}
        </div>
      )}
      <CancelDialog subscription={cancelling} onClose={() => setCancelling(null)} />
    </div>
  );
}
