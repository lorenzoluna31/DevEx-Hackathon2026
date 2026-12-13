import { Activity, ArrowRight, Download, Link2, Store } from "lucide-react";
import type { ReactNode } from "react";

import { useDialogs } from "@/components/app/Dialogs";
import { Onboarding } from "@/components/app/Onboarding";
import { AutoCharge } from "@/components/AutoCharge";
import { CountUpMoney } from "@/components/CountUpMoney";
import { ActivitySheet } from "@/components/home/ActivitySheet";
import { cardColorFor } from "@/components/home/walletColors";
import { LeatherWallet, type WalletCard } from "@/components/home/LeatherWallet";
import { MonthlyCard } from "@/components/home/MonthlyCard";
import { useFormat } from "@/hooks/useFormat";
import { useHiddenBalance } from "@/hooks/useHiddenBalance";
import { backToMine, seeDemo, useMyAccount } from "@/hooks/useMyAccount";
import { useNow } from "@/hooks/useNow";
import { useWallet } from "@/hooks/useWallet";
import { useT } from "@/i18n";
import { downloadBackup, useBackedUp } from "@/lib/backup";
import { DEMO_COLLECTED, demoAccount } from "@/lib/demo";
import { DOLLARS, TTEST_TOKEN } from "@/lib/onesign";
import { go, navigate } from "@/lib/router";
import { monthStart, paidSince, spendByMerchant, subscriptionsOf } from "@/lib/subscriptions";
import type { HistoryEntry } from "@/types";
import { Button } from "@/ui/Button";
import { Bone } from "@/ui/Card";
import { LogoMark } from "@/ui/Logo";
import { Notice } from "@/ui/Notice";
import { FOCUS, SURFACE } from "@/ui/tokens";

/** One of the three tiles under the wallet. */
function Tile({
  icon,
  kicker,
  title,
  onClick,
  href,
}: {
  icon: ReactNode;
  kicker: string;
  title: string;
  onClick(event: React.MouseEvent<HTMLAnchorElement>): void;
  href: string;
}) {
  return (
    <a
      href={href}
      onClick={onClick}
      className={`group flex flex-col gap-3 p-4 transition-[transform,border-color] duration-200 ease-standard hover:-translate-y-0.5 hover:border-line-strong motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${SURFACE} ${FOCUS}`}
    >
      <span className="flex size-10 items-center justify-center rounded-full bg-brand-soft text-brand-ink [&>svg]:size-5">
        {icon}
      </span>
      <span>
        <span className="block text-caption font-medium text-ink-3">{kicker}</span>
        <span className="block text-body font-bold text-ink">{title}</span>
      </span>
    </a>
  );
}

/** The welcome: what OneSign is, in the time it takes to read one line. */
function Welcome() {
  const t = useT();
  return (
    <section className={`mesh relative overflow-hidden p-6 sm:p-8 ${SURFACE}`} aria-labelledby="welcome-title">
      <h1 id="welcome-title" className="max-w-xl text-title text-ink sm:text-[2.25rem] sm:leading-tight">
        {t.welcome.title} <span className="text-accent-ink">{t.welcome.subtitle}</span>
      </h1>
      <p className="mt-3 max-w-xl text-body text-ink-2">{t.welcome.body}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button variant="primary" size="lg" icon={<ArrowRight />} onClick={() => navigate("start")}>
          {t.welcome.start}
        </Button>
      </div>
      <ul className="mt-6 grid gap-3 sm:grid-cols-3">
        {t.welcome.facts.map((fact) => (
          <li key={fact.title} className="rounded-control border border-line bg-surface/70 p-3">
            <p className="text-small font-bold text-ink">{fact.title}</p>
            <p className="mt-0.5 text-small text-ink-2">{fact.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "¿En qué se va tu plata?": what each merchant took, as bars. */
function SpendChart({ history }: { history: readonly HistoryEntry[] }) {
  const t = useT();
  const format = useFormat();
  const rows = spendByMerchant(history);
  const total = rows.reduce((sum, row) => sum + row.total, 0n);
  return (
    <section className={`p-5 ${SURFACE}`} aria-labelledby="spend-title">
      <h2 id="spend-title" className="text-heading text-ink">
        {t.home.chart.title}
      </h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-small text-ink-3">{t.home.chart.empty}</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3.5">
          {rows.slice(0, 5).map((row) => {
            const share = total === 0n ? 0 : Number((row.total * 1000n) / total) / 10;
            const color = cardColorFor(row.puller);
            return (
              <li key={row.puller}>
                <div className="flex items-baseline justify-between gap-3 text-small">
                  <span className="truncate font-semibold text-ink">{format.merchant(row.puller)}</span>
                  <span className="shrink-0 tabular-nums text-ink-2">
                    <CountUpMoney id={`home.spend.${row.puller}`} quantity={row.total} token={TTEST_TOKEN} />
                    <span className="ml-2 text-ink-3">{t.home.chart.share(`${Math.round(share)}%`)}</span>
                  </span>
                </div>
                <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-sunken" aria-hidden>
                  <svg className="h-full w-full" viewBox="0 0 100 10" preserveAspectRatio="none">
                    <defs>
                      <linearGradient id={`spend-${row.puller}`} x1="0" x2="1">
                        <stop offset="0" stopColor={color.from} />
                        <stop offset="1" stopColor={color.to} />
                      </linearGradient>
                    </defs>
                    <rect width={Math.max(share, 2)} height="10" rx="5" fill={`url(#spend-${row.puller})`} />
                  </svg>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function HomePage() {
  const t = useT();
  const format = useFormat();
  const dialogs = useDialogs();
  const now = useNow();
  const [hidden, toggleHidden] = useHiddenBalance();
  const { record, account, query, owned, isDemo, history, wallet, peekingDemo, empty } = useMyAccount();
  // While the wallet of the last visit comes back, the page waits for it
  // rather than greet a visitor for an instant.
  const { restoring } = useWallet();
  const backedUp = useBackedUp(record?.address ?? null);
  const entries = history.status === "ready" ? history.history.entries : [];

  const dollars = (account?.tokens ?? [])
    .filter(({ token }) => token.kind === "usdm" || token.kind === "test")
    .reduce((sum, { quantity }) => sum + quantity, 0n);
  const subscriptions = account === null ? [] : subscriptionsOf(account, entries, now);
  const running = subscriptions.filter((s) => s.state !== "ended");
  const cards: WalletCard[] = running.map((s) => ({
    id: s.permission.puller,
    name: format.merchant(s.permission.puller),
    caption: format.price(s.permission.amount, s.permission.token.unit, s.permission.periodMs),
    seed: s.permission.puller,
  }));
  const next = running
    .map((s) => ({ s, at: s.dueNow ? now : s.nextChargeAt }))
    .filter((x): x is { s: (typeof running)[number]; at: number } => x.at !== null)
    .sort((a, b) => a.at - b.at)[0];
  const paid = paidSince(entries, monthStart(now));
  // On the sample account, the plan a collector charges by itself.
  const collected = running.find((s) => s.state === "active" && DEMO_COLLECTED.includes(s.permission.puller));
  // A connected wallet with no account here gets its own view, at zero, with
  // the steps to an account instead of the welcome.
  const showWelcome = !owned && !restoring && !empty;
  const linkButton = `font-semibold text-brand-ink underline-offset-2 hover:underline ${FOCUS}`;
  const loading = restoring || query.status === "loading" || (record !== null && query.status === "idle");

  return (
    <div className="flex flex-col gap-6">
      {showWelcome && <Welcome />}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)] lg:items-start">
        <div className="flex flex-col gap-5">
          <div>
            <p className="text-heading text-ink">{t.home.hello}</p>
            <p className="text-small text-ink-3">
              {isDemo ? (
                <>
                  {t.home.demoNote}
                  {peekingDemo && (
                    <>
                      {" · "}
                      <button type="button" className={linkButton} onClick={backToMine}>
                        {t.home.backToMine}
                      </button>
                    </>
                  )}
                </>
              ) : empty ? (
                <>
                  {t.home.startsAtZero}
                  {demoAccount() !== null && (
                    <>
                      {" · "}
                      <button type="button" className={linkButton} onClick={() => seeDemo(wallet?.address ?? null)}>
                        {t.account.useDemo}
                      </button>
                    </>
                  )}
                </>
              ) : (
                t.home.helloSub
              )}
            </p>
            {isDemo && collected !== undefined && (
              <AutoCharge
                permission={collected.permission}
                text={t.home.demoAutoCharge(
                  format.merchant(collected.permission.puller),
                  format.per(collected.permission.periodMs),
                )}
                className="mt-0.5"
              />
            )}
          </div>

          {record === null && !empty ? (
            <div className={`p-6 ${SURFACE}`}>
              <h2 className="text-heading text-ink">{t.home.noAccount.title}</h2>
              <p className="mt-1 text-body text-ink-2">{t.home.noAccount.body}</p>
              <Button className="mt-4" variant="primary" onClick={() => navigate("start")}>
                {t.home.noAccount.button}
              </Button>
            </div>
          ) : loading ? (
            <Bone className="aspect-[1.32] w-full max-w-[440px] rounded-panel" />
          ) : (
            <LeatherWallet
              label={t.home.walletLabel(hidden ? t.home.hiddenBalance : format.money(dollars, TTEST_TOKEN), cards.length)}
              balanceLabel={t.home.balanceLabel}
              balance={Number(dollars) / 10 ** DOLLARS[0]!.decimals}
              formatBalance={(value) =>
                `$${new Intl.NumberFormat(t.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)}`
              }
              locale={t.locale}
              unitTag={t.money.dollars}
              hidden={hidden}
              onToggleHidden={toggleHidden}
              hideLabel={t.home.hide}
              showLabel={t.home.show}
              topUpLabel={t.home.topUp}
              onTopUp={() => (empty ? navigate("start") : dialogs.open("topUp"))}
              sendLabel={t.home.send}
              onSend={() => (empty ? navigate("start") : dialogs.open("send"))}
              cards={cards}
              onCardClick={(id) => navigate("subscriptions", { focus: id }, { shared: true })}
              emptyCardLabel={t.home.emptyCard}
              onEmptyCardClick={() => dialogs.open("paste")}
              moreLabel={t.home.more}
              cardLabel={(card) => t.home.cardLabel(card.name, card.caption)}
              logo={<LogoMark className="size-[22px]" />}
            />
          )}

          {empty && <Onboarding need={null} />}

          {record !== null && !loading && <MonthlyCard subscriptions={subscriptions} hidden={hidden} />}

          {owned && record !== null && !backedUp && (
            <Notice
              kind="warning"
              title={t.account.backup}
              action={
                <Button variant="secondary" size="sm" icon={<Download />} onClick={() => downloadBackup(record)}>
                  {t.account.backup}
                </Button>
              }
            >
              {t.account.backupHint}
            </Notice>
          )}

          <div className="grid grid-cols-3 gap-3">
            <Tile
              icon={<Link2 />}
              kicker={t.home.tiles.subscribe.kicker}
              title={t.home.tiles.subscribe.title}
              href="/subscriptions"
              onClick={(event) => {
                event.preventDefault();
                dialogs.open("paste");
              }}
            />
            <Tile
              icon={<Activity />}
              kicker={t.home.tiles.activity.kicker}
              title={t.home.tiles.activity.title}
              href="/activity"
              onClick={go("activity")}
            />
            <Tile
              icon={<Store />}
              kicker={t.home.tiles.business.kicker}
              title={t.home.tiles.business.title}
              href="/business"
              onClick={go("business")}
            />
          </div>
        </div>

        <div className="flex flex-col gap-5 lg:pt-12">
          <section className={`grid grid-cols-2 divide-x divide-line ${SURFACE}`} aria-label={t.home.summary.paidThisMonth}>
            <div className="p-5">
              <p className="text-small text-ink-3">{t.home.summary.paidThisMonth}</p>
              <p className="mt-1 text-figure text-ink">
                {hidden ? "••••" : <CountUpMoney id="home.paid" quantity={paid} token={TTEST_TOKEN} />}
              </p>
            </div>
            <div className="p-5">
              <p className="text-small text-ink-3">{t.home.summary.nextCharge}</p>
              {next === undefined ? (
                <p className="mt-1 text-body font-semibold text-ink-2">{t.home.summary.noneNext}</p>
              ) : (
                <p className="mt-1 text-body font-bold text-ink">
                  {t.home.summary.nextChargeValue(
                    format.money(next.s.permission.amount, next.s.permission.token),
                    next.s.dueNow ? t.format.now : format.when(next.at, now),
                  )}
                  <span className="block text-small font-medium text-ink-3">
                    {format.merchant(next.s.permission.puller)}
                  </span>
                </p>
              )}
            </div>
          </section>
          <SpendChart history={entries} />
          {record !== null && <ActivitySheet />}
        </div>
      </div>
    </div>
  );
}
