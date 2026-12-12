import { Ban, HandCoins, Info, Trash2 } from "lucide-react";
import { useId } from "react";

import { termsMismatch } from "@off-chain/tx/pull.js";

import { useAccount } from "@/hooks/useAccount";
import { useChain } from "@/hooks/useChain";
import { useFormat } from "@/hooks/useFormat";
import { useHistory } from "@/hooks/useHistory";
import { useNow } from "@/hooks/useNow";
import { useSavedAccounts } from "@/hooks/useSavedAccounts";
import { type TxActivity, useTx } from "@/hooks/useTx";
import { useWallet } from "@/hooks/useWallet";
import { useT } from "@/i18n";
import { NETWORK_ID } from "@/config/network";
import { expectedTermsOf } from "@/config/plans";
import { accountsStore } from "@/lib/accounts";
import { charge as sendCharge, minPullWindowMs } from "@/lib/actions";
import { humanizeError } from "@/lib/errors";
import { formatCountdown, shorten } from "@/lib/format";
import { chargeStatus } from "@/lib/onesign";
import type {
  AccountView,
  ChargeView,
  ConnectedWallet,
  HistoryEntry,
  PermissionView,
} from "@/types";
import { Button, IconButton } from "@/ui/Button";
import { Bone, Card, Empty } from "@/ui/Card";
import { Notice } from "@/ui/Notice";
import { Status, type Tone } from "@/ui/Status";
import { CAPTION, FIGURE, HEADING, INPUT, LABEL, MONO, SURFACE } from "@/ui/tokens";

import { AccountDataForm } from "./AccountDataForm";
import { MerchantDetails, MerchantMark } from "./PermissionRow";
import { useToasts } from "./Toasts";
import { TxLink, TxProgress } from "./TxProgress";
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
  shortfallAda?: string,
): string | null {
  if (wallet === null) return t.merchant.reasons.connect;
  if (wallet.networkId !== NETWORK_ID) return t.tx.gate.wrongNetwork;
  if (!wallet.keyHashes.includes(permission.puller)) return t.errors.NO_PERMISSION;
  const expected = expectedTermsOf(permission.puller);
  if (expected !== undefined && termsMismatch(permission, expected) !== null) {
    return t.errors.TERMS_MISMATCH;
  }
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
  if (shortfallAda !== undefined) return t.merchant.reasons.insufficientAda(shortfallAda);
  return null;
}

/** Why the button next to it cannot be pressed: the words a room has to read. */
function Blocked({ id, children }: { id?: string; children: string }) {
  return (
    <p id={id} className="flex min-w-0 flex-1 basis-60 items-start gap-2 text-body text-ink-2">
      <Info aria-hidden className="mt-[0.1875rem] size-[1.125rem] shrink-0 text-ink-3" />
      {children}
    </p>
  );
}

/**
 * How much of a period has gone by, as a line that fills: the time a charge
 * has left is what is still empty. The countdown above it says the same in
 * figures, so this is for the eye alone.
 */
function PeriodBar({ gone, tone }: { gone: number; tone: "brand" | "ok" | "quiet" }) {
  const fill = { brand: "bg-brand-ink", ok: "bg-ok", quiet: "bg-ink-3" }[tone];
  return (
    <div aria-hidden className="mt-3 h-1.5 overflow-hidden rounded-full bg-line">
      <div
        className={`h-full rounded-full transition-[width] duration-1000 ease-linear motion-reduce:transition-none ${fill}`}
        style={{ width: `${Math.round(Math.min(1, Math.max(0, gone)) * 1000) / 10}%` }}
      />
    </div>
  );
}

type ChargePanelProps = {
  permission: PermissionView;
  account: AccountView;
  /** The merchant's wallet, when one is connected. */
  wallet: ConnectedWallet | null;
  /** Charges the current period. Without it the panel only shows: sample data. */
  onCharge?(permission: PermissionView): void;
  /** This permission's charge, while it is on its way: where it stands. */
  activity?: TxActivity | null;
  /** Whether another transaction of the page is on its way. */
  busy?: boolean;
};

/**
 * A permission, for the merchant that holds it: what it is worth, how long
 * the period in course has left, and the button that charges it. When it
 * cannot be charged the button is disabled and the reason is written next to
 * it: the same refusals the off-chain builder gives (`pullWindow`), asked
 * again every second. While a charge is on its way, where it stands is said
 * in the same place, with its hash.
 */
export function ChargePanel({
  permission,
  account,
  wallet,
  onCharge,
  activity = null,
  busy = false,
}: ChargePanelProps) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const reasonId = useId();
  const charging = activity !== null;
  // A charge needs enough of the period left to be signed and reach a block.
  const charge = chargeStatus(permission, now, undefined, {
    minWindowMs: minPullWindowMs(permission.periodMs),
  });
  const amount = format.token({ token: permission.token, quantity: permission.amount });
  const balance =
    account.tokens.find((each) => each.token.unit === permission.token.unit)?.quantity ?? 0n;
  const held = format.token({ token: permission.token, quantity: balance });

  const shortfallAda =
    permission.adaShortfall !== undefined && permission.adaShortfall > 0n
      ? format.ada(permission.adaShortfall)
      : undefined;
  const blocker = chargeBlocker(permission, charge, account, wallet, now, t, held, shortfallAda);
  const reason =
    blocker ??
    (onCharge === undefined ? t.merchant.reasons.sample : busy && !charging ? t.tx.gate.busy : null);
  const ready = charge.status === "chargeable" && permission.pullerIsMember;
  const words = t.merchant.permission;

  // How the permission stands, in a word.
  const standing: { tone: Tone; label: string } = ready
    ? { tone: "ok", label: words.chargeableNow }
    : charge.status === "ended"
      ? { tone: "neutral", label: t.permissions.badges.ended }
      : charge.status === "waiting" && charge.reason !== "notStarted" && permission.pullerIsMember
        ? charge.reason === "alreadyCharged"
          ? { tone: "ok", label: t.permissions.badges.charged }
          : { tone: "neutral", label: words.nextIn(formatCountdown(charge.opensAt - now)) }
        : { tone: "warn", label: t.permissions.badges.pending };

  // The period in course: when it closes, and how much of it has gone by.
  // Before the plan starts there is none, and the count runs to its start.
  const closes =
    charge.status === "chargeable"
      ? charge.closesAt
      : charge.status === "waiting"
        ? charge.opensAt
        : null;
  const begun = charge.status !== "waiting" || charge.reason !== "notStarted";
  const gone = closes === null || !begun ? 0 : 1 - (closes - now) / permission.periodMs;

  return (
    <li className={`overflow-hidden ${SURFACE}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 pt-5 sm:px-6">
        <MerchantMark planId={permission.planId} />
        <div className="min-w-0 flex-1 basis-40">
          <p className="truncate text-body font-semibold text-ink">
            {format.merchant(permission.puller)}
          </p>
          <p className="text-small text-ink-2">
            {t.permissions.amountEvery(amount, format.every(permission.periodMs))}
          </p>
        </div>
        <Status tone={standing.tone} live={ready} className="text-body!">
          <span className="tabular-nums">{standing.label}</span>
        </Status>
      </div>

      <dl className="grid gap-x-10 gap-y-5 px-5 pb-5 pt-5 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] sm:px-6">
        <div className="min-w-0">
          <dt className={CAPTION}>
            {charge.status === "chargeable"
              ? t.common.period(charge.period)
              : charge.status === "waiting"
                ? t.common.period(charge.nextPeriod)
                : t.permissions.nextCharge}
          </dt>
          <dd>
            <span
              role="timer"
              className="mt-0.5 block text-[2.25rem] font-semibold leading-[1.1] tracking-[-0.018em] tabular-nums text-ink"
            >
              {charge.status === "chargeable"
                ? words.closesIn(formatCountdown(charge.closesAt - now))
                : charge.status === "waiting"
                  ? words.nextIn(formatCountdown(charge.opensAt - now))
                  : t.permissions.status.ended}
            </span>
            {closes !== null && (
              <PeriodBar gone={gone} tone={ready ? "brand" : begun ? "ok" : "quiet"} />
            )}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className={CAPTION}>{words.balance}</dt>
          <dd className={`mt-0.5 ${FIGURE} text-ink`}>{held}</dd>
        </div>
      </dl>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-line bg-sunken px-5 py-4 sm:px-6">
        <Button
          size="lg"
          icon={<HandCoins />}
          disabled={reason !== null}
          loading={charging}
          onClick={() => onCharge?.(permission)}
          aria-describedby={reason === null ? undefined : reasonId}
        >
          {words.charge(amount)}
        </Button>
        {activity !== null ? (
          <div className="min-w-0 flex-1 basis-60">
            <TxProgress activity={activity} />
          </div>
        ) : (
          reason !== null && <Blocked id={reasonId}>{reason}</Blocked>
        )}
      </div>

      <div className="border-t border-line px-5 py-1.5 sm:px-6">
        <MerchantDetails puller={permission.puller} payee={permission.payee} />
      </div>
    </li>
  );
}

type NoPermissionProps = {
  /** The transaction that revoked this wallet's permission, when one was read. */
  revoked: HistoryEntry | null;
  /** Why there is nothing to charge, in the app's own sentence. */
  reason: string;
};

/**
 * The account holds no permission for the connected wallet. The button is
 * there and cannot be pressed, with the reason next to it; when the wallet
 * had a permission and the owner revoked it, the panel says so, with the
 * transaction that did it.
 */
export function NoPermissionPanel({ revoked, reason }: NoPermissionProps) {
  const t = useT();
  const format = useFormat();
  const reasonId = useId();
  const words = t.merchant.permission;
  return (
    <div className={`overflow-hidden ${SURFACE}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-5 sm:px-6">
        <span
          aria-hidden
          className={`flex size-10 shrink-0 items-center justify-center rounded-control border ${
            revoked === null ? "border-line bg-sunken text-ink-3" : "border-bad-line bg-bad-soft text-bad"
          }`}
        >
          <Ban className="size-[1.125rem]" />
        </span>
        <div className="min-w-0 flex-1 basis-56">
          <p className="text-[1.0625rem] font-semibold leading-6 text-ink">
            {revoked === null ? words.noneTitle : words.revokedTitle}
          </p>
          <p className="text-small text-ink-2">
            {revoked === null ? (
              words.noneBody
            ) : (
              <>
                {words.revokedBody(format.dateTime(revoked.time))}{" "}
                <TxLink txHash={revoked.txHash} label={t.history.openTx} />
              </>
            )}
          </p>
        </div>
        {revoked !== null && <Status tone="bad">{t.permissions.badges.revoked}</Status>}
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-line bg-sunken px-5 py-4 sm:px-6">
        <Button size="lg" icon={<HandCoins />} disabled aria-describedby={reasonId}>
          {words.chargeNothing}
        </Button>
        <Blocked id={reasonId}>{reason}</Blocked>
      </div>
    </div>
  );
}

/** The outline of a permission that is being read. */
function LoadingPermission() {
  const t = useT();
  return (
    <div role="status" aria-label={t.common.loading} className={`overflow-hidden ${SURFACE}`}>
      <div className="flex items-center gap-3 px-5 pt-5 motion-safe:animate-pulse sm:px-6">
        <Bone className="size-10 rounded-control" />
        <div className="flex flex-1 flex-col gap-2">
          <Bone className="h-3.5 w-40" />
          <Bone className="h-3 w-28" />
        </div>
      </div>
      <div className="px-5 pb-5 pt-6 motion-safe:animate-pulse sm:px-6">
        <Bone className="h-9 w-56" />
        <Bone className="mt-3 h-1.5" />
      </div>
      <div className="border-t border-line bg-sunken px-5 py-4 sm:px-6">
        <Bone className="h-12 w-44 rounded-control" />
      </div>
    </div>
  );
}

/** Which customer the merchant is looking at: one already loaded, or a new one. */
function CustomerCard({ className }: { className?: string }) {
  const t = useT();
  const saved = useSavedAccounts();
  const selectId = useId();
  const words = t.merchant.customer;
  const selected = saved.selected.merchant;

  return (
    <Card title={words.title} className={className}>
      <div className="flex flex-col gap-5">
        {saved.accounts.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={selectId} className={LABEL}>
              {words.label}
            </label>
            <div className="flex items-center gap-1">
              <select
                id={selectId}
                value={selected ?? ""}
                onChange={(event) => accountsStore.select("merchant", event.target.value || null)}
                className={`h-11 min-w-0 flex-1 cursor-pointer ${INPUT} ${MONO}`}
              >
                <option value="">{words.choose}</option>
                {saved.accounts.map((account) => (
                  <option key={account.address} value={account.address}>
                    {shorten(account.address, 14, 8)}
                  </option>
                ))}
              </select>
              {selected !== null && (
                <IconButton
                  label={words.remove}
                  onClick={() => {
                    if (window.confirm(t.account.confirmRemove)) accountsStore.remove(selected);
                  }}
                >
                  <Trash2 />
                </IconButton>
              )}
            </div>
          </div>
        )}
        <div className={saved.accounts.length > 0 ? "border-t border-line pt-4" : ""}>
          <AccountDataForm
            role="merchant"
            acceptAddress
            label={words.pasteLabel}
            placeholder={words.pastePlaceholder}
            help={words.help}
            rows={3}
          />
        </div>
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
  const mine =
    account?.permissions.filter((each) => connected !== null && connected.keyHashes.includes(each.puller)) ?? [];
  const shown = connected === null ? (account?.permissions ?? []) : mine;

  // The charge: `buildPull` of the off-chain library, signed by the merchant.
  // What the screen shows afterwards is read from the chain once it confirms.
  const charge = async (permission: PermissionView) => {
    if (record === null) return;
    const amount = format.token({ token: permission.token, quantity: permission.amount });
    const result = await tx.run(
      { key: `charge:${permission.puller}`, title: words.charging(amount), record },
      // The present on the chain's clock, each time the operation asks.
      (session) => sendCharge(session, record, () => Date.now() + skew, permission.puller),
    );
    if (result.ok) {
      const chargedAmount = format.token({
        token: permission.token,
        quantity: result.value.amount,
      });
      toasts.push({
        kind: "success",
        title: words.charged(chargedAmount, result.value.period),
        txHash: result.value.txHash,
      });
    }
  };

  // Whether the owner revoked this wallet's permission: the latest thing the
  // history says of it, read from the chain. A merchant that was revoked and
  // subscribed again is not shown as revoked.
  const latest =
    connected === null || history.status !== "ready"
      ? undefined
      : history.history.entries.find(
          (entry) =>
            connected.keyHashes.includes(entry.puller ?? "") &&
            (entry.kind === "permissionRevoked" || entry.kind === "permissionAdded"),
        );
  const revocation = latest?.kind === "permissionRevoked" ? latest : null;
  const loading = record !== null && (query.status === "loading" || query.status === "idle");

  return (
    <div className="grid items-start gap-5 lg:grid-cols-12">
      {/* The customer comes first for a keyboard and on a narrow screen; on a
          wide one it stands to the right of what the view is about. */}
      <CustomerCard className="lg:order-last lg:col-span-4" />

      <div className="flex min-w-0 flex-col gap-5 lg:col-span-8">
        <section aria-labelledby="permission-title" className="flex flex-col gap-3">
          <h2 id="permission-title" className={HEADING}>
            {connected === null ? words.all : words.title}
          </h2>
          {connected === null && <Notice>{words.connect}</Notice>}
          {record === null && (
            <div className={SURFACE}>
              <Empty>{t.merchant.customer.empty}</Empty>
            </div>
          )}
          {loading && <LoadingPermission />}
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
                <Button variant="secondary" size="sm" onClick={query.refresh} loading={query.refreshing}>
                  {t.common.retry}
                </Button>
              }
            >
              {humanizeError(query.error, t, now).message}
            </Notice>
          )}
          {account !== null && query.status === "ready" && query.refreshError !== null && (
            <Notice kind="warning">{t.account.stale}</Notice>
          )}
          {account !== null &&
            (shown.length > 0 ? (
              <ul className="flex flex-col gap-4">
                {shown.map((permission) => (
                  <ChargePanel
                    key={permission.puller}
                    permission={permission}
                    account={account}
                    wallet={connected}
                    onCharge={charge}
                    activity={
                      tx.activity?.key === `charge:${permission.puller}` ? tx.activity : null
                    }
                    busy={tx.busy}
                  />
                ))}
              </ul>
            ) : connected === null ? (
              <div className={SURFACE}>
                <Empty>{words.noneAtAll}</Empty>
              </div>
            ) : (
              <NoPermissionPanel
                revoked={revocation}
                // Until the history is read, only what is certain is said.
                reason={
                  account.permissions.length === 0 &&
                  revocation === null &&
                  history.status === "ready"
                    ? words.noneAtAll
                    : words.none
                }
              />
            ))}
        </section>

        {record !== null && (
          <HistoryCard
            query={history}
            title={t.merchant.charges.title}
            empty={t.merchant.charges.empty}
            filter={(entry) =>
              entry.kind === "charge" &&
              (connected === null || entry.puller === connected.keyHash)
            }
          />
        )}
      </div>
    </div>
  );
}
