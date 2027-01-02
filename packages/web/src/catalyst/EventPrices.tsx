// The issuer dialog's "Prices & events" tab (docs/catalyst.md, "Prices and events"): its bonds' traded prices since
// the archive starts (2017), the median of those traded each session, and its events and GPW's measures marked on
// the day the market could first react, with how its bonds moved a week and a month after each. For reading the road
// to a default: which news started the fall.
import { useState } from "react";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useApi } from "../app/useApi.ts";
import { fmtNum } from "../ui/format.ts";
import { timeAxisProps, yearLines } from "../ui/TimeTick.tsx";
import { timeAxis } from "../ui/timeAxis.ts";
import { chartMargin, narrowYAxis, useNarrow } from "../ui/useNarrow.ts";

interface PricedBond {
  isin: string;
  code: string;
  maturity: string | null;
  status: string;
  points: { date: string; close: number }[];
}
interface MarkedEvent {
  id: string;
  source: "issuer" | "gpw";
  day: string;
  date: string;
  undated?: boolean;
  label: string;
  weight: "flag" | "attention" | "confirmation" | "info" | "note";
  text: string;
  ref: string;
  codes: string[];
  tags?: string[];
  reaction: { bonds: number; before: number | null; week: number | null; month: number | null };
}
interface EventPricesData {
  company: string;
  bonds: PricedBond[];
  events: MarkedEvent[];
}

const TONE: Record<MarkedEvent["weight"], string> = {
  flag: "var(--neg)",
  attention: "var(--warn)",
  confirmation: "var(--pos)",
  info: "var(--muted)",
  note: "var(--muted)",
};
const BADGE: Record<MarkedEvent["weight"], string> = {
  flag: "out-below-par",
  attention: "out-unknown",
  confirmation: "out-repaid",
  info: "out-zero",
  note: "out-zero",
};

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const points = (x: number | null) => (x === null ? "–" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${fmtNum(Math.abs(x))}`);
const indexOf = (state: { activeTooltipIndex?: number | string | null }) =>
  state.activeTooltipIndex == null ? null : Number(state.activeTooltipIndex);

export function EventPricesTab({ entityId }: { entityId: string }) {
  const res = useApi<EventPricesData>(`/catalyst/entities/${encodeURIComponent(entityId)}/prices`);
  const narrow = useNarrow();
  const [active, setActive] = useState<number | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const d = res.data;
  if (!d) return <p className="muted">{res.error ?? "Loading…"}</p>;

  const traded = d.bonds.filter((b) => b.points.length > 0);
  if (traded.length === 0)
    return (
      <p className="muted" data-testid="issuer-prices-empty">
        No traded prices for its bonds: none is linked to this company, or none traded since the archive starts (2017).
      </p>
    );

  // One row per session any of its bonds traded; each bond's close, and the median of those that traded.
  const byDate = new Map<string, Record<string, number>>();
  for (const b of traded)
    for (const p of b.points) (byDate.get(p.date) ?? byDate.set(p.date, {}).get(p.date)!)[b.code] = p.close;
  const dates = [...byDate.keys()].sort();
  const data = dates.map((date) => {
    const row = byDate.get(date)!;
    return { date, values: row, median: median(Object.values(row)) };
  });
  const axis = timeAxis(dates, narrow ? 6 : 12);
  // An event shows on the first session on or after its day (the chart's axis holds only traded sessions).
  const snap = (day: string) => dates.find((x) => x >= day) ?? null;
  const numbered = d.events.map((e, i) => ({ ...e, n: i + 1, at: snap(e.day) }));
  const point = active !== null ? data[active] : undefined;
  const one = shown ? traded.find((b) => b.code === shown) : undefined;

  return (
    <div className="cat-track" data-testid="issuer-prices">
      <div className="cat-price-now" aria-live="polite">
        <div className="muted cat-price-sub">
          {point
            ? `${point.date} · median ${fmtNum(point.median)} · ${Object.entries(point.values)
                .map(([k, v]) => `${k} ${fmtNum(v)}`)
                .join(" · ")}`
            : `${traded.length} bond${traded.length === 1 ? "" : "s"} with trades, ${dates[0]} to ${dates.at(-1)}. Prices in % of nominal, traded sessions only.`}
        </div>
      </div>
      <div className="cat-chart cat-chart-tall" data-testid="issuer-prices-chart">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={chartMargin(narrow)}
            onMouseMove={(st) => setActive(indexOf(st))}
            onTouchMove={(st) => setActive(indexOf(st))}
            onMouseLeave={() => setActive(null)}
          >
            <CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="date" stroke="var(--muted)" {...timeAxisProps(axis)} />
            <YAxis
              domain={[
                (min: number) => Math.floor(Math.min(min, 90) / 10) * 10,
                (max: number) => Math.ceil(Math.max(max, 100) / 5) * 5,
              ]}
              allowDecimals={false}
              tickFormatter={(v: number) => fmtNum(v, 0)}
              stroke="var(--muted)"
              {...(narrow ? narrowYAxis : { width: 36, tick: { fontSize: 12 } })}
            />
            <Tooltip
              content={() => null}
              cursor={{ stroke: "var(--muted)", strokeDasharray: "3 3" }}
              isAnimationActive={false}
            />
            {yearLines(axis)}
            <ReferenceLine y={100} stroke="var(--muted)" strokeDasharray="2 4" />
            {numbered
              .filter((e) => e.at)
              .map((e) => (
                <ReferenceLine
                  key={e.id}
                  x={e.at!}
                  stroke={TONE[e.weight]}
                  strokeWidth={e.weight === "flag" ? 1.5 : 1}
                  strokeDasharray={e.weight === "flag" ? undefined : "3 3"}
                  label={{ value: String(e.n), position: "insideTop", fill: TONE[e.weight], fontSize: 11 }}
                  ifOverflow="hidden"
                />
              ))}
            {traded.map((b) => (
              <Line
                key={b.isin}
                name={b.code}
                dataKey={(r: { values: Record<string, number> }) => r.values[b.code] ?? null}
                stroke="var(--accent)"
                strokeOpacity={one ? (one.code === b.code ? 1 : 0.12) : 0.35}
                strokeWidth={one?.code === b.code ? 2 : 1}
                dot={false}
                connectNulls
                isAnimationActive={false}
              />
            ))}
            {!one && (
              <Line
                dataKey="median"
                stroke="var(--fg)"
                strokeWidth={2}
                dot={false}
                connectNulls
                isAnimationActive={false}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="chart-chips">
        <button
          type="button"
          className={`chart-chip${shown === null ? "" : " off"}`}
          aria-pressed={shown === null}
          onClick={() => setShown(null)}
        >
          <span className="chart-swatch solid" style={{ color: "var(--fg)" }} aria-hidden />
          Median of its bonds
        </button>
        {traded.map((b) => (
          <button
            key={b.isin}
            type="button"
            className={`chart-chip${shown === b.code ? "" : " off"}`}
            aria-pressed={shown === b.code}
            onClick={() => setShown(shown === b.code ? null : b.code)}
          >
            {b.code}
          </button>
        ))}
      </div>
      {numbered.length === 0 ? (
        <p className="muted">
          No events recorded: the agent records them from the company's current reports (catalyst events put), and GPW's
          measures come by themselves.
        </p>
      ) : (
        <div className="table-wrap">
          <table className="static" data-testid="issuer-prices-events">
            <thead>
              <tr>
                <th className="left">#</th>
                <th className="left">Day</th>
                <th className="left">Event</th>
                <th title="Median price of its bonds on their last trade before the day">Before</th>
                <th title="Median change in price points to the last trade within a week from the day">Week</th>
                <th title="Median change in price points to the last trade within 30 days from the day">Month</th>
              </tr>
            </thead>
            <tbody>
              {numbered.map((e) => (
                <tr key={e.id}>
                  <td className="left num">{e.n}</td>
                  <td
                    className="left num"
                    title={
                      e.undated
                        ? "Publication not recorded: the event's own date"
                        : e.date !== e.day
                          ? `Happened ${e.date}`
                          : undefined
                    }
                  >
                    {e.day}
                    {e.undated && "*"}
                  </td>
                  <td className="left wrap">
                    <span className={`cat-outcome ${BADGE[e.weight]}`}>{e.label}</span> {e.text}{" "}
                    <span className="muted">
                      ({e.ref}
                      {e.codes.length ? `; ${e.codes.join(", ")}` : ""})
                    </span>
                  </td>
                  <td className="num">{e.reaction.before === null ? "–" : fmtNum(e.reaction.before)}</td>
                  <td className={`num ${e.reaction.week !== null && e.reaction.week < 0 ? "neg" : ""}`}>
                    {points(e.reaction.week)}
                  </td>
                  <td className={`num ${e.reaction.month !== null && e.reaction.month < 0 ? "neg" : ""}`}>
                    {points(e.reaction.month)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted cat-facts">
        Events show on the day their report was published (* where it wasn't recorded: the day it happened). Week and
        month: the median move, in price points, of its bonds that traded in the 60 days before and again after. Thin
        trading makes single moves noisy: compare several events and bonds.
      </p>
    </div>
  );
}
