import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmtCompact, fmtPln } from "./format.ts";
import { ChartBusy, ChartPlaceholder } from "./Placeholders.tsx";
import { timeAxisProps, yearLines } from "./TimeTick.tsx";
import { timeAxis } from "./timeAxis.ts";
import { amountAxis, chartMargin, narrowYAxis, useNarrow } from "./useNarrow.ts";

export interface ValuePoint {
  date: string;
  value: number;
  cost: number;
}

/**
 * Value (area) and what was paid (dashed) over time, in PLN. Fills its parent's height unless `height` is given.
 * Until the first data arrives (`loading`), a placeholder of the same size; reloading (a new range), dimmed with a spinner.
 */
export function ValueChart({
  data,
  testId,
  height,
  loading = false,
  labels = { value: "Value", cost: "Cost" },
}: {
  data: ValuePoint[];
  testId: string;
  height?: number;
  loading?: boolean;
  /** Tooltip names of the two lines. */
  labels?: { value: string; cost: string };
}) {
  const narrow = useNarrow();
  if (data.length === 0)
    return (
      <ChartPlaceholder loading={loading} height={height ?? "100%"}>
        No valuation history in this range.
      </ChartPlaceholder>
    );
  const gradient = `val-${testId}`;
  const axis = amountAxis(data.flatMap((d) => [d.value, d.cost]));
  const time = timeAxis(
    data.map((d) => d.date),
    narrow ? 6 : 12,
  );
  return (
    <div className="chart-frame" data-testid={testId} style={{ width: "100%", height: height ?? "100%" }}>
      <ResponsiveContainer>
        <AreaChart data={data} margin={chartMargin(narrow)}>
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.35} />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis dataKey="date" stroke="var(--muted)" {...timeAxisProps(time)} />
          <YAxis
            {...(narrow ? narrowYAxis : { width: 80, tick: { fontSize: 12 } })}
            stroke="var(--muted)"
            domain={axis.domain}
            ticks={axis.ticks}
            interval={0}
            allowDataOverflow
            tickFormatter={(v: number) => (narrow ? fmtCompact(v) : Math.round(v).toLocaleString("pl-PL"))}
          />
          <Tooltip
            formatter={(v, name) => [fmtPln(Number(v)), name === "value" ? labels.value : labels.cost]}
            contentStyle={{ background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 6 }}
          />
          {yearLines(time)}
          <Area
            type="monotone"
            dataKey="cost"
            baseValue={axis.domain[0]}
            stroke="var(--muted)"
            strokeDasharray="4 3"
            fill="none"
            dot={false}
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="value"
            baseValue={axis.domain[0]}
            stroke="var(--accent)"
            fill={`url(#${gradient})`}
            dot={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
      <ChartBusy busy={loading} />
    </div>
  );
}
