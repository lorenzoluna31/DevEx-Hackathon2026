import { ArrowDownLeft, ArrowUpRight, ExternalLink, Plus, Repeat, Sparkles, X } from "lucide-react";
import { useState } from "react";

import { useDialogs } from "@/components/app/Dialogs";
import { Modal } from "@/components/Modal";
import { explorerTxUrl } from "@/config/network";
import { useFormat } from "@/hooks/useFormat";
import { useMyAccount } from "@/hooks/useMyAccount";
import { useNow } from "@/hooks/useNow";
import { useT } from "@/i18n";
import type { HistoryEntry } from "@/types";
import { Button } from "@/ui/Button";
import { Empty, SkeletonRows } from "@/ui/Card";
import { Detail } from "@/ui/Detail";
import { Disclosure } from "@/ui/Disclosure";
import { Notice } from "@/ui/Notice";
import { FOCUS, LINK, SURFACE } from "@/ui/tokens";

const ICON = {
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
function moneyOf(entry: HistoryEntry) {
  const dollars = entry.deltas.filter((d) => d.token.kind !== "ada");
  return dollars.length > 0 ? dollars : entry.kind === "payment" ? entry.deltas : [];
}

function EntryDetail({ entry, onClose }: { entry: HistoryEntry | null; onClose(): void }) {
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

export function ActivityPage() {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const dialogs = useDialogs();
  const title = useEntryTitle();
  const { history, record } = useMyAccount();
  const [open, setOpen] = useState<HistoryEntry | null>(null);

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-title text-ink">{t.activity.title}</h1>
      <section className={SURFACE} aria-label={t.activity.title}>
        {record === null || history.status === "idle" ? (
          <Empty
            action={
              <Button variant="primary" onClick={() => dialogs.open("topUp")}>
                {t.activity.emptyAction}
              </Button>
            }
          >
            {t.activity.empty}
          </Empty>
        ) : history.status === "loading" ? (
          <div className="p-5">
            <SkeletonRows rows={5} />
          </div>
        ) : history.status === "error" ? (
          <div className="p-5">
            <Notice
              kind="error"
              action={
                <Button variant="secondary" size="sm" onClick={history.retry}>
                  {t.common.retry}
                </Button>
              }
            >
              {t.activity.error}
            </Notice>
          </div>
        ) : history.history.entries.length === 0 ? (
          <Empty
            action={
              <Button variant="primary" onClick={() => dialogs.open("topUp")}>
                {t.activity.emptyAction}
              </Button>
            }
          >
            {t.activity.empty}
          </Empty>
        ) : (
          <ul className="divide-y divide-line">
            {history.history.entries.map((entry) => {
              const Icon = ICON[entry.kind];
              const money = moneyOf(entry);
              return (
                <li key={entry.txHash}>
                  <button
                    type="button"
                    onClick={() => setOpen(entry)}
                    className={`flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors duration-150 hover:bg-sunken sm:px-5 ${FOCUS}`}
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
                      <Icon aria-hidden className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body font-semibold text-ink">{title(entry)}</span>
                      <span className="block text-small text-ink-3">{format.when(entry.time, now)}</span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end">
                      {money.map((delta) => (
                        <span
                          key={delta.token.unit}
                          className={`text-body font-bold tabular-nums ${delta.quantity < 0n ? "text-ink" : "text-ok"}`}
                        >
                          {format.signedToken(delta)}
                        </span>
                      ))}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {history.status === "ready" && history.history.entries.length > 0 && (
        <p className="text-small text-ink-3">{t.activity.latest(history.history.entries.length)}</p>
      )}
      <EntryDetail entry={open} onClose={() => setOpen(null)} />
    </div>
  );
}
