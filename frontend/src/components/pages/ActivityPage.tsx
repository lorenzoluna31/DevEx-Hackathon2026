import { useState } from "react";

import { ActivityRow, EntryDetail, StatusRows } from "@/components/activity/rows";
import { useDialogs } from "@/components/app/Dialogs";
import { useMyAccount } from "@/hooks/useMyAccount";
import { useT } from "@/i18n";
import { navigate } from "@/lib/router";
import type { HistoryEntry } from "@/types";
import { Button } from "@/ui/Button";
import { Empty, SkeletonRows } from "@/ui/Card";
import { Notice } from "@/ui/Notice";
import { SURFACE } from "@/ui/tokens";

export function ActivityPage() {
  const t = useT();
  const dialogs = useDialogs();
  const { history, record, empty } = useMyAccount();
  const [open, setOpen] = useState<HistoryEntry | null>(null);

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-title text-ink">{t.activity.title}</h1>
      <section className={SURFACE} aria-label={t.activity.title}>
        {empty ? (
          <Empty
            action={
              <Button variant="primary" onClick={() => navigate("start")}>
                {t.onboarding.steps.create.button}
              </Button>
            }
          >
            {t.activity.noAccount}
          </Empty>
        ) : record === null || history.status === "idle" ? (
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
            <StatusRows />
            {history.history.entries.map((entry) => (
              <li key={entry.txHash}>
                <ActivityRow entry={entry} onOpen={setOpen} />
              </li>
            ))}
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
