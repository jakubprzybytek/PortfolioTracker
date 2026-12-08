import { Fragment, type ReactNode, useState } from "react";
import { sectionGSteps, type Converted, type IncomeTax, type SaleTax, type SectionGGroup, type TaxMode, type TaxReport, type TaxYear } from "@portfolio/core";
import { countryName } from "@portfolio/core/tax/country";
import { defaultTaxMode, TAX_MODE_LABELS, TAX_MODES } from "@portfolio/core/tax/taxMode";
import { apiSend } from "./api.ts";
import { fmtMoney, fmtNum, fmtPln, signClass } from "./format.ts";
import { InstrumentLabel } from "./InstrumentLabel.tsx";
import { SkeletonRows } from "./Placeholders.tsx";
import { useApi } from "./useApi.ts";

const KIND_LABELS: Record<IncomeTax["kind"], string> = { COUPON: "coupon", INTEREST: "interest", DIVIDEND: "dividend", REDEMPTION: "redemption", DISCOUNT: "bill's discount" };
const qty = (v: number) => fmtNum(v, Number.isInteger(v) ? 0 : 2);

/** "2,032.50 USD × 3.9000 (5 Mar) = 7,926.75 zł"; PLN amounts as they are. */
function Conv({ c }: { c: Converted }) {
  if (c.currency === "PLN") return <>{fmtPln(c.pln)}</>;
  return (
    <span title={c.rateDate ? `NBP table A mid rate of ${c.rateDate}, the working day before` : "no NBP rate"}>
      {fmtMoney(c.amount, c.currency)} × {Number.isNaN(c.rate) ? "?" : fmtNum(c.rate, 4)} = {fmtPln(c.pln)}
    </span>
  );
}

/**
 * Tax (`#/tax`): per year, what to declare for the accounts whose tax you settle yourself (a foreign broker such as
 * IBKR): PIT-38 section C (sales) with PIT/ZG per country, section G (coupons, redemptions, bills' discounts, interest,
 * with foreign tax credited), and the foreign-currency result for PIT-36. On top, who settles each account's tax.
 * The rules: the Wiki's "Tax on foreign bonds" (Docs/tax-foreign-bonds.md).
 */
export function TaxView({ params, setParams }: { params: Record<string, string>; setParams: (p: Record<string, string | undefined>) => void }) {
  const data = useApi<TaxReport>("/tax");
  const d = data.data;
  const years = d?.years ?? [];
  const year = years.find((y) => String(y.year) === params["year"]) ?? years[0];
  const selfAccounts = d?.accounts.filter((a) => a.taxMode === "SELF") ?? [];

  return (
    <>
      <header className="view-header">
        <h2 className="view-title">Tax</h2>
        <span className="muted">what you declare yourself</span>
      </header>
      <p className="muted hs-intro">
        For accounts at a foreign broker (IBKR) nobody withholds Polish tax or sends a PIT-8C: you declare it. This page works it out per year from your transactions, in PLN at
        the NBP rate of the working day before each amount (a trade's day is its settlement day). How and why: <a href="#/wiki?page=foreign-bond-tax">Tax on foreign bonds</a>.
        Not tax advice: check it before you file.
      </p>
      {data.error && <p className="error">{data.error}</p>}

      <section className="panel tax-accounts" data-testid="tax-accounts">
        <h3>Who settles each account's tax</h3>
        <table className="static compact">
          <tbody>
            {!d && data.loading && <SkeletonRows rows={3} cols={2} />}
            {d?.accounts.map((a) => (
              <tr key={a.account} data-testid="tax-account" data-account={a.account}>
                <td className="left">{a.account}</td>
                <td className="left">
                  <TaxModeSelect account={a.account} value={a.taxMode} onSaved={data.reload} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted pit-note">
          <b>Polish broker</b>: it withholds the tax on coupons and redemptions and sends a PIT-8C for sales (the Sales page checks it). <b>I declare it myself</b>: worked out
          below. <b>Tax-free</b>: IKE/IKZE. Accounts with IKE or IKZE in the name are tax-free unless set otherwise; the rest are at a Polish broker.
        </p>
      </section>

      {d && selfAccounts.length === 0 && <p className="muted callout">No account is set to "I declare it myself" yet: choose it above for your foreign broker's account.</p>}
      {d && selfAccounts.length > 0 && years.length === 0 && <p className="muted callout">Nothing to declare yet in {selfAccounts.map((a) => a.account).join(", ")}.</p>}

      {d && d.problems.length > 0 && (
        <section className="panel callout tax-problems" data-testid="tax-problems">
          <h3>Check these</h3>
          <ul>
            {d.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </section>
      )}

      {years.length > 0 && year && (
        <>
          <nav className="range tax-years" aria-label="Tax year">
            {years.map((y) => (
              <button key={y.year} type="button" className={y === year ? "active" : ""} aria-pressed={y === year} onClick={() => setParams({ year: String(y.year) })} data-testid="tax-year">
                {y.year}
              </button>
            ))}
          </nav>
          <YearReport key={year.year} y={year} />
        </>
      )}
    </>
  );
}

function TaxModeSelect({ account, value, onSaved }: { account: string; value: TaxMode; onSaved: () => void }) {
  const rule = defaultTaxMode(account);
  const [pending, setPending] = useState<TaxMode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const change = async (next: TaxMode) => {
    setPending(next);
    setError(null);
    try {
      await apiSend("PUT", `/accounts/${encodeURIComponent(account)}/tax-mode`, { taxMode: next === rule ? null : next });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(null);
    }
  };
  return (
    <>
      <select value={pending ?? value} disabled={pending !== null} onChange={(e) => void change(e.target.value as TaxMode)} data-testid="tax-mode-select">
        {TAX_MODES.map((m) => (
          <option key={m} value={m}>
            {TAX_MODE_LABELS[m]}
            {m === rule ? " (rule)" : ""}
          </option>
        ))}
      </select>
      {pending !== null && <span className="spinner" aria-hidden />}
      {error && (
        <span className="error" role="alert">
          {error}
        </span>
      )}
    </>
  );
}

function Field({ no, label, value, cls = "" }: { no: string; label: string; value: string; cls?: string }) {
  return (
    <>
      <dt>
        <span className="faint">{no}</span> {label}
      </dt>
      <dd className={cls}>{value}</dd>
    </>
  );
}

function YearReport({ y }: { y: TaxYear }) {
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (id: string) => setOpen(open === id ? null : id);
  const c = y.sectionC;
  const g = y.sectionG;
  const zg = y.countries.filter((x) => x.country !== "PL");
  return (
    <>
      <section className="panel tax-section" data-testid="tax-section-c">
        <h3>PIT-38 section C: sales ({y.sales.length})</h3>
        {y.sales.length === 0 ? (
          <p className="muted">No sales in {y.year}.</p>
        ) : (
          <>
            <dl className="facts tax-fields">
              <Field no="poz. 22" label="Przychód (proceeds)" value={fmtPln(c.proceeds)} />
              <Field no="poz. 23" label="Koszty (costs)" value={fmtPln(c.costs)} />
              {c.loss > 0 ? <Field no="poz. 29" label="Strata (loss)" value={fmtPln(c.loss)} cls="neg" /> : <Field no="poz. 28" label="Dochód (income)" value={fmtPln(c.income)} cls="pos" />}
              <Field no="poz. 31" label="Podstawa (base, to the złoty)" value={fmtPln(c.base)} />
              <Field no="poz. 33" label="Podatek 19% (tax)" value={fmtPln(c.tax)} />
            </dl>
            <p className="muted pit-note">
              Add these to your other sales of the year (poz. 22–23 also take other income without a PIT-8C); a loss from the past five years can still lower the base (poz. 30),
              which isn't counted here. Gains and losses of all countries are added together.
            </p>
            {zg.length > 0 && (
              <div className="table-wrap">
              <table className="static compact tax-zg" data-testid="tax-zg">
                <thead>
                  <tr>
                    <th className="left">PIT/ZG: country</th>
                    <th>Proceeds</th>
                    <th>Costs</th>
                    <th title="Dochód: one PIT/ZG for each country with income (a country with a loss needs none)">Income</th>
                  </tr>
                </thead>
                <tbody>
                  {zg.map((x) => (
                    <tr key={x.country ?? "none"}>
                      <td className="left">
                        {x.country ? `${countryName(x.country)} (${x.country})` : <span className="neg">country not set: choose it on the instrument's page</span>}
                        {x.income <= 0 && <span className="flag">no PIT/ZG needed</span>}
                      </td>
                      <td>{fmtPln(x.proceeds)}</td>
                      <td>{fmtPln(x.costs)}</td>
                      <td className={signClass(x.income)}>{fmtPln(x.income)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
            <div className="table-wrap">
              <table className="static" data-testid="tax-sales">
                <thead>
                  <tr>
                    <th className="left">Instrument</th>
                    <th className="left" title="Trade date → settlement day (the day it counts from)">Settled</th>
                    <th>Quantity</th>
                    <th className="left" title="What the buyer paid, accrued interest included, before the commission">Proceeds</th>
                    <th title="The purchases (FIFO) and the sale's commission">Costs</th>
                    <th>Income</th>
                  </tr>
                </thead>
                <tbody>
                  {y.sales.map((s) => (
                    <SaleRows key={s.id} s={s} open={open === s.id} toggle={() => toggle(s.id)} />
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section className="panel tax-section" data-testid="tax-section-g">
        <h3>PIT-38 section G: coupons, redemptions, interest ({y.income.length})</h3>
        {y.income.length === 0 ? (
          <p className="muted">No coupons, redemptions or interest in {y.year}.</p>
        ) : (
          <>
            <dl className="facts tax-fields">
              <Field no="poz. 47" label="Podatek 19% od dochodów za granicą (tax on income abroad)" value={fmtPln(g.abroad.tax)} />
              <Field no="poz. 48" label="Podatek zapłacony za granicą (foreign tax credited)" value={fmtPln(g.abroad.credit)} />
              <Field no="poz. 49" label="Różnica (to pay)" value={fmtPln(g.abroad.due)} />
              {g.poland.income > 0 && <Field no="poz. 46" label="Podatek od dochodów w Polsce bez płatnika (Polish income, no payer)" value={fmtPln(g.poland.tax)} />}
            </dl>
            <SectionGWorkings y={y} />
            <p className="muted pit-note">
              Foreign tax is credited up to 19% of each income, and only where it was withheld in line with the treaty. A year with this income but no sales goes on PIT-36
              instead (the same amounts).
            </p>
            <div className="table-wrap">
              <table className="static" data-testid="tax-income">
                <thead>
                  <tr>
                    <th className="left">Instrument</th>
                    <th className="left">Date</th>
                    <th className="left">What came in</th>
                    <th>Income</th>
                    <th>Tax 19%</th>
                    <th title="Withheld abroad (PLN) → credited">Foreign tax</th>
                  </tr>
                </thead>
                <tbody>
                  {y.income.map((i) => (
                    <IncomeRows key={i.id} i={i} open={open === i.id} toggle={() => toggle(i.id)} />
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section className="panel tax-section" data-testid="tax-currency">
        <h3>PIT-36: foreign currency ({y.currency.length})</h3>
        {y.currency.length === 0 ? (
          <p className="muted">No foreign cash left your accounts in {y.year}.</p>
        ) : (
          <>
            <dl className="facts tax-fields">
              <Field no="" label="Przychód (proceeds)" value={fmtPln(y.currencyTotals.proceeds)} />
              <Field no="" label="Koszty (costs)" value={fmtPln(y.currencyTotals.costs)} />
              <Field no="" label={y.currencyTotals.income < 0 ? "Strata (loss)" : "Dochód (income)"} value={fmtPln(y.currencyTotals.income)} cls={signClass(y.currencyTotals.income)} />
            </dl>
            <p className="muted pit-note">
              Income from "other sources" (inne źródła) on PIT-36, at your scale rate, not PIT-38. Foreign cash is a pool per currency with a PLN cost (FIFO): money coming in
              (deposits, sales, coupons) counts at its NBP value; paying for a bond, a fee or tax with it, or converting it, realises its value then minus its cost. Moving it to
              your own account elsewhere doesn't. A deposit counts at the NBP rate: if you bought the currency in a bank, its real cost is what you paid.
            </p>
            <div className="table-wrap">
              <table className="static compact" data-testid="tax-currency-table">
                <thead>
                  <tr>
                    <th className="left">Date</th>
                    <th className="left">What</th>
                    <th>Amount</th>
                    <th>Value</th>
                    <th>Cost</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {y.currency.map((x) => (
                    <tr key={`${x.id}|${x.currency}`}>
                      <td className="left">{x.date}</td>
                      <td className="left">
                        {x.what}
                        <div className="sub muted">{x.account}</div>
                      </td>
                      <td>{fmtMoney(x.amount, x.currency)}</td>
                      <td>{fmtPln(x.proceeds)}</td>
                      <td>{fmtPln(x.cost)}</td>
                      <td className={signClass(x.result)}>{fmtPln(x.result)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </>
  );
}

const plus = (vs: number[]) => (vs.length ? vs.map((v) => fmtPln(v)).join(" + ") : fmtPln(0));

/** "DE Govt 0.5 Feb15'25", or the code when there's no name. */
const ItemName = ({ i }: { i: IncomeTax }) => <b title={i.isin ?? undefined}>{i.name && i.name !== i.isin ? i.name : i.code}</b>;

/** One income's arithmetic on one line: what it adds to section G. */
function ItemCalc({ i }: { i: IncomeTax }) {
  const result = i.loss ?? i.income;
  const floored = i.loss !== undefined && <span className="neg"> → a loss counts as 0</span>;
  let calc: ReactNode;
  if (i.kind === "DISCOUNT" && i.discount) {
    const repaid = i.parts[0]?.value.amount ?? 0;
    const fees = (i.lots ?? []).reduce((s, l) => s + l.fee, 0);
    calc = (
      <>
        {fmtMoney(repaid, i.discount.currency)} redeemed − {fmtMoney(repaid - i.discount.amount, i.discount.currency)} paid = <Conv c={i.discount} />
        {floored}
        {fees > 0 && <span className="muted"> · the {fmtMoney(fees, i.discount.currency)} commission isn't deducted</span>}
      </>
    );
  } else if (i.kind === "REDEMPTION") {
    const parts = i.parts.reduce((s, p) => s + p.value.pln, 0);
    const lots = (i.lots ?? []).reduce((s, l) => s + l.cost.pln, 0);
    const fee = Math.round((parts - lots - result) * 100) / 100;
    calc = (
      <>
        {i.parts.map((p, k) => (
          <Fragment key={p.label}>
            {k > 0 && " + "}
            <span className="muted">{p.label.toLowerCase()}</span> <Conv c={p.value} />
          </Fragment>
        ))}{" "}
        − <span className="muted">purchases</span> {fmtPln(lots)}
        {fee > 0.005 && (
          <>
            {" "}
            − <span className="muted">commission</span> {fmtPln(fee)}
          </>
        )}{" "}
        = <span className={signClass(result)}>{fmtPln(result)}</span>
        {floored}
      </>
    );
  } else {
    calc = (
      <>
        <span className="muted">{i.foreignTax ? "gross" : "received"}</span> {i.parts[0] ? <Conv c={i.parts[0].value} /> : fmtPln(i.income)}
      </>
    );
  }
  return (
    <li>
      <ItemName i={i} />{" "}
      <span className="muted">
        ({KIND_LABELS[i.kind]}, {i.date})
      </span>
      : {calc}
    </li>
  );
}

function GroupSteps({ s, fields }: { s: SectionGGroup; fields: { tax: string; credit?: string; due?: string } }) {
  return (
    <>
      <li>
        Each income in złoty, at the NBP rate of the working day before it:
        <ul className="tax-detail">
          {s.items.map((i) => (
            <ItemCalc key={i.id} i={i} />
          ))}
        </ul>
      </li>
      <li>
        Income: {plus(s.items.map((i) => i.income))} = <b>{fmtPln(s.income)}</b>
      </li>
      <li>
        <span className="faint">{fields.tax}</span> Tax: {fmtPln(s.income)} × 19% = {fmtNum(s.exactTax, 4)} zł, rounded up to the grosz: <b>{fmtPln(s.tax)}</b>
      </li>
      {fields.credit && (
        <li>
          <span className="faint">{fields.credit}</span> Foreign tax credited:{" "}
          {s.credits.length === 0 ? (
            <>
              none withheld: <b>{fmtPln(0)}</b>
            </>
          ) : (
            <>
              <ul className="tax-detail">
                {s.credits.map((c) => (
                  <li key={c.item.id}>
                    <ItemName i={c.item} /> <span className="muted">({c.item.date})</span>: withheld {fmtPln(c.withheld)}, at most 19% × {fmtPln(c.item.income)} = {fmtPln(c.cap)} →
                    credited {fmtPln(c.credited)}
                    {c.none && <span className="muted"> ({c.none})</span>}
                  </li>
                ))}
              </ul>
              {s.credits.length > 1 || s.credits[0]!.credited > s.tax + 0.005 ? (
                <>
                  {plus(s.credits.map((c) => c.credited))}
                  {s.credits.reduce((a, c) => a + c.credited, 0) > s.tax + 0.005 ? `, at most the tax ${fmtPln(s.tax)}` : ""} = <b>{fmtPln(s.credit)}</b>
                </>
              ) : (
                <>
                  Credited: <b>{fmtPln(s.credit)}</b>
                </>
              )}
            </>
          )}
        </li>
      )}
      {fields.due && (
        <li>
          <span className="faint">{fields.due}</span> Difference: {fmtPln(s.tax)} − {fmtPln(s.credit)} = <b>{fmtPln(s.due)}</b>
        </li>
      )}
    </>
  );
}

/** Section G worked out step by step: each income, the sum, 19 %, the credit, the difference, the year's tax to pay. */
function SectionGWorkings({ y }: { y: TaxYear }) {
  const s = sectionGSteps(y);
  return (
    <details className="tax-steps" open data-testid="tax-g-steps">
      <summary>How it's calculated, step by step</summary>
      {s.abroad.items.length > 0 && (
        <>
          <h4>Income abroad (poz. 47–49)</h4>
          <ol>
            <GroupSteps s={s.abroad} fields={{ tax: "poz. 47", credit: "poz. 48", due: "poz. 49" }} />
          </ol>
        </>
      )}
      {s.poland.items.length > 0 && (
        <>
          <h4>Polish income with no payer (poz. 46)</h4>
          <ol>
            <GroupSteps s={s.poland} fields={{ tax: "poz. 46" }} />
          </ol>
        </>
      )}
      <h4>To pay</h4>
      <p>
        Section C {fmtPln(s.toPay.sectionC)} + section G {fmtPln(s.toPay.sectionG)} = {fmtPln(s.toPay.sectionC + s.toPay.sectionG)}, to the full złoty: <b>{fmtPln(s.toPay.total)}</b>
        <span className="muted"> (losses of past years, which lower section C, aren't counted here)</span>
      </p>
    </details>
  );
}

function Problems({ list }: { list: string[] }) {
  return list.length ? (
    <ul className="tax-item-problems">
      {list.map((p) => (
        <li key={p} className="neg">
          {p}
        </li>
      ))}
    </ul>
  ) : null;
}

function SaleRows({ s, open, toggle }: { s: SaleTax; open: boolean; toggle: () => void }) {
  return (
    <>
      <tr className={`clickable${open ? " selected" : ""}`} onClick={toggle} aria-expanded={open} data-testid="tax-sale">
        <td className="left instrument">
          <span className="caret" aria-hidden>
            {open ? "▾" : "▸"}
          </span>{" "}
          <InstrumentLabel code={s.code} name={s.name} />
          <div className="sub muted">
            {s.account} · {s.country ?? "country not set"}
            {s.problems.length > 0 && <span className="flag">check</span>}
          </div>
        </td>
        <td className="left">
          {s.settleDate}
          {s.tradeDate !== s.settleDate && <div className="sub muted">traded {s.tradeDate}</div>}
        </td>
        <td>{qty(s.quantity)}</td>
        <td className="left wrap">
          <Conv c={s.proceeds} />
          {s.accruedInterest !== 0 && <div className="sub muted">incl. {fmtMoney(s.accruedInterest, s.proceeds.currency)} accrued interest</div>}
        </td>
        <td>{fmtPln(s.cost)}</td>
        <td className={signClass(s.income)}>{fmtPln(s.income)}</td>
      </tr>
      {open && (
        <tr className="sale-pair">
          <td className="left" colSpan={6}>
            <ul className="tax-detail">
              {s.lots.map((l, i) => (
                <li key={i}>
                  bought {l.buyDate} (settled {l.settleDate}), {qty(l.quantity)}: <Conv c={l.cost} />
                  {l.fee ? <span className="muted"> · incl. {fmtMoney(l.fee, l.cost.currency)} commission</span> : null}
                </li>
              ))}
              {s.fee.amount !== 0 && (
                <li>
                  the sale's commission: <Conv c={s.fee} />
                </li>
              )}
            </ul>
            <Problems list={s.problems} />
          </td>
        </tr>
      )}
    </>
  );
}

function IncomeRows({ i, open, toggle }: { i: IncomeTax; open: boolean; toggle: () => void }) {
  const lotsCost = (i.lots ?? []).reduce((s, l) => s + l.cost.pln, 0);
  return (
    <>
      <tr className={`clickable${open ? " selected" : ""}`} onClick={toggle} aria-expanded={open} data-testid="tax-income-row" data-kind={i.kind}>
        <td className="left instrument">
          <span className="caret" aria-hidden>
            {open ? "▾" : "▸"}
          </span>{" "}
          <InstrumentLabel code={i.code} name={i.name} />
          <div className="sub muted">
            {i.account} · {KIND_LABELS[i.kind]}
            {i.country ? ` · ${i.country}` : ""}
            {i.problems.length > 0 && <span className="flag">check</span>}
          </div>
        </td>
        <td className="left">{i.date}</td>
        <td className="left wrap">
          {i.discount ? (
            <>
              discount <Conv c={i.discount} />
            </>
          ) : (
            i.parts.map((p) => (
              <div key={p.label}>
                <span className="muted">{p.label}:</span> <Conv c={p.value} />
              </div>
            ))
          )}
          {i.kind === "REDEMPTION" && <div className="sub muted">− purchases {fmtPln(lotsCost)}</div>}
        </td>
        <td className={signClass(i.income)}>
          {fmtPln(i.income)}
          {i.loss !== undefined && <div className="sub muted">loss {fmtPln(i.loss)} counts as 0</div>}
        </td>
        <td>{fmtPln(i.tax)}</td>
        <td>
          {i.foreignTax ? (
            <>
              {fmtPln(i.foreignTax)}
              <div className="sub muted">credited {fmtPln(i.credit)}</div>
            </>
          ) : (
            "–"
          )}
        </td>
      </tr>
      {open && (
        <tr className="sale-pair">
          <td className="left" colSpan={6}>
            {i.lots && i.lots.length > 0 && (
              <ul className="tax-detail">
                {i.lots.map((l, k) => (
                  <Fragment key={k}>
                    <li>
                      bought {l.buyDate} (settled {l.settleDate}), {qty(l.quantity)}: <Conv c={l.cost} />
                      {i.kind === "DISCOUNT" && <span className="muted"> · for the discount only the price counts, in {l.cost.currency}, without the commission</span>}
                    </li>
                  </Fragment>
                ))}
              </ul>
            )}
            {i.kind === "REDEMPTION" && <p className="muted">Income = what was repaid and the last coupon, each at its own day's rate, minus what the bonds cost (price, accrued interest paid, commissions). A loss counts as zero.</p>}
            {i.kind === "DISCOUNT" && <p className="muted">A bill's income is its discount, worked out in its currency and converted once, at the rate of the day before redemption; nothing else is deducted.</p>}
            {(i.kind === "COUPON" || i.kind === "INTEREST" || i.kind === "DIVIDEND") && <p className="muted">Taxed in full (gross, before tax withheld); no costs are deducted.</p>}
            <Problems list={i.problems} />
          </td>
        </tr>
      )}
    </>
  );
}
