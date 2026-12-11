import { useMemo, useState } from "react";

import { useFormat } from "@/hooks/useFormat";
import { useNow } from "@/hooks/useNow";
import { useT } from "@/i18n";
import { chargePoints, skippedPeriods } from "@/lib/charges";
import type { ChargePoint, HistoryEntry, PermissionView } from "@/types";
import { Card, Empty } from "@/ui/Card";
import { CAPTION, FIGURE, INPUT } from "@/ui/tokens";

// The periods of a permission as a strip of cells, oldest to newest: one
// cell a period. A charge is always the whole amount of the permission or
// nothing at all, so there is no height to plot: a period was charged, or it
// went by and is lost to the merchant, or it is the one that is open now.
//
// The three are told apart by shape as well as by colour: a solid cell, a
// hatched one, and one with a ring. Text stays in the text colours.

type PeriodState = "charged" | "lost" | "open";

const CELL: Record<PeriodState, string> = {
  charged: "bg-brand-ink",
  lost: "border border-line-control period-lost",
  open: "bg-surface ring-2 ring-inset ring-brand-ink",
};

/** How a period stands: charged, gone by without a charge, or the one in course. */
function stateOf(point: ChargePoint, currentPeriod: number): PeriodState {
  if (point.charged > 0) return "charged";
  return point.period === currentPeriod ? "open" : "lost";
}

/** A key of the legend: a cell as it is drawn, and what it means. */
function Key({ state, children }: { state: PeriodState; children: string }) {
  return (
    <li className="flex items-center gap-2">
      <span aria-hidden className={`size-3 shrink-0 rounded-[3px] ${CELL[state]}`} />
      {children}
    </li>
  );
}

type PeriodsCardProps = {
  permissions: readonly PermissionView[];
  /** The wallet's transactions that were read, in any order. */
  history: readonly HistoryEntry[];
  /** Whether `history` is all there is: see `chargePoints`. */
  complete: boolean;
  className?: string;
};

export function PeriodsCard({ permissions, history, complete, className }: PeriodsCardProps) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const [chosen, setChosen] = useState<string | null>(null);
  const [pointed, setPointed] = useState<number | null>(null);

  // Only a permission that has started has periods to draw.
  const started = permissions.filter((permission) => permission.start <= now);
  const permission = started.find((each) => each.puller === chosen) ?? started[0];

  // The points change when a period opens or a transaction arrives, not every
  // second: the strip is not redrawn by the clock.
  const currentPeriod =
    permission === undefined ? -1 : Math.floor((now - permission.start) / permission.periodMs);
  const points = useMemo(
    () =>
      permission === undefined
        ? []
        : chargePoints(
            permission,
            history,
            permission.start + (currentPeriod + 0.5) * permission.periodMs,
            complete,
          ),
    [permission, history, complete, currentPeriod],
  );

  if (permission === undefined || points.length === 0) {
    return (
      <Card title={t.chart.title} className={className}>
        <Empty>{t.chart.empty}</Empty>
      </Card>
    );
  }

  const { symbol } = permission.token;
  const number = (value: number) => new Intl.NumberFormat(t.locale).format(value);
  const amount = (value: number) => `${number(value)} ${symbol}`;
  const limit = points[0]?.limit ?? 0;
  const chargedTotal = points.reduce((sum, point) => sum + point.charged, 0);
  const chargedPeriods = points.filter((point) => point.charged > 0).length;
  const lostPeriods = points.filter((point) => stateOf(point, currentPeriod) === "lost").length;

  // A gap in the strip where periods are left out, so that the last period
  // charged does not look like the one before the latest.
  const skipped = skippedPeriods(points);
  // Periods on more than one day are told apart by their date too.
  const first = points[0];
  const last = points[points.length - 1];
  const when =
    (last?.start ?? 0) - (first?.start ?? 0) > 20 * 3_600_000 ? format.dateTime : format.clock;

  const stateWords: Record<PeriodState, string> = {
    charged: t.chart.charged,
    lost: t.chart.lostState,
    open: t.chart.open,
  };
  const describe = (point: ChargePoint) => {
    const state = stateOf(point, currentPeriod);
    return `${t.common.period(point.period)} · ${when(point.start)} · ${
      state === "charged" ? `${stateWords.charged} ${amount(point.charged)}` : stateWords[state]
    }`;
  };
  // What the line under the strip reads: the period under the pointer, or the latest.
  const read = points.find((point) => point.period === pointed) ?? last;

  return (
    <Card
      title={t.chart.title}
      hint={t.chart.subtitle(format.merchant(permission.puller))}
      className={className}
      aside={
        started.length > 1 ? (
          <label className={`flex items-center gap-2 ${CAPTION}`}>
            {t.chart.choose}
            <select
              value={permission.puller}
              onChange={(event) => {
                setChosen(event.target.value);
                setPointed(null);
              }}
              className={`h-9 w-auto cursor-pointer py-0 pl-3 pr-8 text-small font-semibold pointer-coarse:h-11 ${INPUT}`}
            >
              {started.map((each) => (
                <option key={each.puller} value={each.puller}>
                  {format.merchant(each.puller)}
                </option>
              ))}
            </select>
          </label>
        ) : undefined
      }
    >
      {/* What the strip comes to, in figures. */}
      <dl className="grid grid-cols-3 gap-x-4">
        <div className="min-w-0">
          <dt className={CAPTION}>{t.chart.charged}</dt>
          <dd className={`mt-0.5 ${FIGURE} text-ink`}>
            {number(chargedTotal)}{" "}
            <span className="text-small font-medium tracking-normal text-ink-3">{symbol}</span>
          </dd>
        </div>
        <div className="min-w-0">
          <dt className={CAPTION}>{t.chart.chargedPeriods}</dt>
          <dd className={`mt-0.5 ${FIGURE} text-ink`}>
            {chargedPeriods}{" "}
            <span className="text-small font-medium tracking-normal text-ink-3">
              {t.chart.of(points.length)}
            </span>
          </dd>
        </div>
        <div className="min-w-0">
          <dt className={CAPTION}>{t.chart.lostPeriods}</dt>
          <dd className={`mt-0.5 ${FIGURE} text-ink`}>{lostPeriods}</dd>
        </div>
      </dl>

      {/* The strip. Each cell says what it is to a pointer; the table below
          says the same to whoever does not see it. */}
      <div
        role="img"
        aria-label={t.chart.summary(amount(chargedTotal), chargedPeriods, points.length)}
        className="mt-5 flex h-11 items-stretch gap-[3px]"
        onMouseLeave={() => setPointed(null)}
      >
        {points.map((point, index) => (
          <div key={point.period} className="contents">
            {index === 1 && skipped > 0 && (
              <span
                aria-hidden
                title={t.chart.skipped(skipped)}
                className="flex w-4 shrink-0 items-center justify-center text-small font-semibold text-ink-3"
              >
                {t.chart.skippedTick}
              </span>
            )}
            <span
              title={describe(point)}
              data-period-state={stateOf(point, currentPeriod)}
              onMouseEnter={() => setPointed(point.period)}
              className={`min-w-1 flex-1 rounded-[3px] ${CELL[stateOf(point, currentPeriod)]} ${
                read !== undefined && point.period === read.period && pointed !== null
                  ? "outline-2 outline-offset-1 outline-ink"
                  : ""
              }`}
            />
          </div>
        ))}
      </div>
      {first !== undefined && last !== undefined && (
        <p aria-hidden className="mt-1.5 flex justify-between text-caption tabular-nums text-ink-3">
          <span>{when(first.start)}</span>
          <span>{when(last.start)}</span>
        </p>
      )}

      {/* The period under the pointer, or the latest one, in words. */}
      {read !== undefined && (
        <p aria-hidden className="mt-3 text-small font-medium tabular-nums text-ink">
          {describe(read)}
        </p>
      )}

      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-small text-ink-2">
        <Key state="charged">{t.chart.charged}</Key>
        <Key state="lost">{t.chart.lostState}</Key>
        <Key state="open">{t.chart.open}</Key>
      </ul>

      {/* What an empty cell means, in words, and what a cell is worth. */}
      <p className="mt-3 border-t border-line pt-3 text-small text-ink-2">
        {t.chart.unit(format.duration(permission.periodMs), amount(limit))} {t.chart.lost}
        {skipped > 0 && <> {t.chart.skipped(skipped)}</>}
      </p>

      {/* The same numbers as a table, for whoever does not see the strip. The
          wrapper is what is hidden from sight: a table does not shrink to the
          one pixel a visually hidden element is clipped to. */}
      <div className="sr-only">
        <table>
          <caption>{t.chart.subtitle(format.merchant(permission.puller))}</caption>
          <thead>
            <tr>
              <th scope="col">{t.chart.period}</th>
              <th scope="col">{t.chart.charged}</th>
              <th scope="col">{t.chart.limit}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.period}>
                <th scope="row">
                  {t.common.period(point.period)}, {when(point.start)}
                </th>
                <td>{amount(point.charged)}</td>
                <td>{amount(point.limit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
