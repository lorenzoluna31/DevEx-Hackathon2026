import { useChain } from "@/hooks/useChain";
import { useAccount } from "@/hooks/useAccount";
import { type HistoryQuery, useHistory } from "@/hooks/useHistory";
import { useNow } from "@/hooks/useNow";
import { useSavedAccounts } from "@/hooks/useSavedAccounts";
import { useT } from "@/i18n";
import { accountsStore } from "@/lib/accounts";
import { humanizeError } from "@/lib/errors";
import type { ProviderProblem } from "@/lib/provider";
import type { HistoryEntry } from "@/types";
import { Button } from "@/ui/Button";
import { Card, Empty, Skeleton } from "@/ui/Card";
import { Notice } from "@/ui/Notice";
import { GLASS_CARD, META } from "@/ui/tokens";

import { AccountCard } from "./AccountCard";
import { BalanceCard } from "./BalanceCard";
import { ChargesChart } from "./ChargesChart";
import { HistoryList } from "./HistoryList";
import { NoAccountCard } from "./NoAccountCard";
import { PermissionsCard } from "./PermissionsCard";
import { PlansCard } from "./PlanCard";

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
    <Card>
      <div className="flex flex-col gap-3">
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
    </Card>
  );
}

/** The transactions of the account: read, being read, or the reason they are not. */
export function HistoryCard({
  query,
  order,
  title,
  empty,
  filter,
  className,
}: {
  query: HistoryQuery;
  order?: number;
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
      order={order}
      className={className}
      aside={
        query.status === "ready" && !query.history.complete ? (
          <span className={META}>{t.history.latest(query.history.entries.length)}</span>
        ) : undefined
      }
    >
      {(query.status === "loading" || query.status === "idle") && <Skeleton lines={4} />}
      {query.status === "error" && (
        <Notice
          kind="error"
          title={t.history.error}
          action={
            <Button variant="glass" size="sm" onClick={query.retry}>
              {t.common.retry}
            </Button>
          }
        >
          {humanizeError(query.error, t, now).message}
        </Notice>
      )}
      {query.status === "ready" &&
        (entries.length === 0 ? <Empty>{empty}</Empty> : <HistoryList entries={entries} />)}
    </Card>
  );
}

/** The account is on its way: the outline of the view. */
function LoadingAccount() {
  const t = useT();
  return (
    <div role="status" aria-label={t.common.loading} className="grid gap-5 lg:grid-cols-12">
      <div className={`h-60 motion-safe:animate-pulse lg:col-span-5 ${GLASS_CARD}`} />
      <div className={`p-6 lg:col-span-7 ${GLASS_CARD}`}>
        <Skeleton lines={3} />
      </div>
      <div className={`p-6 lg:col-span-12 ${GLASS_CARD}`}>
        <Skeleton lines={2} />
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
    <Button variant="glass" size="sm" onClick={forget}>
      {t.account.forget}
    </Button>
  );

  if (record === null) {
    return (
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-12">
          <NoAccountCard />
        </div>
        <PlansCard account={null} record={null} order={1} className="lg:col-span-12" />
      </div>
    );
  }

  if (query.status === "idle" || query.status === "loading") return <LoadingAccount />;

  if (query.status === "missing") {
    return (
      <Card>
        <Notice kind="error" title={t.account.notFoundTitle} action={useAnother}>
          {t.account.notFoundBody}
        </Notice>
      </Card>
    );
  }

  if (query.status === "error") {
    return (
      <Card>
        <Notice
          kind="error"
          title={t.account.errorTitle}
          action={
            <span className="flex flex-wrap gap-2">
              <Button variant="glass" size="sm" onClick={query.refresh} loading={query.refreshing}>
                {t.common.retry}
              </Button>
              {useAnother}
            </span>
          }
        >
          {humanizeError(query.error, t, now).message}
        </Notice>
      </Card>
    );
  }

  const read = query.account;
  return (
    <div className="grid gap-5 lg:grid-cols-12">
      <div className="flex flex-col gap-3 lg:col-span-5">
        <AccountCard account={read} />
        <div className="flex justify-end">{useAnother}</div>
      </div>
      <BalanceCard
        account={read}
        record={record}
        fetchedAt={query.fetchedAt}
        refreshing={query.refreshing}
        stale={query.refreshError !== null}
        onRefresh={query.refresh}
        order={1}
        className="lg:col-span-7"
      />
      <PermissionsCard account={read} record={record} order={2} className="lg:col-span-7" />
      <ChargesChart
        permissions={read.permissions}
        history={history.status === "ready" ? history.history.entries : []}
        complete={history.status === "ready" && history.history.complete}
        order={3}
        className="lg:col-span-5"
      />
      <PlansCard account={read} record={record} order={4} className="lg:col-span-5" />
      <HistoryCard
        query={history}
        order={5}
        title={t.history.title}
        empty={t.history.empty}
        className="lg:col-span-7"
      />
    </div>
  );
}
