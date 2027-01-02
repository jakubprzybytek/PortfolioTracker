import { useCallback, useEffect, useMemo, useState } from "react";
import type { Price, PriceRow, Transaction } from "../app/types.ts";
import { useApi } from "../app/useApi.ts";
import { InstrumentSettingsButton } from "../instrument/InstrumentView.tsx";
import { CLASS_LABELS } from "../ui/Allocation.tsx";
import { ChartPanel } from "../ui/ChartPanel.tsx";
import { ClassDot } from "../ui/ClassMarks.tsx";
import { FilterBar, FilterSelect, FilterText, FilterToggle, matchesText, uniqueOptions } from "../ui/Filters.tsx";
import {
  addDays,
  fmtNum,
  fmtPct,
  fmtTime,
  priceAgeTitle,
  type RangeKey,
  rangeBefore,
  rangeFrom,
  signClass,
  today,
  typeLabel,
} from "../ui/format.ts";
import { InstrumentLabel } from "../ui/InstrumentLabel.tsx";
import { SkeletonRows } from "../ui/Placeholders.tsx";
import { RangePicker } from "../ui/RangePicker.tsx";
import { RefreshPrices } from "../ui/RefreshPrices.tsx";
import { SortTh } from "../ui/SortTh.tsx";
import { useShowClosed } from "../ui/showClosed.ts";
import { parseSort, type Sort, type SortValue, sortParam, sortRows } from "../ui/sort.ts";
import { StickyTable, useStickyToolbar } from "../ui/sticky.tsx";
import { PriceChart } from "./PriceChart.tsx";

/** Bonds are priced in % of nominal; other instruments in their currency; retail bonds show their interest rate. */
const fmtPrice = (r: PriceRow) =>
  r.rate
    ? `${fmtNum(r.rate.current * 100)}% p.a.`
    : r.price === null
      ? "–"
      : r.type.startsWith("BOND")
        ? `${fmtNum(r.price)}%`
        : `${fmtNum(r.price)} ${r.currency}`;

const SORT_KEYS = ["instrument", "type", "class", "price", "date", "change"] as const;

/** The value a column sorts by (retail bonds by their rate, which is what their price column shows). */
function sortValue(r: PriceRow, key: string): SortValue {
  switch (key) {
    case "instrument":
      return r.code;
    case "type":
      return typeLabel(r.type);
    case "class":
      return CLASS_LABELS[r.assetClass];
    case "price":
      return r.rate ? r.rate.current * 100 : r.price;
    case "date":
      return r.priceDate;
    case "change":
      return r.change1y;
  }
  return null;
}

/**
 * Held instruments: asset class, latest price, its date, change over a year. Filter by asset type, class and free text (name or code). Clicking a row shows its price
 * chart in a resizable panel docked to the bottom (as in Holdings); the open chart and the filter are in the URL.
 * "Show closed" (shared with Holdings while the app is open) adds the instruments traded but held no more, greyed, after the others: their last price
 * and the year up to it; their chart ranges count back from a month after the last transaction (ALL: from a month before the first).
 * The filters and the table's header stay at the top while the list scrolls (as in Transactions). A header click sorts by
 * that column (`sort` in the URL), the closed instruments still after the held ones.
 */
export function PricesView({
  params,
  setParams,
}: {
  params: Record<string, string>;
  setParams: (p: Record<string, string | undefined>) => void;
}) {
  const [showClosed, setShowClosed] = useShowClosed();
  const rows = useApi<PriceRow[]>("/prices", { closed: showClosed ? "1" : undefined });
  const type = params["type"] ?? "";
  const cls = params["class"] ?? "";
  const text = params["q"] ?? "";
  const selected = params["chart"] ?? null;
  const sort = parseSort(params["sort"], SORT_KEYS);
  const setSort = (s: Sort | null) => setParams({ ...params, sort: sortParam(s) });
  const [range, setRange] = useState<RangeKey>("1Y");
  const [panelHeight, setPanelHeight] = useState(0);
  const all = rows.data ?? [];
  const sel = all.find((r) => r.isin === selected);
  // An instrument held no more: the range counts back from a month after its last transaction (ALL: from a month before its first).
  const span = sel?.closed;
  const spanEnd = span ? addDays(span.lastDate, 31) : undefined;
  const prices = useApi<Price[]>(
    selected ? `/instruments/${selected}/prices` : null,
    span && spanEnd
      ? { from: rangeBefore(range, spanEnd, addDays(span.firstDate, -31)), to: spanEnd }
      : { from: rangeFrom(range), to: today() },
  );
  const txs = useApi<Transaction[]>(selected ? `/instruments/${selected}/transactions` : null);
  // Held ones by code, then the closed ones by code.
  const byCode = all
    .filter((r) => (!type || r.type === type) && (!cls || r.assetClass === cls) && matchesText(text, r))
    .sort((a, b) => Number(!!a.closed) - Number(!!b.closed) || a.code.localeCompare(b.code));
  // A chosen column orders the held ones, then the closed ones.
  const shown = [
    ...sortRows(
      byCode.filter((r) => !r.closed),
      sort,
      sortValue,
    ),
    ...sortRows(
      byCode.filter((r) => r.closed),
      sort,
      sortValue,
    ),
  ];
  const closedCount = shown.filter((r) => r.closed).length;
  const types = useMemo(() => uniqueOptions(all, (r) => ({ value: r.type, label: typeLabel(r.type) })), [all]);
  const classes = useMemo(
    () => uniqueOptions(all, (r) => ({ value: r.assetClass, label: CLASS_LABELS[r.assetClass] })),
    [all],
  );
  const newest = all
    .filter((r) => !r.closed)
    .map((r) => r.priceDate)
    .filter((d): d is string => !!d)
    .sort()
    .at(-1);
  const [toolbar, stickyStyle] = useStickyToolbar();
  const closeChart = useCallback(() => setParams({ ...params, chart: undefined }), [params, setParams]);

  // Keep the clicked row visible above the panel.
  useEffect(() => {
    if (!selected || panelHeight === 0) return;
    const row = document.querySelector<HTMLElement>("tr.selected");
    if (!row) return;
    const bottom = row.getBoundingClientRect().bottom;
    if (bottom > window.innerHeight - panelHeight)
      window.scrollBy({ top: bottom - (window.innerHeight - panelHeight) + 16, behavior: "smooth" });
  }, [selected, panelHeight]);

  return (
    <div style={stickyStyle}>
      <header className="view-header">
        <h2 className="view-title">Prices</h2>
        <span className="view-meta">
          <span className="muted" data-testid="prices-date">
            {newest ? (
              <>
                as of <span className="nowrap">{newest}</span>
              </>
            ) : rows.loading ? (
              "Loading…"
            ) : (
              ""
            )}
          </span>
          <RefreshPrices />
        </span>
      </header>
      {rows.error && <p className="error">{rows.error}</p>}

      <div className="sticky-toolbar" ref={toolbar} data-testid="prices-toolbar">
        <FilterBar
          compact
          activeCount={[type, cls].filter(Boolean).length + (showClosed ? 1 : 0)}
          search={
            <FilterText
              label="Instrument"
              value={text}
              onChange={(v) => setParams({ ...params, q: v || undefined })}
              testId="filter-text"
            />
          }
          active={!!(type || cls || text)}
          onReset={() => setParams({ chart: selected ?? undefined, sort: sortParam(sort) })}
          summary={
            rows.loading
              ? "Loading…"
              : `${shown.length - closedCount} of ${all.filter((r) => !r.closed).length} instruments${showClosed ? ` + ${closedCount} closed` : ""}`
          }
        >
          <FilterSelect
            label="Asset type"
            value={type}
            options={types}
            onChange={(v) => setParams({ ...params, type: v || undefined })}
            testId="filter-type"
          />
          <FilterSelect
            label="Class"
            value={cls}
            options={classes}
            onChange={(v) => setParams({ ...params, class: v || undefined })}
            testId="filter-class"
            width="8rem"
          />
          <FilterToggle
            label="Show closed"
            checked={showClosed}
            onChange={setShowClosed}
            testId="show-closed"
            title="Also the instruments traded but held no more"
          />
        </FilterBar>
      </div>

      <StickyTable
        testId="prices-table"
        head={
          <tr>
            <SortTh label="Instrument" sortKey="instrument" sort={sort} onSort={setSort} className="left" />
            <SortTh label="Type" sortKey="type" sort={sort} onSort={setSort} className="left" />
            <SortTh label="Class" sortKey="class" sort={sort} onSort={setSort} className="left" />
            <SortTh label="Price" sortKey="price" sort={sort} onSort={setSort} />
            <SortTh label="Price date" sortKey="date" sort={sort} onSort={setSort} firstDesc />
            <SortTh label="1 year" sortKey="change" sort={sort} onSort={setSort} firstDesc />
          </tr>
        }
      >
        <tbody>
          {!rows.data && rows.loading && <SkeletonRows rows={8} cols={6} />}
          {shown.map((r) => (
            <tr
              key={r.isin}
              className={`clickable${r.closed ? " closed" : ""}${r.isin === selected ? " selected" : ""}`}
              onClick={() => setParams({ ...params, chart: r.isin === selected ? undefined : r.isin })}
              title={
                r.closed
                  ? `Held no more: traded ${r.closed.firstDate} – ${r.closed.lastDate}. Show its price then.`
                  : "Show its price over time"
              }
              data-testid={`price-${r.code}`}
            >
              <td className="left instrument">
                <InstrumentLabel code={r.code} name={r.name} />
              </td>
              <td className="left">{typeLabel(r.type)}</td>
              <td
                className="left"
                title={
                  r.assetClassSet
                    ? "Set by hand (change it in the instrument's settings: the cog in its chart)"
                    : "By the rule: the type; an ETF with “bond” in its name = bonds"
                }
                data-testid="price-class"
              >
                <ClassDot cls={r.assetClass} />
                {CLASS_LABELS[r.assetClass]}
                {r.assetClassSet && (
                  <span className="flag" data-testid="class-set">
                    set
                  </span>
                )}
              </td>
              <td>{fmtPrice(r)}</td>
              {r.closed ? (
                <>
                  <td title={`Last price; last transaction ${r.closed.lastDate}`}>
                    {r.priceDate ?? (r.type === "BOND_RETAIL" ? "calculated" : "no price")}
                    <span className="flag" data-testid="closed-flag">
                      closed {r.closed.lastDate}
                    </span>
                  </td>
                  <td
                    className={signClass(r.change1y)}
                    title={
                      r.yearAgo
                        ? `${fmtNum(r.yearAgo.price)} on ${r.yearAgo.date}, a year before the last price`
                        : "no price a year before the last one"
                    }
                  >
                    {r.change1y === null ? "–" : fmtPct(r.change1y * 100)}
                  </td>
                </>
              ) : r.type === "BOND_RETAIL" ? (
                <>
                  <td className="muted" title="Not traded: value = nominal + interest at the published rate">
                    calculated
                  </td>
                  <td className="muted" title="Rate in the previous interest year">
                    {r.rate?.previous == null ? "–" : `${fmtNum(r.rate.previous * 100)}% before`}
                  </td>
                </>
              ) : (
                <>
                  <td
                    className={r.stale || (r.priceDate && newest && r.priceDate < newest) ? "muted" : ""}
                    title={r.stale ? "Older than a week: no recent price" : priceAgeTitle(r.priceDate, r.priceTime)}
                  >
                    {r.priceDate ?? "no price"}
                    {r.priceTime && (
                      <span className="price-time" data-testid="price-time">
                        {fmtTime(r.priceTime)}
                      </span>
                    )}
                    {r.stale && r.priceDate && <span className="flag">stale</span>}
                    {r.manual && (
                      <span
                        className="flag"
                        title="Valued by hand: a new value in the instrument's settings (the cog in its chart)"
                      >
                        manual
                      </span>
                    )}
                  </td>
                  <td
                    className={signClass(r.change1y)}
                    title={r.yearAgo ? `${fmtNum(r.yearAgo.price)} on ${r.yearAgo.date}` : "no price a year ago"}
                  >
                    {r.change1y === null ? "–" : fmtPct(r.change1y * 100)}
                  </td>
                </>
              )}
            </tr>
          ))}
          {!rows.loading && shown.length === 0 && (
            <tr>
              <td className="left muted" colSpan={6}>
                {all.length === 0 ? "Nothing held yet." : "No instruments match the filters."}
              </td>
            </tr>
          )}
        </tbody>
      </StickyTable>

      {/* Room below the list so its last rows can scroll above the docked chart. */}
      {selected && <div style={{ height: panelHeight }} aria-hidden />}
      {selected && (
        <ChartPanel
          actions={
            <>
              <RangePicker value={range} onChange={setRange} busy={prices.loading} testId="price-range" />
              <span className="chart-panel-actions-end">
                <InstrumentSettingsButton isin={selected} from="prices" />
              </span>
            </>
          }
          onClose={closeChart}
          onHeight={setPanelHeight}
          title={
            <span data-testid="price-title">
              {sel?.code ?? selected}{" "}
              <span className="muted" style={{ fontWeight: 400 }}>
                {sel && sel.name !== sel.code ? sel.name : ""}
                {sel?.type === "BOND_LISTED" || sel?.type === "BOND_CORPORATE"
                  ? " · clean price, % of nominal"
                  : sel?.type === "BOND_IBKR"
                    ? sel.calculated
                      ? ` · calculated (constant yield between your trades and redemption), % of nominal in ${sel.currency}`
                      : ` · clean price on Börse Stuttgart, % of nominal in ${sel.currency}`
                    : sel?.type === "BOND_RETAIL"
                      ? " · value per bond, PLN (calculated, nominal 100)"
                      : sel
                        ? ` · close, ${sel.currency}`
                        : ""}
                {prices.data?.some((p) => p.nominal != null) && " · dashed: indexed nominal per bond, PLN (right axis)"}
              </span>
            </span>
          }
        >
          <div style={{ flex: 1, minHeight: 0 }}>
            {prices.error ? (
              <p className="error">{prices.error}</p>
            ) : (
              <PriceChart
                prices={prices.data ?? []}
                transactions={txs.data ?? []}
                calculated={sel?.type === "BOND_RETAIL"}
                loading={prices.loading}
                unit={
                  sel?.type === "BOND_LISTED" || sel?.type === "BOND_CORPORATE" || sel?.type === "BOND_IBKR"
                    ? "%"
                    : (sel?.currency ?? "")
                }
              />
            )}
          </div>
        </ChartPanel>
      )}
    </div>
  );
}
