import { Copy, Plus, QrCode as QrIcon, Trash2, UserPlus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { useDialogs } from "@/components/app/Dialogs";
import { QrCode } from "@/components/app/QrCode";
import { Modal } from "@/components/Modal";
import { useToasts } from "@/components/Toasts";
import { PLANS } from "@/config/plans";
import { useAccount } from "@/hooks/useAccount";
import { useChain } from "@/hooks/useChain";
import { useFormat } from "@/hooks/useFormat";
import { useHistory } from "@/hooks/useHistory";
import { useNow } from "@/hooks/useNow";
import { useSavedAccounts } from "@/hooks/useSavedAccounts";
import { useTx } from "@/hooks/useTx";
import { useWallet } from "@/hooks/useWallet";
import { useT } from "@/i18n";
import { accountsStore, replacesAnother } from "@/lib/accounts";
import { charge, minPullWindowMs } from "@/lib/actions";
import { business, plansOf, type StoredPlan, useBusiness } from "@/lib/business";
import { demoAccount } from "@/lib/demo";
import { listsDemoCustomer } from "@/lib/myAccount";
import { permissionMatchesPlan } from "@/lib/flows";
import { parseAmount } from "@/lib/format";
import { assetOfUnit, chargeStatus, DOLLARS, tokenOf, TTEST_TOKEN } from "@/lib/onesign";
import { cleanPlanName, codeFrom, decodeCustomer, PLAN_NAME_MAX, planUrl } from "@/lib/planLink";
import { dropQuery, useQuery } from "@/lib/router";
import { paymentKeyHashOf } from "@/lib/wallet";
import type { AccountRecord, ConnectedWallet } from "@/types";
import { Button } from "@/ui/Button";
import { Bone, Empty } from "@/ui/Card";
import { Field } from "@/ui/Field";
import { Notice, Reason } from "@/ui/Notice";
import { Status, type Tone } from "@/ui/Status";
import { FOCUS, SURFACE } from "@/ui/tokens";

import { MerchantBadge } from "./SubscriptionsPage";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const FREQUENCIES = [
  { id: "minute", ms: MINUTE },
  { id: "fiveMinutes", ms: 5 * MINUTE },
  { id: "day", ms: DAY },
  { id: "week", ms: 7 * DAY },
  { id: "month", ms: 30 * DAY },
] as const;

/** The plan's link, its QR, and the way to copy it. */
function ShareDialog({ plan, onClose }: { plan: StoredPlan | null; onClose(): void }) {
  const t = useT();
  const toasts = useToasts();
  const format = useFormat();
  const url = plan === null ? "" : planUrl(plan);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toasts.push({ kind: "success", title: t.common.copied });
    } catch {
      toasts.push({ kind: "error", title: t.wallet.copyFailed });
    }
  };
  return (
    <Modal
      open={plan !== null}
      onClose={onClose}
      title={t.business.plans.share}
      footer={
        <Button variant="primary" size="lg" block icon={<Copy />} onClick={copy}>
          {t.business.plans.copyLink}
        </Button>
      }
    >
      {plan !== null && (
        <div className="flex flex-col items-center gap-4 text-center">
          <div>
            <p className="text-heading text-ink">{plan.name}</p>
            <p className="text-body font-semibold text-ink-2">{format.price(plan.amount, plan.unit, plan.periodMs)}</p>
          </div>
          <QrCode text={url} label={t.business.plans.qr(plan.name)} className="size-52" />
          <p className="text-small text-ink-3">{t.business.plans.shareBody}</p>
          <p className="w-full break-all rounded-control bg-sunken px-3 py-2 text-left font-mono text-caption text-ink-2">{url}</p>
        </div>
      )}
    </Modal>
  );
}

/** "Nuevo plan": a name, a price and how often. */
function CreatePlanDialog({
  open,
  onClose,
  wallet,
  onCreated,
}: {
  open: boolean;
  onClose(): void;
  wallet: ConnectedWallet | null;
  onCreated(plan: StoredPlan): void;
}) {
  const t = useT();
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [frequency, setFrequency] = useState<(typeof FREQUENCIES)[number]["id"]>("month");
  const [unit, setUnit] = useState<string>(TTEST_TOKEN.unit);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    if (open) {
      setName("");
      setPrice("");
      setFrequency("month");
      setTried(false);
    }
  }, [open]);

  const clean = cleanPlanName(name);
  const nameProblem = clean.length === 0 ? t.business.plans.nameMissing : clean.length > PLAN_NAME_MAX ? t.business.plans.nameTooLong : null;
  const token = tokenOf(unit);
  const amount = parseAmount(price, token.decimals, t.locale);
  const priceProblem = amount === null || amount <= 0n ? t.business.plans.priceProblem : null;
  const merchantKeyHash = wallet === null ? null : paymentKeyHashOf(wallet.address);
  const blocked = wallet === null ? t.business.connect : merchantKeyHash === null ? t.tx.gate.noKey : null;

  const submit = () => {
    setTried(true);
    if (nameProblem !== null || priceProblem !== null || amount === null || wallet === null || merchantKeyHash === null) return;
    const stored = business.addPlan({
      name: clean,
      amount,
      unit,
      periodMs: FREQUENCIES.find((f) => f.id === frequency)!.ms,
      merchantKeyHash,
      payee: wallet.address,
    });
    if (stored !== null) onCreated(stored);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t.business.plans.add.title}
      footer={
        <div className="flex w-full flex-col gap-2">
          {blocked !== null && <Reason>{blocked}</Reason>}
          <Button variant="primary" size="lg" block disabled={blocked !== null} onClick={submit}>
            {t.business.plans.create}
          </Button>
        </div>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field
          label={t.business.plans.name}
          value={name}
          onChange={setName}
          placeholder={t.business.plans.namePlaceholder}
          first
          error={tried ? nameProblem : null}
        />
        <Field
          label={t.business.plans.price}
          value={price}
          onChange={setPrice}
          inputMode="decimal"
          placeholder="20"
          error={tried || price !== "" ? (price === "" && !tried ? null : priceProblem) : null}
        />
        <fieldset>
          <legend className="mb-1.5 text-small font-semibold text-ink">{t.business.plans.frequency}</legend>
          <div className="flex flex-wrap gap-2">
            {FREQUENCIES.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={frequency === option.id}
                onClick={() => setFrequency(option.id)}
                className={`rounded-full border px-3.5 py-2 text-small font-semibold transition-colors duration-150 ${FOCUS} ${
                  frequency === option.id ? "border-brand-ink bg-brand-soft text-brand-ink" : "border-line text-ink-2 hover:border-line-strong"
                }`}
              >
                {t.business.plans.frequencies[option.id]}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 text-small font-semibold text-ink">{t.business.plans.money}</legend>
          <div className="flex flex-wrap gap-2">
            {DOLLARS.map((option) => (
              <button
                key={option.unit}
                type="button"
                aria-pressed={unit === option.unit}
                onClick={() => setUnit(option.unit)}
                className={`rounded-full border px-3.5 py-2 text-small font-semibold transition-colors duration-150 ${FOCUS} ${
                  unit === option.unit ? "border-brand-ink bg-brand-soft text-brand-ink" : "border-line text-ink-2 hover:border-line-strong"
                }`}
              >
                {option.kind === "usdm" ? t.money.testDollars : t.money.testFaucet}
              </button>
            ))}
          </div>
        </fieldset>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** "Agregar un cliente": the link a subscriber's app gave them. */
function AddCustomerDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const t = useT();
  const toasts = useToasts();
  const [text, setText] = useState("");
  const code = codeFrom(text, "customer");
  const record = code === null ? null : decodeCustomer(code);
  const problem =
    text.trim() === ""
      ? null
      : record === null
        ? t.business.customers.invalid
        : replacesAnother(accountsStore.get(), record)
          ? t.business.customers.conflict
          : null;
  const submit = () => {
    if (record === null || problem !== null) return;
    accountsStore.save(record);
    business.addCustomer(record.address);
    toasts.push({ kind: "success", title: t.business.customers.added });
    setText("");
    onClose();
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t.business.customers.addTitle}
      footer={
        <Button variant="primary" size="lg" block disabled={record === null} onClick={submit}>
          {t.business.customers.add}
        </Button>
      }
    >
      <div className="flex flex-col gap-2">
        <Field
          label={t.business.customers.addLabel}
          value={text}
          onChange={setText}
          placeholder={t.business.customers.addPlaceholder}
          first
          error={problem}
          hint={t.business.customers.addHelp}
        />
      </div>
    </Modal>
  );
}

/** One customer: its subscription to one of the merchant's plans, and "Cobrar ahora". */
function CustomerCard({
  record,
  plans,
  wallet,
  removable,
}: {
  record: AccountRecord;
  plans: readonly StoredPlan[];
  wallet: ConnectedWallet;
  removable: boolean;
}) {
  const t = useT();
  const tx = useTx();
  const format = useFormat();
  const now = useNow();
  const { skew } = useChain();
  const query = useAccount(record);
  const account = query.status === "ready" ? query.account : null;
  const history = useHistory(record, account?.lastTxHash ?? null);
  const c = t.business.customers;

  const permission = account?.permissions.find((p) => wallet.keyHashes.includes(p.puller)) ?? null;
  const plan =
    permission === null
      ? null
      : (plans.find((candidate) =>
          permissionMatchesPlan(permission, { ...candidate, assetUnit: candidate.unit }),
        ) ?? null);

  if (query.status === "loading" || query.status === "idle") return <Bone className="h-36 rounded-card" />;
  if (account === null) return null;
  // The demo's account only shows to a merchant it has a subscription with.
  if (permission === null && !removable) return null;

  const label = c.name(record.address.slice(-4).toUpperCase());
  const status = permission === null ? null : chargeStatus(permission, now, undefined, { minWindowMs: minPullWindowMs(permission.periodMs) });
  const held = permission === null ? 0n : (account.tokens.find((a) => a.token.unit === permission.token.unit)?.quantity ?? 0n);
  const charging = permission !== null && tx.activity?.key === `charge:${permission.puller}`;
  const paid =
    permission === null || history.status !== "ready"
      ? null
      : history.history.entries
          .filter((e) => e.kind === "charge" && e.puller === permission.puller)
          .reduce((sum, e) => sum - (e.deltas.find((d) => d.token.unit === permission.token.unit)?.quantity ?? 0n), 0n);

  let standing: { tone: Tone; text: string } | null = null;
  let reason: string | null = null;
  if (permission !== null && plan !== null && status !== null) {
    if (status.status === "ended") standing = { tone: "neutral", text: c.status.ended };
    else if (!permission.pullerIsMember) {
      standing = { tone: "warn", text: c.status.activating };
      reason = c.reasons.activating;
    } else if (status.status === "waiting") {
      const when = format.when(status.opensAt, now);
      standing =
        status.reason === "alreadyCharged"
          ? { tone: "ok", text: c.status.charged(when) }
          : { tone: "neutral", text: c.status.waiting(when) };
      reason = c.reasons.waiting(when);
    } else if (held < permission.amount) {
      standing = { tone: "bad", text: c.status.noFunds };
      reason = c.reasons.noFunds(format.money(held, permission.token));
    } else if ((permission.adaShortfall ?? 0n) > 0n) {
      standing = { tone: "bad", text: c.status.noFunds };
      reason = c.reasons.noAda;
    } else {
      standing = { tone: "ok", text: c.status.ready };
    }
    if (reason === null && wallet.keyHashes.includes(record.params.owner)) reason = c.reasons.ownAccount;
    if (reason === null && status.status !== "ended") reason = tx.busy && !charging ? c.reasons.busy : tx.gate();
  }

  const doCharge = () => {
    if (permission === null || plan === null) return;
    const amount = format.money(plan.amount, tokenOf(plan.unit));
    void tx.run(
      { key: `charge:${permission.puller}`, title: c.charging(amount), success: c.charged(amount), record },
      (session) =>
        charge(session, record, () => Date.now() + skew, {
          payee: plan.payee,
          asset: assetOfUnit(plan.unit),
          amount: plan.amount,
          periodMs: plan.periodMs,
        }, permission.puller),
    );
  };

  return (
    <article className={`flex flex-col gap-3 p-5 ${SURFACE}`}>
      <header className="flex items-center gap-3">
        <MerchantBadge keyHash={record.address} name={label} size="size-10" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-body font-bold text-ink">{label}</p>
          <p className="truncate text-small text-ink-2">{plan?.name ?? "—"}</p>
        </div>
        {standing !== null && <Status tone={standing.tone}>{standing.text}</Status>}
      </header>

      {permission === null ? (
        <Notice kind="info">{c.noSubscription}</Notice>
      ) : plan === null ? (
        <Notice kind="warning">{c.notInPlan}</Notice>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 rounded-control bg-sunken p-3">
            <div>
              <dt className="text-caption text-ink-3">{c.plan}</dt>
              <dd className="text-small font-semibold text-ink">{format.price(plan.amount, plan.unit, plan.periodMs)}</dd>
            </div>
            <div>
              <dt className="text-caption text-ink-3">{c.totalCharged}</dt>
              <dd className="text-small font-semibold tabular-nums text-ink">
                {paid === null ? "…" : format.money(paid, tokenOf(plan.unit))}
              </dd>
            </div>
          </dl>
          {status?.status !== "ended" && (
            <div className="flex flex-col gap-2">
              <Button variant="primary" size="lg" block disabled={reason !== null && !charging} loading={charging} onClick={doCharge}>
                {c.charge(format.money(plan.amount, tokenOf(plan.unit)))}
              </Button>
              {reason !== null && !charging && <Reason>{reason}</Reason>}
            </div>
          )}
        </>
      )}
      {removable && (
        <Button variant="ghost" size="sm" icon={<Trash2 />} onClick={() => business.removeCustomer(record.address)} className="self-start">
          {c.remove}
        </Button>
      )}
    </article>
  );
}

export function BusinessPage() {
  const t = useT();
  const toasts = useToasts();
  const format = useFormat();
  const dialogs = useDialogs();
  const walletState = useWallet();
  const wallet = walletState.status === "connected" ? walletState.wallet : null;
  const saved = useSavedAccounts();
  const store = useBusiness();
  const customerCode = useQuery("customer");
  const [creating, setCreating] = useState(false);
  const [adding, setAdding] = useState(false);
  const [sharing, setSharing] = useState<StoredPlan | null>(null);
  const [removing, setRemoving] = useState<StoredPlan | null>(null);

  // A customer's link opened here adds the customer.
  useEffect(() => {
    if (customerCode === null) return;
    const record = decodeCustomer(customerCode);
    dropQuery("customer");
    if (record === null) {
      toasts.push({ kind: "error", title: t.business.customers.invalid });
      return;
    }
    // A link does not overwrite an account kept here with other parameters (OS-22).
    if (replacesAnother(accountsStore.get(), record)) {
      toasts.push({ kind: "error", title: t.business.customers.conflict });
      return;
    }
    accountsStore.save(record);
    business.addCustomer(record.address);
    toasts.push({ kind: "success", title: t.business.customers.added });
  }, [customerCode, toasts, t]);

  const plans = wallet === null ? [] : plansOf(store.plans, wallet.keyHashes);
  const customers = useMemo(() => {
    const listed = store.customers
      .map((address) => saved.accounts.find((record) => record.address === address))
      .filter((record): record is AccountRecord => record !== undefined)
      .map((record) => ({ record, removable: true }));
    // A wallet of its own sees its own customers, not the sample's.
    const demo = demoAccount();
    const demoMerchants = PLANS.map((plan) => plan.merchantKeyHash);
    if (
      demo !== null &&
      listsDemoCustomer(wallet?.keyHashes ?? null, demoMerchants) &&
      !listed.some(({ record }) => record.address === demo.address)
    ) {
      listed.push({ record: demo, removable: false });
    }
    return listed;
  }, [store.customers, saved.accounts, wallet]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-title text-ink">{t.business.title}</h1>
        <p className="text-body text-ink-2">{t.business.subtitle}</p>
      </div>

      {wallet === null ? (
        <Notice
          kind="info"
          action={
            <Button variant="primary" size="sm" onClick={() => dialogs.open("wallet")}>
              {t.header.connect}
            </Button>
          }
        >
          {t.business.connect}
        </Notice>
      ) : (
        <>
          <section aria-labelledby="plans-title" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <h2 id="plans-title" className="text-heading text-ink">
                {t.business.plans.title}
              </h2>
              <Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>
                {t.business.plans.add.title}
              </Button>
            </div>
            {plans.length === 0 ? (
              <div className={SURFACE}>
                <Empty
                  action={
                    <Button variant="secondary" icon={<Plus />} onClick={() => setCreating(true)}>
                      {t.business.plans.add.title}
                    </Button>
                  }
                >
                  {t.business.plans.empty}
                </Empty>
              </div>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {plans.map((plan) => (
                  <li key={plan.id} className={`flex flex-col gap-3 p-4 ${SURFACE}`}>
                    <div className="flex items-start gap-3">
                      <MerchantBadge keyHash={plan.merchantKeyHash + plan.id} name={plan.name} size="size-10" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-body font-bold text-ink">{plan.name}</p>
                        <p className="text-small font-semibold text-ink-2">{format.price(plan.amount, plan.unit, plan.periodMs)}</p>
                        {plan.demo === true && <p className="text-caption text-ink-3">{t.business.plans.demo}</p>}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="secondary" size="sm" icon={<QrIcon />} onClick={() => setSharing(plan)}>
                        {t.business.plans.share}
                      </Button>
                      {plan.demo !== true && (
                        <Button variant="ghost" size="sm" icon={<Trash2 />} onClick={() => setRemoving(plan)}>
                          {t.business.plans.remove}
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="customers-title" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <h2 id="customers-title" className="text-heading text-ink">
                {t.business.customers.title}
              </h2>
              <Button variant="secondary" icon={<UserPlus />} onClick={() => setAdding(true)}>
                {t.business.customers.add}
              </Button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {customers.map(({ record, removable }) => (
                <CustomerCard key={record.address} record={record} plans={plans} wallet={wallet} removable={removable} />
              ))}
            </div>
            {store.customers.length === 0 && <p className="text-small text-ink-3">{t.business.customers.empty}</p>}
          </section>
        </>
      )}

      <CreatePlanDialog
        open={creating}
        onClose={() => setCreating(false)}
        wallet={wallet}
        onCreated={(plan) => {
          setCreating(false);
          toasts.push({ kind: "success", title: t.business.plans.created });
          setSharing(plan);
        }}
      />
      <ShareDialog plan={sharing} onClose={() => setSharing(null)} />
      <AddCustomerDialog open={adding} onClose={() => setAdding(false)} />
      <Modal
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={t.business.plans.remove}
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button variant="secondary" onClick={() => setRemoving(null)}>
              {t.common.cancel}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (removing !== null) business.removePlan(removing.id);
                setRemoving(null);
              }}
            >
              {t.business.plans.remove}
            </Button>
          </div>
        }
      >
        <p className="text-body text-ink-2">{removing === null ? "" : t.business.plans.removeConfirm(removing.name)}</p>
      </Modal>
    </div>
  );
}
