import { useState } from "react";
import { fmtCompact, fmtInt, fmtPln } from "../ui/format.ts";
import { useNarrow } from "../ui/useNarrow.ts";

export interface Strip {
  id: string;
  name: string;
  color: string;
  /** One per year, in the order of `years`. */
  values: number[];
}

const PLOT = 190; // px shared by the strips' bars, so a złoty is as tall in each
const LABEL = 17; // px for the values above or below the bars

/**
 * Money per year as columns, one strip under another (one per asset class), all on one scale, so both a class over the
 * years and the classes within a year compare. Up = money in, down = money out. A year's column is a button that
 * shows that year; hovering or focusing it lists its figures.
 */
export function YearStrips({
  strips,
  years,
  selected,
  thisYear,
  detail,
  onSelect,
}: {
  strips: Strip[];
  years: number[];
  selected: number;
  thisYear: number;
  detail: (year: number) => [string, number][];
  onSelect: (year: number) => void;
}) {
  const narrow = useNarrow();
  const [tip, setTip] = useState<number | null>(null);
  const n = years.length;
  const sized = strips.map((s) => ({
    ...s,
    up: Math.max(0, ...s.values),
    down: Math.max(0, ...s.values.map((v) => -v)),
  }));
  const range = sized.reduce((s, x) => s + x.up + x.down, 0);
  const px = (v: number) => (range ? (v / range) * PLOT : 0);
  const labelled = n <= (narrow ? 9 : 20);
  const tipYear = tip === null ? undefined : years[tip];
  return (
    <div className="ys" data-testid="cf-years-chart">
      {sized.map((s) => {
        const above = px(s.up) + (s.up > 0 || s.down === 0 ? LABEL : 0);
        const sum = s.values.reduce((a, v) => a + v, 0);
        return (
          <div className="ys-strip" key={s.id} data-testid="cf-strip" data-id={s.id}>
            <div className="ys-name">
              <span>
                <i className="mix-dot" style={{ background: s.color }} aria-hidden />
                {s.name}
              </span>
              <small className="muted" title={fmtPln(sum)}>
                {fmtInt(Math.round(sum))} zł in all
              </small>
            </div>
            <div className="ys-plot" style={{ height: above + px(s.down) + (s.down > 0 ? LABEL : 0) }} aria-hidden>
              <div className="ys-zero" style={{ top: above }} />
              {s.values.map((v, i) => {
                const h = v === 0 ? 0 : Math.max(2, px(Math.abs(v)));
                return (
                  <div className="ys-cell" key={years[i]}>
                    {v !== 0 && (
                      <i
                        className={v < 0 ? "out" : ""}
                        style={{ top: v > 0 ? above - h : above, height: h, background: s.color }}
                      />
                    )}
                    {v !== 0 && (labelled || years[i] === selected) && (
                      <span style={{ top: v > 0 ? above - h - LABEL : above + h + 1 }} data-testid="cf-net-label">
                        {fmtCompact(v)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      {/* biome-ignore lint/a11y/useSemanticElements: the years' buttons, drawn under the bars */}
      <div className="ys-years" role="group" aria-label="Year">
        {years.map((y, i) => (
          <button
            key={y}
            type="button"
            className={y === selected ? "active" : ""}
            aria-pressed={y === selected}
            aria-label={`${y}: ${detail(y)
              .map(([k, v]) => `${k} ${fmtPln(v)}`)
              .join(", ")}`}
            onClick={() => onSelect(y)}
            onMouseEnter={() => setTip(i)}
            onMouseLeave={() => setTip(null)}
            onFocus={(e) => e.currentTarget.matches(":focus-visible") && setTip(i)}
            onBlur={() => setTip(null)}
            data-testid="cf-year-button"
            data-year={y}
          >
            {narrow && n > 9 ? `’${String(y).slice(2)}` : y}
            {y === thisYear ? "*" : ""}
          </button>
        ))}
      </div>
      {tip !== null && tipYear !== undefined && (
        <div className="ys-over">
          <div
            className="chart-tip ys-tip"
            style={tip < n / 2 ? { left: `${((tip + 1) / n) * 100}%` } : { right: `${((n - tip) / n) * 100}%` }}
            role="presentation"
          >
            <strong>
              {tipYear}
              {tipYear === thisYear ? " so far" : ""}
            </strong>
            {detail(tipYear).map(([k, v]) => (
              <div key={k}>
                <span>{k}</span>
                <span>{fmtPln(v)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
