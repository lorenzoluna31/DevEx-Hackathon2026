import { ArrowDownLeft, ArrowUpRight, ExternalLink, Plus, Repeat, Sparkles, X } from "lucide-react";
import type { ReactNode } from "react";

import { MerchantBadge } from "@/components/pages/SubscriptionsPage";
import { Modal } from "@/components/Modal";
import { explorerTxUrl } from "@/config/network";
import { useFormat } from "@/hooks/useFormat";
import { useNow } from "@/hooks/useNow";
import { useTx } from "@/hooks/useTx";
import { useT } from "@/i18n";
import type { HistoryEntry } from "@/types";
import { Detail } from "@/ui/Detail";
import { Disclosure } from "@/ui/Disclosure";
import { FOCUS, LINK } from "@/ui/tokens";

// The rows of the activity, the same on its page and on the home's sheet: who
// or what, when, how much, and a dot that says whether it went through.

export const ICON = {
  created: Sparkles,
  deposit: ArrowDownLeft,
  charge: Repeat,
  payment: ArrowUpRight,
  permissionAdded: Plus,
  permissionRevoked: X,
  other: Repeat,
} as const;

/** What a movement was, in a few words. */
export function useEntryTitle() {
  const t = useT();
  const format = useFormat();
  return (entry: HistoryEntry): string => {
    const k = t.activity.kinds;
    switch (entry.kind) {
      case "created":
        return k.created;
      case "deposit":
        return k.deposit;
      case "charge":
        return k.charge(format.merchant(entry.puller));
      case "payment":
        return entry.counterparty === null
          ? k.payment
          : k.paymentTo(`${entry.counterparty.slice(0, 12)}…${entry.counterparty.slice(-4)}`);
      case "permissionAdded":
        return k.subscribed(format.merchant(entry.puller));
      case "permissionRevoked":
        return k.cancelled(format.merchant(entry.puller));
      default:
        return k.other;
    }
  };
}

/** The money a movement moved, the account's ADA left out unless it is all there is. */
export function moneyOf(entry: HistoryEntry) {
  const dollars = entry.deltas.filter((d) => d.token.kind !== "ada");
  return dollars.length > 0 ? dollars : entry.kind === "payment" ? entry.deltas : [];
}

export type RowStatus = "done" | "pending" | "failed";

const DOT: Record<RowStatus, string> = {
  done: "bg-ok",
  pending: "bg-warn motion-safe:animate-pulse",
  failed: "bg-bad",
};

/** A round face with the dot of its status at the bottom right. */
function Face({ status, children }: { status: RowStatus; children: ReactNode }) {
  const t = useT();
  return (
    <span className="relative flex shrink-0">
      {children}
      <span
        role="img"
        aria-label={t.activity.status[status]}
        className={`absolute -bottom-0.5 -right-0.5 size-3.5 rounded-full ring-[2.5px] ring-surface ${DOT[status]}`}
      />
    </span>
  );
}

/** The face of a movement: its merchant's, or an icon of what it was. */
function EntryFace({ entry }: { entry: HistoryEntry }) {
  const format = useFormat();
  if (entry.puller !== null) {
    return <MerchantBadge keyHash={entry.puller} name={format.merchant(entry.puller)} size="size-10" />;
  }
  const Icon = ICON[entry.kind];
  return (
    <span aria-hidden className="flex size-10 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
      <Icon className="size-5" />
    </span>
  );
}

const ROW = "flex w-full items-center gap-3 px-4 py-3.5 text-left sm:px-5";

/** A movement on the chain: it went through. Pressing it opens its detail. */
export function ActivityRow({ entry, onOpen }: { entry: HistoryEntry; onOpen(entry: HistoryEntry): void }) {
  const format = useFormat();
  const now = useNow();
  const title = useEntryTitle();
  const money = moneyOf(entry);
  return (
    <button
      type="button"
      onClick={() => onOpen(entry)}
      className={`${ROW} transition-colors duration-150 hover:bg-sunken motion-reduce:transition-none ${FOCUS}`}
    >
      <Face status="done">
        <EntryFace entry={entry} />
      </Face>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-semibold text-ink">{title(entry)}</span>
        <span className="block text-small text-ink-3">{format.when(entry.time, now)}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end">
        {money.map((delta) => (
          <span
            key={delta.token.unit}
            className={`text-body font-bold tabular-nums ${delta.quantity < 0n ? "text-ink-2" : "text-ok"}`}
          >
            {format.signedToken(delta)}
          </span>
        ))}
      </span>
    </button>
  );
}

/** An operation of this page that is not on the chain yet, or did not go through. */
export function StatusRow({ status, title, detail }: { status: Exclude<RowStatus, "done">; title: string; detail: string }) {
  const Icon = status === "failed" ? X : Repeat;
  return (
    <div className={ROW}>
      <Face status={status}>
        <span aria-hidden className="flex size-10 items-center justify-center rounded-full bg-sunken text-ink-2">
          <Icon className="size-5" />
        </span>
      </Face>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-semibold text-ink">{title}</span>
        <span className={`block text-small ${status === "failed" ? "text-bad" : "text-ink-3"}`}>{detail}</span>
      </span>
    </div>
  );
}

/** What one movement did, with the way to see it on an explorer. */
export function EntryDetail({ entry, onClose }: { entry: HistoryEntry | null; onClose(): void }) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const title = useEntryTitle();
  return (
    <Modal open={entry !== null} onClose={onClose} title={entry === null ? "" : title(entry)}>
      {entry !== null && (
        <div className="flex flex-col gap-4">
          <p className="text-body text-ink-2">{format.when(entry.time, now)}</p>
          <ul className="flex flex-col gap-1">
            {entry.deltas.map((delta) => (
              <li key={delta.token.unit} className="flex justify-between text-body">
                <span className="text-ink-2">{format.tag(delta.token) ?? t.money.unknownToken}</span>
                <span className={`font-semibold tabular-nums ${delta.quantity < 0n ? "text-ink" : "text-ok"}`}>
                  {format.signedToken(delta)}
                </span>
              </li>
            ))}
          </ul>
          <a href={explorerTxUrl(entry.txHash)} target="_blank" rel="noreferrer" className={`inline-flex items-center gap-1.5 ${LINK}`}>
            {t.activity.openTx}
            <ExternalLink aria-hidden className="size-4" />
          </a>
          <Disclosure summary={t.technical.summary}>
            <div className="pt-2">
              <Detail label={t.technical.tx} value={entry.txHash} copyLabel={t.technical.copy(t.technical.tx)} />
            </div>
          </Disclosure>
        </div>
      )}
    </Modal>
  );
}

/**
 * The operation of this page that is on its way to the chain, or the last
 * one that did not go through, as rows above the movements read.
 */
export function StatusRows() {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const { activity, failed } = useTx();
  return (
    <>
      {activity !== null && (
        <li>
          <StatusRow status="pending" title={activity.title} detail={t.tx.phase[activity.phase]} />
        </li>
      )}
      {activity === null && failed !== null && (
        <li>
          <StatusRow
            status="failed"
            title={failed.title}
            detail={`${t.activity.status.failed} · ${format.when(failed.at, now)}`}
          />
        </li>
      )}
    </>
  );
}
