import type { PitYear, Sale } from "@portfolio/core";
import { SELF_DECLARED } from "@portfolio/core/valuation/sales";
import { Fragment, useMemo } from "react";
import { useApi } from "../app/useApi.ts";
import { FilterBar, FilterSelect, FilterText, matchesText, uniqueOptions } from "../ui/Filters.tsx";
import { fmtInt, fmtNum, fmtPct, fmtPln, signClass } from "../ui/format.ts";
import { InstrumentLabel } from "../ui/InstrumentLabel.tsx";
import { SkeletonRows } from "../ui/Placeholders.tsx";
import { useNarrow } from "../ui/useNarrow.ts";

export interface SalesResponse {
  sales: Sale[];
  years: PitYear[];
}

const KIND_LABELS: Record<Sale["type"], string> = { SELL: "sale", REDEMPTION: "redemption", WRITE_OFF: "write-off" };
const qty = (v: number) => fmtNum(v, Number.isInteger(v) ? 0 : 2);
const PIT_OPTIONS = [
  { value: "in", label: "In PIT-38" },
  { value: "out", label: "Not in PIT-38" },
];
const RETURN_TITLE =
  "Gain ÷ cost: the simple return on what those units cost, over the whole time they were held; not annualised (Holdings has the XIRR)";
const days = (d: number) => `${fmtInt(d)} ${d === 1 ? "day" : "days"}`;

/**
 * Sales (road map 9): every sale, redemption and write-off, newest first, each folding out into the buys FIFO matched
 * it against; on top, per year, the PIT-38 summary (sales at Polish brokers, PLN at NBP D-1; accounts you declare yourself: TaxView).
 */
export function SalesView({
  params,
  setParams,
}: {
  params: Record<string, string>;
  setParams: (p: Record<string, string | undefined>) => void;
}) {
  const data = useApi<SalesResponse>("/sales");
  const d = data.data;
  const narrow = useNarrow();
  const year = params["year"] ?? "";
  const account = params["account"] ?? "";
  const text = params["q"] ?? "";
  const pit = params["pit"] ?? "";
  const open = params["sale"] ?? null;
  const set = (p: Record<string, string | undefined>) => setParams({ ...params, ...p });

  const all = d?.sales ?? [];
  const shown = useMemo(
    () =>
      all.filter(
        (s) =>
          (!year || s.date.startsWith(year)) &&
          (!account || s.account === account) &&
          (!pit || s.pit === (pit === "in")) &&
          matchesText(text, s),
      ),
    [all, year, account, pit, text],
  );
  const allInYear = (y: number) => all.filter((s) => s.date.startsWith(String(y))).length;
  const pickYear = (y: number) =>
    year === String(y) && pit === "in" ? set({ year: undefined, pit: undefined }) : set({ year: String(y), pit: "in" });
  const years = uniqueOptions(all, (s) => ({ value: s.date.slice(0, 4), label: s.date.slice(0, 4) })).reverse();
  const accounts = uniqueOptions(all, (s) => ({ value: s.account, label: s.account }));
  const toggle = (s: Sale) => set({ sale: open === s.id ? undefined : s.id });
  const sum = (k: "proceeds" | "cost" | "gain") => Math.round(shown.reduce((n, s) => n + s[k], 0) * 100) / 100;

  return (
    <>
      <header className="view-header">
        <h2 className="view-title">Sales</h2>
      </header>
      <p className="muted hs-intro">
        Every sale, redemption and write-off in all your accounts, with what those units cost (FIFO, fees included) and
        what you gained; a row folds out into the buys it was matched against. Not all of them go into your tax return:
        the <b>PIT-38</b> panel adds up only those that do, and each row in the list is tagged <i>PIT-38</i> or says why
        it's left out. In PLN, another currency at the NBP rate of the day before, as for tax.
      </p>
      {data.error && <p className="error">{data.error}</p>}

      <section className="panel pit" data-testid="pit">
        <h3>PIT-38: what you declare</h3>
        {d && d.years.length === 0 && <p className="muted">No sales to declare.</p>}
        {(!d || d.years.length > 0) && (
          <table className="static compact" data-testid="pit-table">
            <thead>
              <tr>
                <th className="left">Year</th>
                {!narrow && (
                  <th title="Sales that go into PIT-38, of all the year's sales, redemptions and write-offs">
                    In PIT-38
                  </th>
                )}
                <th title="Przychód: what they brought in, net of fees">Proceeds</th>
                {!narrow && <th title="Koszty: what the units cost, fees included">Costs</th>}
                <th title="Dochód (or strata): proceeds − costs">Profit</th>
              </tr>
            </thead>
            <tbody>
              {!d && data.loading && <SkeletonRows rows={2} cols={narrow ? 3 : 5} />}
              {d?.years.map((y) => (
                <tr
                  key={y.year}
                  className={`clickable${year === String(y.year) && pit === "in" ? " selected" : ""}`}
                  onClick={() => pickYear(y.year)}
                  title="Show these in the list"
                  data-testid="pit-row"
                  data-year={y.year}
                >
                  <td className="left">
                    {y.year}
                    {narrow && (
                      <div className="sub muted" data-testid="pit-count">
                        {y.count} of {allInYear(y.year)} in PIT
                      </div>
                    )}
                  </td>
                  {!narrow && (
                    <td data-testid="pit-count">
                      {y.count} of {allInYear(y.year)}
                    </td>
                  )}
                  <td>
                    {fmtPln(y.proceeds)}
                    {narrow && <div className="sub muted">costs {fmtPln(y.cost)}</div>}
                  </td>
                  {!narrow && <td>{fmtPln(y.cost)}</td>}
                  <td className={signClass(y.gain)} data-testid="pit-gain">
                    {fmtPln(y.gain)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted pit-note">
          Counts sales in accounts at Polish brokers, to check against their PIT-8C. Left out, though listed below:
          redemptions (flat-taxed: the broker withholds it), anything in IKE/IKZE (tax-free), write-offs, retail
          treasury bonds (taxed at source), and accounts you declare yourself (a foreign broker: see{" "}
          <a href="#/tax">Tax</a>). A year here shows its PIT-38 sales in the list.
        </p>
      </section>

      <FilterBar
        active={!!(year || account || pit || text)}
        onReset={() => setParams({})}
        summary={
          d
            ? `${shown.length} of ${all.length} sales${shown.length ? ` · ${shown.filter((s) => s.pit).length} in PIT-38 · gain ${fmtPln(sum("gain"))}` : ""}`
            : ""
        }
      >
        <FilterSelect
          label="Year"
          value={year}
          options={years}
          onChange={(v) => set({ year: v || undefined })}
          testId="filter-year"
          width="7rem"
        />
        <FilterSelect
          label="Account"
          value={account}
          options={accounts}
          onChange={(v) => set({ account: v || undefined })}
          testId="filter-account"
        />
        <FilterSelect
          label="PIT-38"
          value={pit}
          options={PIT_OPTIONS}
          onChange={(v) => set({ pit: v || undefined })}
          testId="filter-pit"
          width="9rem"
        />
        <FilterText label="Instrument" value={text} onChange={(v) => set({ q: v || undefined })} testId="filter-text" />
      </FilterBar>

      {narrow ? (
        <ul className="hs-list panel" data-testid="sales-table">
          {!d && data.loading && <li className="muted">Loading…</li>}
          {shown.map((s) => (
            <li key={s.id} className={open === s.id ? "selected" : ""} data-testid="sale-row" data-id={s.id}>
              <button type="button" className="hs-item" onClick={() => toggle(s)} aria-expanded={open === s.id}>
                <span className="hs-line">
                  <span className="hs-what">
                    <InstrumentLabel code={s.code} name={s.name} />
                  </span>
                  <span className={signClass(s.gain)} data-testid="sale-gain">
                    {fmtPln(s.gain)}
                  </span>
                </span>
                <span className="hs-line muted">
                  <span>
                    {s.date} · {s.account} · {KIND_LABELS[s.type]} of {qty(s.quantity)}
                  </span>
                  <span title={RETURN_TITLE}>{fmtPct(s.gainPct)} on cost</span>
                </span>
                <span className="hs-line muted">
                  <span>
                    {fmtPln(s.proceeds)} for {fmtPln(s.cost)}
                  </span>
                  <PitTag sale={s} />
                </span>
              </button>
              {open === s.id && (
                <ul className="sale-pairs" data-testid="sale-pairs">
                  {s.pairs.map((p, i) => (
                    <li key={i} data-testid="sale-pair">
                      <span className="hs-line">
                        <span>
                          bought {p.buyDate} · {qty(p.quantity)}
                        </span>
                        <span className={signClass(p.gain)}>{fmtPln(p.gain)}</span>
                      </span>
                      <span className="hs-line muted">
                        <span>
                          {fmtPln(p.proceeds)} for {fmtPln(p.cost)}
                        </span>
                        <span>{days(p.days)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
          {d && shown.length === 0 && (
            <li className="muted">{all.length ? "No sales match the filters." : "No sales yet."}</li>
          )}
        </ul>
      ) : (
        <div className="table-wrap">
          <table className="static" data-testid="sales-table">
            <thead>
              <tr>
                <th className="left">Instrument</th>
                <th className="left">Date</th>
                <th>Quantity</th>
                <th title="Net of the fee">Proceeds</th>
                <th title="FIFO, the buys' fees included">Cost</th>
                <th title="Proceeds − cost">Gain</th>
                <th title={RETURN_TITLE}>Return</th>
                <th className="left" title="Days from the buy to the sale (per buy)">
                  Held
                </th>
              </tr>
            </thead>
            <tbody>
              {!d && data.loading && <SkeletonRows rows={6} cols={8} />}
              {shown.map((s) => {
                const isOpen = open === s.id;
                const single = s.pairs.length === 1 ? s.pairs[0]! : null;
                return (
                  <Fragment key={s.id}>
                    <tr
                      className={`clickable${isOpen ? " selected" : ""}`}
                      onClick={() => toggle(s)}
                      aria-expanded={isOpen}
                      data-testid="sale-row"
                      data-id={s.id}
                    >
                      <td className="left instrument">
                        <span className="caret" aria-hidden>
                          {isOpen ? "▾" : "▸"}
                        </span>{" "}
                        <InstrumentLabel code={s.code} name={s.name} />
                        <div className="sub muted">
                          {s.account}
                          <PitTag sale={s} />
                        </div>
                      </td>
                      <td className="left">
                        {s.date}
                        <div className="sub muted">{KIND_LABELS[s.type]}</div>
                      </td>
                      <td>{qty(s.quantity)}</td>
                      <td>{fmtPln(s.proceeds)}</td>
                      <td>{fmtPln(s.cost)}</td>
                      <td className={signClass(s.gain)} data-testid="sale-gain">
                        {fmtPln(s.gain)}
                      </td>
                      <td className={signClass(s.gain)}>{fmtPct(s.gainPct)}</td>
                      <td className="left muted">{single ? days(single.days) : `${s.pairs.length} buys`}</td>
                    </tr>
                    {isOpen &&
                      s.pairs.map((p, i) => (
                        <tr key={i} className="sale-pair" data-testid="sale-pair">
                          <td className="left">└ bought {p.buyDate}</td>
                          <td></td>
                          <td>{qty(p.quantity)}</td>
                          <td>{fmtPln(p.proceeds)}</td>
                          <td>{fmtPln(p.cost)}</td>
                          <td className={signClass(p.gain)}>{fmtPln(p.gain)}</td>
                          <td className={signClass(p.gain)}>
                            {fmtPct(p.cost ? Math.round((p.gain / p.cost) * 10000) / 100 : null)}
                          </td>
                          <td className="left">{days(p.days)}</td>
                        </tr>
                      ))}
                  </Fragment>
                );
              })}
              {d && shown.length === 0 && (
                <tr>
                  <td className="left muted" colSpan={8}>
                    {all.length ? "No sales match the filters." : "No sales yet."}
                  </td>
                </tr>
              )}
              {shown.length > 1 && (
                <tr className="total" data-testid="sales-total">
                  <td className="left" colSpan={3}>
                    Total
                  </td>
                  <td>{fmtPln(sum("proceeds"))}</td>
                  <td>{fmtPln(sum("cost"))}</td>
                  <td className={signClass(sum("gain"))}>{fmtPln(sum("gain"))}</td>
                  <td colSpan={2}></td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** Whether the sale goes into PIT-38, or why not. */
function PitTag({ sale }: { sale: Sale }) {
  if (sale.notPit === SELF_DECLARED)
    return (
      <a
        className="flag"
        href="#/tax"
        title="An account whose tax you declare yourself: the Tax page works it out (settlement day, accrued interest, redemptions in section G)"
        data-testid="sale-self"
      >
        declared yourself: see Tax
      </a>
    );
  return sale.pit ? (
    <span className="flag pit-in" title="In the PIT-38 summary" data-testid="sale-pit">
      PIT-38
    </span>
  ) : (
    <span className="flag" title="Not in the PIT-38 summary" data-testid="sale-not-pit">
      not in PIT: {sale.notPit}
    </span>
  );
}
