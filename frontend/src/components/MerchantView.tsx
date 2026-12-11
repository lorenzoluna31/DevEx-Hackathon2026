import { HandCoins, Trash2 } from "lucide-react";
import { useId } from "react";

import { useAccount } from "@/hooks/useAccount";
import { useChain } from "@/hooks/useChain";
import { useFormat } from "@/hooks/useFormat";
import { useHistory } from "@/hooks/useHistory";
import { useNow } from "@/hooks/useNow";
import { useSavedAccounts } from "@/hooks/useSavedAccounts";
import { useTx } from "@/hooks/useTx";
import { useWallet } from "@/hooks/useWallet";
import { useT } from "@/i18n";
import { NETWORK_ID } from "@/config/network";
import { accountsStore } from "@/lib/accounts";
import { charge as sendCharge, minPullWindowMs } from "@/lib/actions";
import { humanizeError } from "@/lib/errors";
import { formatCountdown, shorten } from "@/lib/format";
import { chargeStatus } from "@/lib/onesign";
import type { AccountView, ChargeView, ConnectedWallet, PermissionView } from "@/types";
import { Badge } from "@/ui/Badge";
import { Button, IconButton } from "@/ui/Button";
import { Card, Empty, Skeleton } from "@/ui/Card";
import { Notice } from "@/ui/Notice";
import { GLASS_INSET, INPUT, LABEL, META, MONO } from "@/ui/tokens";

import { AccountDataForm } from "./AccountDataForm";
import { MerchantMark } from "./PermissionRow";
import { useToasts } from "./Toasts";
import { HistoryCard, SetupCard } from "./WalletView";

/**
 * Why a permission cannot be charged right now, in the same words the
 * off-chain builder refuses with (`buildPull`), or null when it can.
 */
function chargeBlocker(
  permission: PermissionView,
  charge: ChargeView,
  account: AccountView,
  wallet: ConnectedWallet | null,
  now: number,
  t: ReturnType<typeof useT>,
  held: string,
): string | null {
  if (wallet === null) return t.merchant.reasons.connect;
  if (wallet.networkId !== NETWORK_ID) return t.tx.gate.wrongNetwork;
  if (wallet.keyHash !== permission.puller) return t.errors.NO_PERMISSION;
  if (charge.status === "ended") return t.errors.PERMISSION_ENDED;
  if (!permission.pullerIsMember) return t.merchant.reasons.notMember;
  if (charge.status === "waiting") {
    const countdown = formatCountdown(charge.opensAt - now);
    if (charge.reason === "notStarted") return t.errors.PERMISSION_NOT_STARTED(countdown);
    if (charge.reason === "periodEnding") return t.errors.PERIOD_ENDING(countdown);
    return t.errors.PERIOD_ALREADY_CHARGED(countdown);
  }
  const balance =
    account.tokens.find((amount) => amount.token.unit === permission.token.unit)?.quantity ?? 0n;
  if (balance < permission.amount) return t.merchant.reasons.insufficient(held);
  return null;
}

type ChargePanelProps = {
  permission: PermissionView;
  account: AccountView;
  /** The merchant's wallet, when one is connected. */
  wallet: ConnectedWallet | null;
  /** Charges the current period. Without it the panel only shows: sample data. */
  onCharge?(permission: PermissionView): void;
  /** Whether this permission's charge is on its way. */
  charging?: boolean;
  /** Whether another transaction of the page is on its way. */
  busy?: boolean;
};

/**
 * A permission, for the merchant that holds it: what it is worth, whether its
 * current period can be charged, and the button that charges it. When it
 * cannot be charged the button is disabled and the reason is written next to
 * it: the same refusals the off-chain builder gives (`pullWindow`), asked
 * again every second.
 */
export function ChargePanel({
  permission,
  account,
  wallet,
  onCharge,
  charging = false,
  busy = false,
}: ChargePanelProps) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const reasonId = useId();
  // A charge needs enough of the period left to be signed and reach a block.
  const charge = chargeStatus(permission, now, undefined, {
    minWindowMs: minPullWindowMs(permission.periodMs),
  });
  const amount = format.token({ token: permission.token, quantity: permission.amount });
  const balance =
    account.tokens.find((each) => each.token.unit === permission.token.unit)?.quantity ?? 0n;
  const held = format.token({ token: permission.token, quantity: balance });

  const blocker = chargeBlocker(permission, charge, account, wallet, now, t, held);
  const reason =
    blocker ??
    (onCharge === undefined ? t.merchant.reasons.sample : busy && !charging ? t.tx.gate.busy : null);
  const ready = charge.status === "chargeable" && permission.pullerIsMember;

  return (
    <li className="rounded-2xl border border-white/85 bg-white/60 p-4 shadow-[inset_0_1.5px_1px_rgba(255,255,255,0.9),0_6px_16px_-12px_rgba(15,23,42,0.18)] sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <MerchantMark planId={permission.planId} />
        <div className="min-w-0 flex-1 basis-40">
          <p className="truncate font-bold text-[#0F172A]">{format.merchant(permission.puller)}</p>
          <p className="text-sm text-slate-600">
            {t.permissions.amountEvery(amount, format.every(permission.periodMs))}
          </p>
        </div>
        {ready ? (
          <Badge tone="pink" dot pulse>
            {t.merchant.permission.chargeableNow}
          </Badge>
        ) : charge.status === "waiting" ? (
          <Badge>
            <span className="tabular-nums">
              {t.merchant.permission.nextIn(formatCountdown(charge.opensAt - now))}
            </span>
          </Badge>
        ) : (
          <Badge>{charge.status === "ended" ? t.permissions.badges.ended : t.permissions.badges.pending}</Badge>
        )}
      </div>

      <dl className="mt-4 grid gap-x-5 gap-y-3 @lg:grid-cols-3">
        <div className="min-w-0">
          <dt className={META}>
            {charge.status === "chargeable"
              ? t.common.period(charge.period)
              : charge.status === "waiting"
                ? t.common.period(charge.nextPeriod)
                : t.permissions.nextCharge}
          </dt>
          <dd className="mt-0.5 text-lg font-bold tabular-nums text-[#0F172A]">
            {charge.status === "chargeable"
              ? t.merchant.permission.closesIn(formatCountdown(charge.closesAt - now))
              : charge.status === "waiting"
                ? t.merchant.permission.nextIn(formatCountdown(charge.opensAt - now))
                : t.permissions.status.ended}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className={META}>{t.merchant.permission.balance}</dt>
          <dd className="mt-0.5 text-lg font-bold tabular-nums text-[#0F172A]">{held}</dd>
        </div>
        <div className="min-w-0">
          <dt className={META}>{t.merchant.permission.payee}</dt>
          <dd className={`mt-1.5 truncate text-slate-600 ${MONO}`} title={permission.payee}>
            {shorten(permission.payee, 12, 6)}
          </dd>
        </div>
      </dl>

      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          size="lg"
          icon={<HandCoins />}
          disabled={reason !== null}
          loading={charging}
          onClick={() => onCharge?.(permission)}
          aria-describedby={reason === null ? undefined : reasonId}
        >
          {t.merchant.permission.charge(amount)}
        </Button>
        {reason !== null && !charging && (
          <p
            id={reasonId}
            className="min-w-0 flex-1 basis-56 text-sm font-medium leading-5 text-slate-600"
          >
            {reason}
          </p>
        )}
      </div>
    </li>
  );
}

/** Which customer the merchant is looking at: one already loaded, or a new one. */
function CustomerCard({ order, className }: { order?: number; className?: string }) {
  const t = useT();
  const saved = useSavedAccounts();
  const selectId = useId();
  const words = t.merchant.customer;
  const selected = saved.selected.merchant;

  return (
    <Card title={words.title} order={order} className={className}>
      <div className="flex flex-col gap-5">
        {saved.accounts.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={selectId} className={LABEL}>
              {words.label}
            </label>
            <div className="flex items-center gap-2">
              <select
                id={selectId}
                value={selected ?? ""}
                onChange={(event) => accountsStore.select("merchant", event.target.value || null)}
                className={`h-12 min-w-0 flex-1 cursor-pointer ${INPUT} ${MONO}`}
              >
                <option value="">{words.choose}</option>
                {saved.accounts.map((account) => (
                  <option key={account.address} value={account.address}>
                    {shorten(account.address, 14, 8)}
                  </option>
                ))}
              </select>
              {selected !== null && (
                <IconButton label={words.remove} onClick={() => accountsStore.remove(selected)}>
                  <Trash2 />
                </IconButton>
              )}
            </div>
          </div>
        )}
        <AccountDataForm
          role="merchant"
          acceptAddress
          label={words.pasteLabel}
          placeholder={words.pastePlaceholder}
          help={words.help}
          rows={3}
        />
      </div>
    </Card>
  );
}

/**
 * "Merchant": the collector's side. The merchant connects its wallet, picks a
 * customer's Smart Wallet, sees its own permission and whether the current
 * period can be charged, and below, the charges it made.
 */
export function MerchantView() {
  const t = useT();
  const now = useNow();
  const format = useFormat();
  const toasts = useToasts();
  const tx = useTx();
  const wallet = useWallet();
  const { problem, hasBlueprint, skew } = useChain();
  const saved = useSavedAccounts();
  const record =
    saved.accounts.find((account) => account.address === saved.selected.merchant) ?? null;
  const query = useAccount(record);
  const account = query.status === "ready" ? query.account : null;
  const history = useHistory(record, account?.lastTxHash ?? null);

  if (!hasBlueprint || problem !== null) {
    return <SetupCard problem={problem} hasBlueprint={hasBlueprint} />;
  }

  const connected = wallet.status === "connected" ? wallet.wallet : null;
  const words = t.merchant.permission;
  // With a wallet connected, its own permission; without one, every
  // permission of the account, to look at.
  const mine = account?.permissions.filter((each) => each.puller === connected?.keyHash) ?? [];
  const shown = connected === null ? (account?.permissions ?? []) : mine;

  // The charge: `buildPull` of the off-chain library, signed by the merchant.
  // What the screen shows afterwards is read from the chain once it confirms.
  const charge = async (permission: PermissionView) => {
    if (record === null) return;
    const amount = format.token({ token: permission.token, quantity: permission.amount });
    const result = await tx.run(
      { key: `charge:${permission.puller}`, title: words.charging(amount), record },
      // The present on the chain's clock, each time the operation asks.
      (session) => sendCharge(session, record, () => Date.now() + skew),
    );
    if (result.ok) {
      toasts.push({
        kind: "success",
        title: words.charged(amount, result.value.period),
        txHash: result.value.txHash,
      });
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      <CustomerCard className="lg:col-span-5" />

      <Card
        title={connected === null ? words.all : words.title}
        order={1}
        className="lg:col-span-7"
      >
        <div className="flex flex-col gap-4">
          {connected === null && <Notice>{words.connect}</Notice>}
          {record === null && <Empty>{t.merchant.customer.empty}</Empty>}
          {record !== null && (query.status === "loading" || query.status === "idle") && (
            <Skeleton lines={3} />
          )}
          {query.status === "missing" && (
            <Notice kind="error" title={t.account.notFoundTitle}>
              {t.account.notFoundBody}
            </Notice>
          )}
          {query.status === "error" && (
            <Notice
              kind="error"
              title={t.account.errorTitle}
              action={
                <Button variant="glass" size="sm" onClick={query.refresh} loading={query.refreshing}>
                  {t.common.retry}
                </Button>
              }
            >
              {humanizeError(query.error, t, now).message}
            </Notice>
          )}
          {account !== null && query.status === "ready" && query.refreshError !== null && (
            <Notice kind="error">{t.account.stale}</Notice>
          )}
          {account !== null &&
            (shown.length === 0 ? (
              <div className={`p-4 text-sm leading-6 text-slate-600 ${GLASS_INSET}`}>
                {account.permissions.length === 0 ? words.noneAtAll : words.none}
              </div>
            ) : (
              <ul className="flex flex-col gap-3">
                {shown.map((permission) => (
                  <ChargePanel
                    key={permission.puller}
                    permission={permission}
                    account={account}
                    wallet={connected}
                    onCharge={charge}
                    charging={tx.activity?.key === `charge:${permission.puller}`}
                    busy={tx.busy}
                  />
                ))}
              </ul>
            ))}
        </div>
      </Card>

      {record !== null && (
        <HistoryCard
          query={history}
          order={2}
          className="lg:col-span-12"
          title={t.merchant.charges.title}
          empty={t.merchant.charges.empty}
          filter={(entry) =>
            entry.kind === "charge" &&
            (connected === null || entry.puller === connected.keyHash)
          }
        />
      )}
    </div>
  );
}
