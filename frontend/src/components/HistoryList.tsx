import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  ExternalLink,
  KeyRound,
  type LucideIcon,
  Send,
  Sparkles,
} from "lucide-react";

import { explorerTxUrl } from "@/config/network";
import { useFormat } from "@/hooks/useFormat";
import { useT } from "@/i18n";
import { shorten } from "@/lib/format";
import type { HistoryEntry, HistoryKind } from "@/types";
import { BTN_ICON, META, MONO } from "@/ui/tokens";

// What each kind of transaction looks like. A charge is pink: it is the
// permission at work. A revocation is dark with a red edge. The rest is blue
// or neutral.
const LOOK: Record<HistoryKind, { icon: LucideIcon; tile: string }> = {
  charge: { icon: ArrowUpRight, tile: "border-[#FBCFE8] bg-[#FCE7F3] text-[#BE185D]" },
  deposit: { icon: ArrowDownLeft, tile: "border-white/80 bg-[#0033AD]/10 text-[#0033AD]" },
  payment: { icon: Send, tile: "border-white/80 bg-slate-900/8 text-[#0F172A]" },
  created: { icon: Sparkles, tile: "border-white/80 bg-[#0033AD]/10 text-[#0033AD]" },
  permissionAdded: { icon: KeyRound, tile: "border-white/80 bg-[#0033AD]/10 text-[#0033AD]" },
  permissionRevoked: { icon: Ban, tile: "border-[#DC2626] bg-[#0F172A] text-[#DC2626]" },
  other: { icon: Activity, tile: "border-white/80 bg-slate-900/8 text-slate-600" },
};

/**
 * The transactions of a wallet, latest first: what each did, what moved, and
 * the way to see it on a block explorer.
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
        const { icon: Icon, tile } = LOOK[entry.kind];
        return (
          <li
            key={entry.txHash}
            className="flex items-center gap-3 border-b border-slate-900/6 py-3 first:pt-0 last:border-b-0 last:pb-0"
          >
            <span
              aria-hidden
              className={`flex size-10 shrink-0 items-center justify-center rounded-xl border ${tile}`}
            >
              <Icon className="size-[1.125rem]" strokeWidth={2.4} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold text-[#0F172A]">{titleOf(entry)}</p>
              <p className={`truncate ${META}`}>
                {format.dateTime(entry.time)}
                {entry.period !== null && <>, {t.common.period(entry.period).toLowerCase()}</>}{" "}
                <span className={`ml-1 text-slate-500 ${MONO}`}>{shorten(entry.txHash, 6, 4)}</span>
              </p>
            </div>
            {entry.deltas.length > 0 && (
              <p className="shrink-0 text-right text-sm font-bold leading-5 tabular-nums text-[#0F172A]">
                {entry.deltas.map((delta) => (
                  <span key={delta.token.unit} className="block">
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
              title={t.history.openTx}
              className={BTN_ICON}
            >
              <ExternalLink aria-hidden className="size-[1.125rem]" />
            </a>
          </li>
        );
      })}
    </ul>
  );
}
