import { ExternalLink } from "lucide-react";

import { explorerTxUrl } from "@/config/network";
import { useFormat } from "@/hooks/useFormat";
import { useMyAccount } from "@/hooks/useMyAccount";
import { useNow } from "@/hooks/useNow";
import { useT } from "@/i18n";
import { DEMO_COLLECTED } from "@/lib/demo";
import { lastChargeOf } from "@/lib/subscriptions";
import type { PermissionView } from "@/types";
import { FOCUS } from "@/ui/tokens";

// On the sample account, the merchant whose plan a collector charges every
// 5 minutes (.github/workflows/collector.yml) says so, with its last charge:
// how long ago it was, and its page on the explorer. On any other account the
// same merchant charges only when it chooses to, and the line is not there.

/**
 * The line: `text`, which says who charges and how often, then the last
 * charge with a link to it. Nothing unless the account shown is the sample
 * one and a collector charges this merchant on it.
 */
export function AutoCharge({
  permission,
  text,
  className = "",
}: {
  permission: PermissionView;
  text: string;
  className?: string;
}) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const { isDemo, history } = useMyAccount();
  if (!isDemo || !DEMO_COLLECTED.includes(permission.puller)) return null;
  const last = lastChargeOf(history.status === "ready" ? history.history.entries : [], permission.puller);
  return (
    <p className={`text-small text-ink-3 ${className}`}>
      {text}
      {last !== null && (
        <>
          {" · "}
          <a
            href={explorerTxUrl(last.txHash)}
            target="_blank"
            rel="noreferrer"
            className={`inline-flex items-center gap-1 rounded-sm font-semibold text-brand-ink underline-offset-2 hover:underline ${FOCUS}`}
          >
            {t.subscriptions.lastCharge(format.ago(Math.max(0, now - last.time)))}
            <ExternalLink aria-hidden className="size-3.5" />
          </a>
        </>
      )}
    </p>
  );
}
