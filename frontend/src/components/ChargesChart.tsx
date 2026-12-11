import { useMemo, useState, useSyncExternalStore } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  type TooltipContentProps,
  XAxis,
  YAxis,
} from "recharts";

import { useFormat } from "@/hooks/useFormat";
import { useNow } from "@/hooks/useNow";
import { useT } from "@/i18n";
import { chargePoints, skippedPeriods } from "@/lib/charges";
import type { ChargePoint, HistoryEntry, PermissionView } from "@/types";
import { Card, Empty } from "@/ui/Card";
import { COLOR, META, TOAST } from "@/ui/tokens";

// What was charged in each period of a permission, against the most that
// could be. The two series share one axis, in whole tokens. A period that
// went by uncharged stays at zero: it is lost to the merchant, and the chart
// says so under its plot.
//
// Colour does two jobs here and no more. "Charged" is the brand's light blue,
// a filled area; "limit" is pink and dashed, so the two are told apart by
// shape as well as by hue. The pair was checked for colour-blind separation
// against the card's surface. Text stays in the text colours.
const CHARGED = COLOR.blueLight;
const LIMIT = COLOR.pink;

const reducedMotion = "(prefers-reduced-motion: reduce)";
const subscribeToMotion = (listener: () => void) => {
  const query = window.matchMedia(reducedMotion);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};

/** Whether the person asked the system for less motion. */
function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeToMotion, () => window.matchMedia(reducedMotion).matches);
}

/** A key of the legend and of the tooltip: a stroke of the series, as it is drawn. */
function SeriesKey({ series }: { series: "charged" | "limit" }) {
  return (
    <svg aria-hidden viewBox="0 0 18 8" className="h-2 w-[1.125rem] shrink-0">
      {series === "charged" ? (
        <line x1="1" y1="4" x2="17" y2="4" stroke={CHARGED} strokeWidth="2.5" strokeLinecap="round" />
      ) : (
        <line x1="1" y1="4" x2="17" y2="4" stroke={LIMIT} strokeWidth="2.5" strokeDasharray="4 3" />
      )}
    </svg>
  );
}

/**
 * A row of the plot: a period, or the break between the last period charged
 * and the latest ones, where the periods in between are left out.
 */
type Row =
  | (ChargePoint & { key: string })
  | { key: "skipped"; period: null; start: null; charged: null; limit: null };

type ChargesChartProps = {
  permissions: readonly PermissionView[];
  /** The wallet's transactions that were read, in any order. */
  history: readonly HistoryEntry[];
  /** Whether `history` is all there is: see `chargePoints`. */
  complete: boolean;
  order?: number;
  className?: string;
};

export function ChargesChart({ permissions, history, complete, order, className }: ChargesChartProps) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const reduced = usePrefersReducedMotion();
  const [chosen, setChosen] = useState<string | null>(null);

  // Only a permission that has started has periods to draw.
  const started = permissions.filter((permission) => permission.start <= now);
  const permission = started.find((each) => each.puller === chosen) ?? started[0];

  // The points change when a period opens or a transaction arrives, not every
  // second: the chart is not redrawn by the clock.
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
      <Card title={t.chart.title} order={order} className={className}>
        <Empty>{t.chart.empty}</Empty>
      </Card>
    );
  }

  const { symbol } = permission.token;
  const limit = points[0]?.limit ?? 0;
  const chargedTotal = points.reduce((sum, point) => sum + point.charged, 0);
  const chargedPeriods = points.filter((point) => point.charged > 0).length;
  const number = (value: number) => new Intl.NumberFormat(t.locale).format(value);

  // A break in the plot where periods are left out, so that the last period
  // charged does not look like the one before the latest.
  const skipped = skippedPeriods(points);
  const rows: Row[] = points.flatMap((point, index): Row[] => {
    const row = { ...point, key: String(point.period) };
    return index === 1 && skipped > 0
      ? [{ key: "skipped", period: null, start: null, charged: null, limit: null }, row]
      : [row];
  });
  // Periods on more than one day are told apart by their date too.
  const firstStart = points[0]?.start ?? 0;
  const lastStart = points[points.length - 1]?.start ?? 0;
  const when = lastStart - firstStart > 20 * 3_600_000 ? format.dateTime : format.clock;
  const tickOf = new Map(
    rows.map((row) => [row.key, row.start === null ? t.chart.skippedTick : when(row.start)]),
  );

  const tooltip = ({ active, payload }: TooltipContentProps) => {
    const point = payload?.[0]?.payload as Row | undefined;
    if (!active || point === undefined || point.period === null) return null;
    return (
      <div className={`px-3.5 py-3 text-sm ${TOAST}`}>
        <p className="text-[0.8125rem] font-medium text-slate-300">
          {t.common.period(point.period)}, {when(point.start)}
        </p>
        <dl className="mt-1.5 flex flex-col gap-1">
          {(["charged", "limit"] as const).map((series) => (
            <div key={series} className="flex items-center gap-2">
              <SeriesKey series={series} />
              {/* The value leads; the name of the series follows. */}
              <dd className="font-bold tabular-nums text-white">
                {number(point[series])} {symbol}
              </dd>
              <dt className="text-slate-300">{t.chart[series]}</dt>
            </div>
          ))}
        </dl>
      </div>
    );
  };

  return (
    <Card title={t.chart.title} order={order} className={className}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="mr-auto text-sm leading-5 text-slate-600">
          {t.chart.subtitle(format.merchant(permission.puller))}
        </p>
        {started.length > 1 && (
          <label className={`flex items-center gap-2 ${META}`}>
            {t.chart.choose}
            <select
              value={permission.puller}
              onChange={(event) => setChosen(event.target.value)}
              className="h-9 cursor-pointer rounded-xl border border-white/80 bg-white/75 px-2.5 text-sm font-semibold text-[#0F172A]"
            >
              {started.map((each) => (
                <option key={each.puller} value={each.puller}>
                  {format.merchant(each.puller)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <p className="mt-3 text-lg font-bold tabular-nums text-[#0F172A]">
        {t.chart.summary(`${number(chargedTotal)} ${symbol}`, chargedPeriods, points.length)}
      </p>

      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[0.8125rem] font-medium text-slate-600">
        <li className="flex items-center gap-2">
          <SeriesKey series="charged" />
          {t.chart.charged}
        </li>
        <li className="flex items-center gap-2">
          <SeriesKey series="limit" />
          {t.chart.limit}
        </li>
      </ul>

      {/* The plot takes the height its card has to spare, within reason. */}
      <div className="mt-3 max-h-[26rem] min-h-56 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={rows} margin={{ top: 10, right: 12, bottom: 0, left: -12 }}>
            <CartesianGrid vertical={false} stroke="rgba(15,23,42,0.07)" />
            <XAxis
              dataKey="key"
              tickFormatter={(key: string) => tickOf.get(key) ?? ""}
              tickLine={false}
              axisLine={false}
              tickMargin={10}
              minTickGap={28}
              tick={{ fill: COLOR.slate500, fontSize: 12 }}
            />
            <YAxis
              domain={[0, Math.ceil(limit * 1.25)]}
              ticks={[0, limit / 2, limit]}
              tickLine={false}
              axisLine={false}
              tickMargin={6}
              tick={{ fill: COLOR.slate500, fontSize: 12 }}
            />
            <Tooltip
              content={tooltip}
              cursor={{ stroke: "rgba(15,23,42,0.28)", strokeWidth: 1 }}
              isAnimationActive={false}
            />
            <Area
              type="monotone"
              dataKey="limit"
              stroke={LIMIT}
              strokeWidth={2}
              strokeDasharray="6 5"
              fill="none"
              dot={false}
              activeDot={false}
              isAnimationActive={!reduced}
            />
            <Area
              type="monotone"
              dataKey="charged"
              stroke={CHARGED}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill={CHARGED}
              fillOpacity={0.1}
              // Markers of 8 px with a ring of the surface, so each stays
              // legible where it meets the limit's line.
              dot={{ r: 4, fill: CHARGED, stroke: COLOR.white, strokeWidth: 2, fillOpacity: 1 }}
              // The point under the pointer is pink: it is the live one.
              activeDot={{ r: 6, fill: COLOR.pink, stroke: COLOR.white, strokeWidth: 2 }}
              isAnimationActive={!reduced}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      {/* What a flat stretch of the plot means, in words. */}
      <p className="mt-3 text-[0.8125rem] leading-5 text-slate-600">
        {t.chart.lost}
        {skipped > 0 && <> {t.chart.skipped(skipped)}</>}
      </p>

      {/* The same numbers as a table, for whoever does not see the chart. The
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
              <td>
                {number(point.charged)} {symbol}
              </td>
              <td>
                {number(point.limit)} {symbol}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </Card>
  );
}
