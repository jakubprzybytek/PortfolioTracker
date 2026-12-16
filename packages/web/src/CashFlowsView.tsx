import { Fragment, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, LabelList, Rectangle, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { CashFlowReport, CashFlowRow, YearCashFlows } from "@portfolio/core";
import { API_URL, apiSend } from "./api.ts";
import { LimitsPanel } from "./Limits.tsx";
import { fmtCompact, fmtInt, fmtPln, fmtTime, signClass, today } from "./format.ts";
import { ChartBusy, ChartPlaceholder, SkeletonRows } from "./Placeholders.tsx";
import { stepTicks } from "./ticks.ts";
import { useApi } from "./useApi.ts";
import { chartMargin, narrowYAxis, useNarrow } from "./useNarrow.ts";

export interface CashFlowsResponse extends CashFlowReport {
  /** The spreadsheet feed's token: when it was made and last used (the token itself is shown only when made). */
  feed: { createdAt: string; lastUsedAt: string | null } | null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Whole złoty in the grid (the exact amount in its tooltip), empty for nothing. */
const cell = (v: number) => (v === 0 ? "" : fmtInt(Math.round(v)));

/** The feed's URL for IMPORTDATA: on the site's own domain (the Router passes /api to the API). */
export const feedUrl = (token: string, year: string) => {
  const url = new URL(`${API_URL}/feeds/cash-flows.csv`, window.location.origin);
  url.searchParams.set("year", year);
  url.searchParams.set("token", token);
  return url.toString();
};

/**
 * Cash flows (the sheet's "Wpłaty/wypłaty" tab): deposits and withdrawals per account and month of a year, in PLN at
 * the NBP rate of the day before; a row folds out into its deposits and withdrawals. Below, the link that serves the
 * same figures to a spreadsheet (IMPORTDATA).
 */
export function CashFlowsView({ params, setParams }: { params: Record<string, string>; setParams: (p: Record<string, string | undefined>) => void }) {
  const thisYear = today().slice(0, 4);
  const year = params["year"] ?? thisYear;
  const data = useApi<CashFlowsResponse>("/cash-flows", { year });
  const d = data.data?.year === Number(year) ? data.data : undefined;
  const narrow = useNarrow();
  const open = params["account"] ?? null;
  const toggle = (a: string) => setParams({ ...params, account: open === a ? undefined : a });
  const years = [...new Set([Number(thisYear), ...(data.data?.years ?? [])])].sort((a, b) => b - a);

  return (
    <>
      <header className="view-header">
        <h2 className="view-title">Cash flows</h2>
        <label className="cf-year">
          <span className="muted">Year</span>
          <select value={year} onChange={(e) => setParams({ year: e.target.value === thisYear ? undefined : e.target.value })} data-testid="cf-year">
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
      </header>
      <p className="muted hs-intro">
        Money paid into and taken out of each account, per month: a row folds out into deposits and withdrawals. In PLN, another currency at the NBP rate of the day
        before. Transfers between your own accounts count on both sides.
      </p>
      {data.error && <p className="error callout">{data.error}</p>}
      {d?.missingRates && <p className="error callout">No NBP rate for: {d.missingRates.join("; ")}. Those months are incomplete.</p>}

      <section className="panel cf-years">
        <h3>Net deposits per year</h3>
        <YearsChart years={data.data?.byYear ?? []} selected={Number(year)} thisYear={Number(thisYear)} loading={data.loading} onSelect={(y) => setParams({ year: y === Number(thisYear) ? undefined : String(y) })} />
      </section>

      <LimitsPanel />

      {narrow ? (
        <ul className="hs-list panel" data-testid="cf-table">
          {!d && data.loading && <li className="muted">Loading…</li>}
          {d && <NarrowRow name="Total" row={d.total} total open={open === "Total"} onToggle={() => toggle("Total")} />}
          {d?.accounts.map((a) => <NarrowRow key={a.account} name={a.account} row={a} open={open === a.account} onToggle={() => toggle(a.account)} />)}
          {d && d.accounts.length === 0 && <li className="muted">No deposits or withdrawals in {year}.</li>}
        </ul>
      ) : (
        <div className="table-wrap">
          <table className="static compact cf-table" data-testid="cf-table">
            <thead>
              <tr>
                <th className="left">Account</th>
                {MONTHS.map((m) => (
                  <th key={m}>{m}</th>
                ))}
                <th>{year}</th>
              </tr>
            </thead>
            <tbody>
              {!d && data.loading && <SkeletonRows rows={6} cols={14} />}
              {d?.accounts.map((a) => {
                const isOpen = open === a.account;
                return (
                  <Fragment key={a.account}>
                    <tr className={`clickable${isOpen ? " selected" : ""}`} onClick={() => toggle(a.account)} aria-expanded={isOpen} data-testid="cf-row" data-account={a.account}>
                      <td className="left">
                        <span className="caret" aria-hidden>
                          {isOpen ? "▾" : "▸"}
                        </span>{" "}
                        {a.account}
                      </td>
                      <MonthCells values={a.net} signed />
                      <td className={signClass(a.totals.net)} title={fmtPln(a.totals.net)} data-testid="cf-year-net">
                        {fmtInt(Math.round(a.totals.net))}
                      </td>
                    </tr>
                    {isOpen && (
                      <>
                        <tr className="sale-pair" data-testid="cf-deposits">
                          <td className="left">└ deposits</td>
                          <MonthCells values={a.deposits} />
                          <td title={fmtPln(a.totals.deposits)}>{cell(a.totals.deposits)}</td>
                        </tr>
                        <tr className="sale-pair" data-testid="cf-withdrawals">
                          <td className="left">└ withdrawals</td>
                          <MonthCells values={a.withdrawals} />
                          <td title={fmtPln(a.totals.withdrawals)}>{cell(a.totals.withdrawals)}</td>
                        </tr>
                      </>
                    )}
                  </Fragment>
                );
              })}
              {d && d.accounts.length === 0 && (
                <tr>
                  <td className="left muted" colSpan={14}>
                    No deposits or withdrawals in {year}.
                  </td>
                </tr>
              )}
              {d && d.accounts.length > 0 && (
                <tr className="total" data-testid="cf-total">
                  <td className="left">Total</td>
                  <MonthCells values={d.total.net} signed />
                  <td className={signClass(d.total.totals.net)} title={fmtPln(d.total.totals.net)}>
                    {fmtInt(Math.round(d.total.totals.net))}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <FeedPanel year={year} feed={data.data?.feed} onChange={data.reload} />
    </>
  );
}

interface BarGeometry {
  x?: number | string;
  y?: number | string;
  width?: number | string;
  height?: number | string;
  value?: unknown;
}

/** Money in up (blue, rounded on top), money out down (amber, rounded at the bottom), whichever way Recharts sizes it. */
function NetBar({ x = 0, y = 0, width = 0, height = 0, payload }: BarGeometry & { payload?: { net: number } }) {
  const out = (payload?.net ?? 0) < 0;
  const [top, h] = [Math.min(Number(y), Number(y) + Number(height)), Math.abs(Number(height))];
  return <Rectangle x={Number(x)} y={top} width={Number(width)} height={h} radius={out ? [0, 0, 4, 4] : [4, 4, 0, 0]} fill={out ? "var(--cf-out)" : "var(--cf-in)"} />;
}

/** The net's value at the bar's end: above a bar going up, below one going down. */
function NetLabel({ x = 0, y = 0, width = 0, height = 0, value }: BarGeometry) {
  const v = Number(value);
  if (!Number.isFinite(v)) return null;
  const end = v < 0 ? Math.max(Number(y), Number(y) + Number(height)) + 14 : Math.min(Number(y), Number(y) + Number(height)) - 6;
  return (
    <text x={Number(x) + Number(width) / 2} y={end} textAnchor="middle" fontSize={12} fill="var(--fg)" data-testid="cf-net-label">
      {fmtCompact(v)}
    </text>
  );
}

/** The year's label on the axis: * marks this year, still going. */
const yearLabel = (y: number, thisYear: number) => (y === thisYear ? `${y}*` : String(y));

function YearTip({ active, y, thisYear }: { active?: boolean; y?: YearCashFlows; thisYear: number }) {
  if (!active || !y) return null;
  return (
    <div className="chart-tip">
      <div>
        {y.year}
        {y.year === thisYear ? " so far" : ""}
      </div>
      <div>Deposits {fmtPln(y.deposits)}</div>
      <div>Withdrawals {fmtPln(y.withdrawals)}</div>
      <div className={signClass(y.net)}>
        <b>Net {fmtPln(y.net)}</b>
      </div>
    </div>
  );
}

/**
 * Every year's net deposits (deposits − withdrawals), all accounts together, as one bar each with its value, so years
 * compare at a glance; the deposits and withdrawals behind it in the tooltip. The year shown in the table is shaded;
 * a click on another year shows that one.
 */
function YearsChart({ years, selected, thisYear, loading, onSelect }: { years: YearCashFlows[]; selected: number; thisYear: number; loading: boolean; onSelect: (year: number) => void }) {
  const narrow = useNarrow();
  const height = 200;
  if (years.length === 0)
    return (
      <ChartPlaceholder loading={loading} height={height}>
        No deposits or withdrawals yet.
      </ChartPlaceholder>
    );
  const rows = years.map((y) => ({ ...y, label: yearLabel(y.year, thisYear), y }));
  // Even steps (1, 2, 2.5 or 5 × a power of ten), with room past the longest bar for its value.
  const nets = rows.map((r) => r.net);
  const [lo, hi] = [Math.min(0, ...nets) * 1.15, Math.max(0, ...nets) * 1.15];
  const pow = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(hi - lo, 1))) - 1);
  const { ticks } = stepTicks(lo, hi, [1, 2, 2.5, 5, 10, 20, 25, 50].map((s) => s * pow), 5);
  const selectedLabel = rows.find((r) => r.year === selected)?.label;
  return (
    <>
      <div className="chart-frame cf-years-chart" data-testid="cf-years-chart" style={{ width: "100%", height }}>
        <ResponsiveContainer>
          <ComposedChart
            data={rows}
            margin={chartMargin(narrow)}
            barCategoryGap="28%"
            onClick={(e: { activeIndex?: number | string | null } | null) => {
              const r = e?.activeIndex == null ? undefined : rows[Number(e.activeIndex)];
              if (r) onSelect(r.year);
            }}
          >
            <CartesianGrid stroke="var(--border)" vertical={false} />
            {selectedLabel && <ReferenceArea x1={selectedLabel} x2={selectedLabel} fill="var(--band)" fillOpacity={1} ifOverflow="extendDomain" />}
            <XAxis dataKey="label" tick={{ fontSize: 12 }} stroke="var(--muted)" />
            <YAxis {...(narrow ? narrowYAxis : { width: 56, tick: { fontSize: 12 } })} stroke="var(--muted)"
              domain={[ticks[0]!, ticks.at(-1)!]}
              ticks={ticks}
              interval={0}
              tickFormatter={(v: number) => fmtCompact(v)}
            />
            <ReferenceLine y={0} stroke="var(--muted)" />
            <Tooltip
              cursor={{ fill: "var(--band)" }}
              content={({ active, payload }) => <YearTip active={active} y={(payload?.[0]?.payload as { y?: YearCashFlows } | undefined)?.y} thisYear={thisYear} />}
            />
            <Bar dataKey="net" isAnimationActive={false} shape={NetBar}>
              <LabelList dataKey="net" content={NetLabel} />
            </Bar>
          </ComposedChart>
        </ResponsiveContainer>
        <ChartBusy busy={loading} />
      </div>
    </>
  );
}

function MonthCells({ values, signed = false }: { values: number[]; signed?: boolean }) {
  return (
    <>
      {values.map((v, i) => (
        <td key={i} className={signed ? signClass(v) : ""} title={v ? `${MONTHS_LONG[i]}: ${fmtPln(v)}` : undefined}>
          {cell(v)}
        </td>
      ))}
    </>
  );
}

/** Phones: the account and the year's balance, money in and out under it; open, the months with any. */
function NarrowRow({ name, row, total = false, open, onToggle }: { name: string; row: CashFlowRow; total?: boolean; open: boolean; onToggle: () => void }) {
  const months = row.net.map((v, i) => ({ i, v })).filter(({ i }) => row.deposits[i] || row.withdrawals[i]);
  return (
    <li className={`${open ? "selected" : ""}${total ? " cf-total" : ""}`} data-testid={total ? "cf-total" : "cf-row"} data-account={total ? undefined : name}>
      <button type="button" className="hs-item" onClick={onToggle} aria-expanded={open}>
        <span className="hs-line">
          <span>{total ? <strong>{name}</strong> : name}</span>
          <span className={signClass(row.totals.net)} data-testid="cf-year-net">
            {fmtPln(row.totals.net)}
          </span>
        </span>
        <span className="hs-line muted">
          <span>in {fmtPln(row.totals.deposits)}</span>
          <span>out {fmtPln(row.totals.withdrawals)}</span>
        </span>
      </button>
      {open && (
        <ul className="sale-pairs" data-testid="cf-months">
          {months.length === 0 && <li className="muted">Nothing this year.</li>}
          {months.map(({ i, v }) => (
            <li key={i}>
              <span className="hs-line">
                <span>{MONTHS_LONG[i]}</span>
                <span className={signClass(v)}>{fmtPln(v)}</span>
              </span>
              <span className="hs-line muted">
                <span>in {fmtPln(row.deposits[i]!)}</span>
                <span>out {fmtPln(row.withdrawals[i]!)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * The spreadsheet link: create one (its token is shown only then, in a ready IMPORTDATA formula), replace it or
 * revoke it; replacing and revoking ask first, since the spreadsheet using the old link stops getting figures.
 */
function FeedPanel({ year, feed, onChange }: { year: string; feed: CashFlowsResponse["feed"] | undefined; onChange: () => void }) {
  const [made, setMade] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"replace" | "revoke" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setConfirm(null);
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const create = () =>
    run(async () => {
      const r = await apiSend<{ token: string }>("POST", "/feed-token");
      setMade(r.token);
      setCopied(false);
    });
  const revoke = () =>
    run(async () => {
      await apiSend("DELETE", "/feed-token");
      setMade(null);
    });
  const formula = made ? `=IMPORTDATA("${feedUrl(made, year)}")` : "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(formula);
      setCopied(true);
    } catch {
      setError("Couldn't copy: select the formula and copy it.");
    }
  };

  return (
    <section className="panel cf-feed" data-testid="cf-feed">
      <h3>Spreadsheet link</h3>
      <p className="muted">
        The figures above as CSV, for a spreadsheet: paste the formula into a cell and the summary (a header, the total, one row per account) fills in from there. Anyone
        with the link can read these figures, so share the spreadsheet with care.
      </p>
      {feed === undefined && <p className="muted">Loading…</p>}
      {feed === null && !made && <p data-testid="cf-feed-state">No link.</p>}
      {feed && (
        <p data-testid="cf-feed-state">
          Link created {fmtTime(feed.createdAt)}, {feed.lastUsedAt ? `last used ${fmtTime(feed.lastUsedAt)}` : "not used yet"}.
        </p>
      )}
      {made && (
        <div className="cf-made">
          <div className="cf-formula">
            <input readOnly value={formula} onFocus={(e) => e.target.select()} aria-label="IMPORTDATA formula" data-testid="cf-formula" />
            <button type="button" className="primary" onClick={() => void copy()} data-testid="cf-copy">
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="muted">Shown only now: the app keeps only a fingerprint of it. For {year}; change the year in the formula for another.</p>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <div className="cf-buttons">
        {confirm ? (
          <>
            <span>The spreadsheet using the current link stops getting figures.</span>
            <button type="button" className="danger" onClick={() => void (confirm === "replace" ? create() : revoke())} disabled={busy} data-testid="cf-confirm">
              {confirm === "replace" ? "Replace" : "Revoke"}
            </button>
            <button type="button" className="link" onClick={() => setConfirm(null)} disabled={busy}>
              Cancel
            </button>
          </>
        ) : feed ? (
          <>
            <button type="button" className="primary" onClick={() => setConfirm("replace")} disabled={busy} data-testid="cf-replace">
              Create new link
            </button>
            <button type="button" className="danger-link" onClick={() => setConfirm("revoke")} disabled={busy} data-testid="cf-revoke">
              Revoke
            </button>
          </>
        ) : (
          feed === null &&
          !made && (
            <button type="button" className="primary" onClick={() => void create()} disabled={busy} data-testid="cf-create">
              Create link
            </button>
          )
        )}
      </div>
    </section>
  );
}
