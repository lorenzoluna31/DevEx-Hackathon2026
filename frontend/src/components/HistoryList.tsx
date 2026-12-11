import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  ExternalLink,
  KeyRound,
  type LucideIcon,
  Plus,
  Send,
} from "lucide-react";

import { explorerTxUrl } from "@/config/network";
import { useFormat } from "@/hooks/useFormat";
import { useT } from "@/i18n";
import { shorten } from "@/lib/format";
import type { HistoryEntry, HistoryKind } from "@/types";
import { FOCUS } from "@/ui/tokens";

// What each kind of transaction is marked with: an icon and no box. What
// took a permission away is the one in red; the rest is ink.
const ICON: Record<HistoryKind, { icon: LucideIcon; colour: string }> = {
  charge: { icon: ArrowUpRight, colour: "text-ink-2" },
  deposit: { icon: ArrowDownLeft, colour: "text-ok" },
  payment: { icon: Send, colour: "text-ink-2" },
  created: { icon: Plus, colour: "text-ink-2" },
  permissionAdded: { icon: KeyRound, colour: "text-brand-ink" },
  permissionRevoked: { icon: Ban, colour: "text-bad" },
  other: { icon: Activity, colour: "text-ink-3" },
};

/**
 * The transactions of a wallet, latest first: what each did, when, what
 * moved, and the way to see it on a block explorer. The amounts line up on
 * the right, in tabular figures; what came in is told by its sign and its
 * colour. The hash is in the link, not in the row.
 */
export function HistoryList({ entries }: { entries: readonly HistoryEntry[] }) {
  const t = useT();
  const format = useFormat();

  const titleOf = (entry: HistoryEntry): string => {
    const kinds = t.history.kinds;
    switch (entry.kind) {
      case "charge":
        return kinds.charge(format.merchant(entry.puller));
      case "permissionAdded":
        return kinds.permissionAdded(format.merchant(entry.puller));
      case "permissionRevoked":
        return kinds.permissionRevoked(format.merchant(entry.puller));
      case "payment":
        return entry.counterparty === null
          ? kinds.payment
          : kinds.paymentTo(shorten(entry.counterparty, 12, 6));
      default:
        return kinds[entry.kind];
    }
  };

  return (
    <ul className="flex flex-col">
      {entries.map((entry) => {
        const { icon: Icon, colour } = ICON[entry.kind];
        return (
          <li
            key={entry.txHash}
            className="flex items-center gap-3 border-b border-line py-2.5 first:pt-0 last:border-b-0 last:pb-0"
          >
            <Icon aria-hidden className={`size-[1.125rem] shrink-0 ${colour}`} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-body font-medium text-ink">{titleOf(entry)}</p>
              <p className="truncate text-small tabular-nums text-ink-3">
                {format.dateTime(entry.time)}
                {entry.period !== null && <> · {t.common.period(entry.period)}</>}
              </p>
            </div>
            {entry.deltas.length > 0 && (
              <p className="shrink-0 text-right text-body font-semibold tabular-nums leading-5">
                {entry.deltas.map((delta) => (
                  <span
                    key={delta.token.unit}
                    className={`block ${delta.quantity > 0n ? "text-ok" : "text-ink"}`}
                  >
                    {format.signedToken(delta)}
                  </span>
                ))}
              </p>
            )}
            <a
              href={explorerTxUrl(entry.txHash)}
              target="_blank"
              rel="noreferrer"
              aria-label={`${t.history.openTx}: ${titleOf(entry)}`}
              title={`${t.history.openTx} · ${shorten(entry.txHash, 8, 6)}`}
              className={`-mr-2 inline-flex size-9 shrink-0 items-center justify-center rounded-control text-ink-3 transition-colors duration-[120ms] hover:bg-sunken hover:text-ink pointer-coarse:size-11 ${FOCUS}`}
            >
              <ExternalLink aria-hidden className="size-[1.125rem]" />
            </a>
          </li>
        );
      })}
    </ul>
  );
}
