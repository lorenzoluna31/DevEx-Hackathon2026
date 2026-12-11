import { ExternalLink } from "lucide-react";

import { explorerTxUrl } from "@/config/network";
import type { TxActivity } from "@/hooks/useTx";
import { useT } from "@/i18n";
import { shorten } from "@/lib/format";
import type { TxPhase } from "@/lib/tx";
import { FOCUS, MONO } from "@/ui/tokens";

// A transaction has four moments: it is built, the wallet signs it, the
// provider takes it, and it is looked for until it is in a block. Waiting
// for the chain's clock comes before any of them.
const MOMENT: Record<TxPhase, number> = {
  preparing: 0,
  waitingChain: 0,
  signing: 1,
  submitting: 2,
  confirming: 3,
};
const MOMENTS = 4;

/** The link to a transaction on the explorer, shown by the start and end of its hash. */
export function TxLink({ txHash, label }: { txHash: string; label: string }) {
  return (
    <a
      href={explorerTxUrl(txHash)}
      target="_blank"
      rel="noreferrer"
      title={label}
      aria-label={`${label}: ${txHash}`}
      className={`inline-flex items-center gap-1.5 rounded-sm text-brand-ink underline decoration-brand-line underline-offset-[3px] hover:decoration-brand-ink ${FOCUS}`}
    >
      <span className={MONO}>{shorten(txHash, 8, 6)}</span>
      <ExternalLink aria-hidden className="size-3.5" />
    </a>
  );
}

/**
 * Where the transaction of the page stands, said where the person is looking:
 * next to the button that sent it. The toast says the same from its corner;
 * this is the one a room can read. Nothing here is ahead of the chain: it is
 * the progress `useTx` reports, and the hash is the one that was built.
 */
export function TxProgress({ activity }: { activity: TxActivity }) {
  const t = useT();
  const at = MOMENT[activity.phase];
  return (
    <div
      role="status"
      data-tx-phase={activity.phase}
      className="flex min-w-0 flex-col gap-2 rounded-control border border-brand-line bg-brand-soft px-3.5 py-3"
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="text-body font-semibold text-ink">{t.tx.phase[activity.phase]}</p>
        {activity.txHash !== null && (
          <TxLink txHash={activity.txHash} label={t.common.viewInExplorer} />
        )}
      </div>
      {/* The four moments, as a line that fills. */}
      <div aria-hidden className="flex gap-1">
        {Array.from({ length: MOMENTS }, (_, index) => (
          <span
            key={index}
            className={`h-1 flex-1 rounded-full ${
              index < at
                ? "bg-brand-ink"
                : index === at
                  ? "bg-brand-ink motion-safe:animate-pulse"
                  : "bg-brand-line"
            }`}
          />
        ))}
      </div>
    </div>
  );
}
