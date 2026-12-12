import { ReceiptText } from "lucide-react";
import { useState } from "react";

import { useChain } from "@/hooks/useChain";
import { useAccount } from "@/hooks/useAccount";
import { type HistoryQuery, useHistory } from "@/hooks/useHistory";
import { useNow } from "@/hooks/useNow";
import { useTx } from "@/hooks/useTx";
import { useSavedAccounts } from "@/hooks/useSavedAccounts";
import { useT } from "@/i18n";
import { accountsStore } from "@/lib/accounts";
import { closeAccount } from "@/lib/actions";
import { humanizeError } from "@/lib/errors";
import type { ProviderProblem } from "@/lib/provider";
import type { AccountRecord, HistoryEntry } from "@/types";
import { Button } from "@/ui/Button";
import { Bone, Card, Empty, SkeletonRows } from "@/ui/Card";
import { Notice } from "@/ui/Notice";
import { CAPTION, SURFACE } from "@/ui/tokens";

import { AccountPanel } from "./AccountPanel";
import { HistoryList } from "./HistoryList";
import { NoAccountCard } from "./NoAccountCard";
import { PeriodsCard } from "./PeriodsCard";
import { PermissionsCard } from "./PermissionsCard";
import { PlansCard } from "./PlanCard";

/**
 * An account whose Smart Wallet is gone may have been closed halfway: its
 * Settings, and the ADA it holds, are still on chain. Its owner can finish.
 */
function FinishClose({ record }: { record: AccountRecord }) {
  const t = useT();
  const tx = useTx();
  const [failure, setFailure] = useState<string | null>(null);
  const reason = tx.gate({ owner: record.params.owner });
  if (reason !== null) return null;
  const running = tx.activity?.key === "close-account";
  const finish = async () => {
    setFailure(null);
    const result = await tx.run(
      { key: "close-account", title: t.account.close.running, success: t.account.close.done, record },
      (session) => closeAccount(session, record),
    );
    if (result.ok) accountsStore.remove(record.address);
    else if (!result.error.quiet) setFailure(result.error.message);
  };
  return (
    <Notice
      kind="info"
      title={t.account.close.finishTitle}
      action={
        <Button variant="secondary" size="sm" loading={running} onClick={finish}>
          {t.account.close.finish}
        </Button>
      }
    >
      {failure ?? t.account.close.finishBody}
    </Notice>
  );
}

/** What is missing before the app can read anything: a provider, or the validators. */
export function SetupCard({
  problem,
  hasBlueprint,
}: {
  problem: ProviderProblem | null;
  hasBlueprint: boolean;
}) {
  const t = useT();
  const providerWords =
    problem === null
      ? null
      : problem.problem === "unknownProvider"
        ? t.setup.unknownProvider(problem.value)
        : t.setup[problem.problem];
  return (
    <div className="flex max-w-[44rem] flex-col gap-3">
      {!hasBlueprint && (
        <Notice kind="error" title={t.setup.blueprintTitle}>
          {t.setup.blueprintBody}
        </Notice>
      )}
      {providerWords !== null && (
        <Notice kind="error" title={t.setup.providerTitle}>
          {providerWords}
        </Notice>
      )}
    </div>
  );
}

/** The transactions of the account: read, being read, or the reason they are not. */
export function HistoryCard({
  query,
  title,
  empty,
  filter,
  className,
}: {
  query: HistoryQuery;
  title: string;
  empty: string;
  /** Which transactions to list. Without it, all of them. */
  filter?: (entry: HistoryEntry) => boolean;
  className?: string;
}) {
  const t = useT();
  const now = useNow();
  const entries =
    query.status === "ready"
      ? filter === undefined
        ? query.history.entries
        : query.history.entries.filter(filter)
      : [];
  return (
    <Card
      title={title}
      className={className}
      aside={
        query.status === "ready" && !query.history.complete ? (
          <span className={CAPTION}>{t.history.latest(query.history.entries.length)}</span>
        ) : undefined
      }
    >
      {(query.status === "loading" || query.status === "idle") && (
        <div role="status" aria-label={t.common.loading}>
          <SkeletonRows rows={3} />
        </div>
      )}
      {query.status === "error" && (
        <Notice
          kind="error"
          title={t.history.error}
          action={
            <Button variant="secondary" size="sm" onClick={query.retry}>
              {t.common.retry}
            </Button>
          }
        >
          {humanizeError(query.error, t, now).message}
        </Notice>
      )}
      {query.status === "ready" &&
        (entries.length === 0 ? (
          <Empty icon={<ReceiptText />}>{empty}</Empty>
        ) : (
          <HistoryList entries={entries} />
        ))}
    </Card>
  );
}

/**
 * The account is on its way: the outline of the view, with the shape of what
 * is coming. The panel of the account, then the two columns under it.
 */
function LoadingAccount() {
  const t = useT();
  return (
    <div role="status" aria-label={t.common.loading} className="flex flex-col gap-5">
      <div className="rounded-panel bg-off px-5 py-5 motion-safe:animate-pulse sm:px-7 sm:py-6 lg:px-8 lg:py-7">
        <Bone className="h-4 w-36 bg-line-strong/60" />
        <Bone className="mt-5 h-12 w-64 max-w-full bg-line-strong/60" />
        <div className="mt-8 flex gap-10 border-t border-line-strong/40 pt-5">
          <Bone className="h-9 w-24 bg-line-strong/60" />
          <Bone className="h-9 w-20 bg-line-strong/60" />
          <Bone className="hidden h-9 w-56 bg-line-strong/60 sm:block" />
        </div>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-12">
        <div className={`px-5 py-5 sm:px-6 lg:col-span-7 ${SURFACE}`}>
          <Bone className="mb-3 h-4 w-40 motion-safe:animate-pulse" />
          <SkeletonRows rows={3} />
        </div>
        <div className={`px-5 py-5 sm:px-6 lg:col-span-5 ${SURFACE}`}>
          <Bone className="mb-5 h-4 w-40 motion-safe:animate-pulse" />
          <Bone className="h-11 motion-safe:animate-pulse" />
          <Bone className="mt-4 h-3.5 w-3/5 motion-safe:animate-pulse" />
        </div>
      </div>
    </div>
  );
}

/**
 * "My wallet": the person's OneSign account. Without one, what OneSign is and
 * how to get an account; with one, what it holds, who may charge it, what
 * they charged, and the plans on offer. Everything about money comes from the
 * chain.
 */
export function WalletView() {
  const t = useT();
  const now = useNow();
  const { problem, hasBlueprint } = useChain();
  const saved = useSavedAccounts();
  const record =
    saved.accounts.find((account) => account.address === saved.selected.wallet) ?? null;
  const query = useAccount(record);
  const account = query.status === "ready" ? query.account : null;
  const history = useHistory(record, account?.lastTxHash ?? null);

  if (!hasBlueprint || problem !== null) {
    return <SetupCard problem={problem} hasBlueprint={hasBlueprint} />;
  }

  const forget = () => accountsStore.select("wallet", null);
  const useAnother = (
    <Button variant="secondary" size="sm" onClick={forget}>
      {t.account.forget}
    </Button>
  );

  if (record === null) {
    return (
      <div className="grid items-start gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <NoAccountCard />
        </div>
        <PlansCard account={null} record={null} className="lg:col-span-4" />
      </div>
    );
  }

  if (query.status === "idle" || query.status === "loading") return <LoadingAccount />;

  if (query.status === "missing") {
    return (
      <div className="flex flex-col gap-3">
        <Notice kind="error" title={t.account.notFoundTitle} action={useAnother}>
          {t.account.notFoundBody}
        </Notice>
        <FinishClose record={record} />
      </div>
    );
  }

  if (query.status === "error") {
    return (
      <Notice
        kind="error"
        title={t.account.errorTitle}
        action={
          <span className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={query.refresh} loading={query.refreshing}>
              {t.common.retry}
            </Button>
            {useAnother}
          </span>
        }
      >
        {humanizeError(query.error, t, now).message}
      </Notice>
    );
  }

  const read = query.account;
  return (
    <div className="flex flex-col gap-5">
      <AccountPanel
        account={read}
        record={record}
        fetchedAt={query.fetchedAt}
        refreshing={query.refreshing}
        onRefresh={query.refresh}
        onForget={forget}
      />
      {query.refreshError !== null && <Notice kind="warning">{t.account.stale}</Notice>}

      {/* Two columns that each take the height of what they hold: who may
          charge and what moved on the left, what was charged in each period
          and the plans on offer on the right. */}
      <div className="grid items-start gap-5 lg:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-5 lg:col-span-7">
          <PermissionsCard account={read} record={record} />
          <HistoryCard query={history} title={t.history.title} empty={t.history.empty} />
        </div>
        <div className="flex min-w-0 flex-col gap-5 lg:col-span-5">
          <PeriodsCard
            permissions={read.permissions}
            history={history.status === "ready" ? history.history.entries : []}
            complete={history.status === "ready" && history.history.complete}
          />
          <PlansCard account={read} record={record} />
        </div>
      </div>
    </div>
  );
}
