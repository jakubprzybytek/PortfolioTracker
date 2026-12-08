import { type ReactNode, useState } from "react";
import type { Converted, IncomeTax, SaleTax, TaxLot, TaxMode, TaxReport, TaxYear } from "@portfolio/core";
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
              <Field no="" label="Dochód za granicą (income abroad)" value={fmtPln(g.abroad.income)} />
              <Field no="poz. 47" label="Podatek 19% od dochodów za granicą (tax on income abroad, up to the grosz)" value={fmtPln(g.abroad.tax)} />
              <Field no="poz. 48" label="Podatek zapłacony za granicą (foreign tax credited)" value={fmtPln(g.abroad.credit)} />
              <Field no="poz. 49" label="Różnica (to pay)" value={fmtPln(g.abroad.due)} />
              {g.poland.income > 0 && <Field no="poz. 46" label="Podatek od dochodów w Polsce bez płatnika (Polish income, no payer)" value={fmtPln(g.poland.tax)} />}
            </dl>
            <p className="muted pit-note">
              Each income below in its own currency; the NBP rate (of the working day before) and złoty only where the amount is converted. Foreign tax is credited up to 19% of
              each income, and only where it was withheld in line with the treaty. A year with this income but no sales goes on PIT-36 instead (the same amounts).
            </p>
            {y.income.map((i) => (
              <IncomeBreakdown key={i.id} i={i} />
            ))}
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

/** "97.823%", "1 000,00 USD": a purchase's clean price. */
const priceOf = (l: TaxLot) => (l.price === undefined ? "" : ` at ${fmtNum(l.price, l.price % 1 === 0 ? 0 : Math.min(4, String(l.price).split(".")[1]?.length ?? 0))}%`);

/** One row of a breakdown: what it is, the amount in its currency, and the NBP rate and złoty only where it is converted. */
function BRow({ label, amount, c, pln, cls = "", strong = false, indent = false, note }: { label: ReactNode; amount?: number | null; c?: Converted; pln?: number | null; cls?: string; strong?: boolean; indent?: boolean; note?: ReactNode }) {
  const value = pln ?? c?.pln;
  return (
    <tr className={`${strong ? "total" : ""}${indent ? " sub-row" : ""}`}>
      <td className="left wrap">
        {label}
        {note && <div className="sub muted">{note}</div>}
      </td>
      <td>{amount === undefined || amount === null ? "" : fmtNum(amount, 2)}</td>
      <td>
        {c && c.currency !== "PLN" ? (
          <span title={`NBP table A mid rate of ${c.rateDate ?? "?"}, the working day before`}>
            {Number.isNaN(c.rate) ? "?" : fmtNum(c.rate, 4)}
            <div className="sub muted">{c.rateDate}</div>
          </span>
        ) : (
          ""
        )}
      </td>
      <td className={cls}>{value === undefined || value === null ? "" : fmtPln(value)}</td>
    </tr>
  );
}

/** A purchase as the cost of a redemption: clean price, accrued interest paid, commission, and their total at the purchase's rate. */
function LotCost({ l, withFee, only }: { l: TaxLot; withFee: boolean; only: boolean }) {
  const clean = l.cost.amount - l.fee - l.accrued;
  return (
    <>
      <BRow label={`${only ? "Cost: bought" : "Bought"} ${l.buyDate}${l.settleDate !== l.buyDate ? ` (settled ${l.settleDate})` : ""}, ${qty(l.quantity)}${priceOf(l)}`} />
      <BRow indent label="price" amount={clean} />
      {l.accrued !== 0 && <BRow indent label="accrued interest paid" amount={l.accrued} />}
      {withFee && l.fee !== 0 && <BRow indent label="commission" amount={l.fee} />}
      <BRow indent={!only} strong={only} label={only ? "Cost" : "cost"} amount={withFee ? l.cost.amount : clean + l.accrued} c={withFee ? l.cost : undefined} />
    </>
  );
}

/** One income of section G, broken down: what came in, what it cost, the result and its tax. */
function IncomeBreakdown({ i }: { i: IncomeTax }) {
  const cur = i.discount?.currency ?? i.parts[0]?.value.currency ?? "PLN";
  const lots = i.lots ?? [];
  const result = i.loss ?? i.income;
  const floored = i.loss !== undefined ? "a loss counts as 0" : undefined;
  let body: ReactNode;
  if (i.kind === "DISCOUNT" && i.discount) {
    const repaid = i.parts[0]?.value.amount ?? 0;
    const fees = lots.reduce((s, l) => s + l.fee, 0);
    body = (
      <>
        <BRow label={`Redeemed, ${qty(i.quantity ?? 0)} × ${fmtNum(repaid / (i.quantity || 1), 2)}`} amount={repaid} />
        {lots.map((l, k) => (
          <BRow key={k} indent label={`Bought ${l.buyDate}, ${qty(l.quantity)}${priceOf(l)}`} amount={l.cost.amount - l.fee} />
        ))}
        <BRow strong label="Cost: the price paid" amount={repaid - i.discount.amount} note={fees ? `the commissions (${fmtMoney(fees, cur)}) don't count for a discount` : undefined} />
        <BRow strong label="Discount, converted once" amount={i.discount.amount} c={i.discount} cls={signClass(result)} note={floored} />
      </>
    );
  } else if (i.kind === "REDEMPTION") {
    const received = i.parts.reduce((s, p) => s + p.value.amount, 0);
    const receivedPln = i.parts.reduce((s, p) => s + p.value.pln, 0);
    const costs = lots.reduce((s, l) => s + l.cost.amount, 0) + (i.fee?.amount ?? 0);
    const costsPln = lots.reduce((s, l) => s + l.cost.pln, 0) + (i.fee?.pln ?? 0);
    const sameCurrency = lots.every((l) => l.cost.currency === cur);
    body = (
      <>
        {i.parts.map((p) => (
          <BRow key={p.label} label={p.label === "Repaid" ? `Repaid, ${qty(i.quantity ?? 0)} × ${fmtNum(p.value.amount / (i.quantity || 1), 2)}` : p.label} amount={p.value.amount} c={p.value} />
        ))}
        <BRow strong label="Received" amount={received} pln={receivedPln} />
        {lots.map((l, k) => (
          <LotCost key={k} l={l} withFee only={lots.length === 1 && !i.fee} />
        ))}
        {i.fee && <BRow label="Redemption's commission" amount={i.fee.amount} c={i.fee} />}
        {(lots.length > 1 || i.fee) && <BRow strong label="Cost" amount={sameCurrency ? costs : null} pln={costsPln} />}
        <BRow
          strong
          label="Result"
          amount={sameCurrency ? received - costs : null}
          pln={result}
          cls={signClass(result)}
          note={[sameCurrency ? `in ${cur} for comparison; the złoty result takes each amount at its own day's rate` : "", floored].filter(Boolean).join(" · ") || undefined}
        />
      </>
    );
  } else {
    const what = i.kind === "COUPON" ? "Coupon" : i.kind === "DIVIDEND" ? "Dividend" : "Interest";
    body = i.parts[0] && <BRow strong label={`${what}${i.withheld?.length ? " (gross, before tax withheld)" : ""}`} amount={i.parts[0].value.amount} c={i.parts[0].value} />;
  }
  return (
    <div className="tax-item" data-testid="tax-income-row" data-kind={i.kind}>
      <h4>
        <InstrumentLabel code={i.code} name={i.name} />{" "}
        <span className="muted">
          · {KIND_LABELS[i.kind]} · {i.date}
          {i.country ? ` · ${i.country}` : ""} · {i.account}
        </span>
        {i.problems.length > 0 && <span className="flag">check</span>}
      </h4>
      <div className="table-wrap">
        <table className="static compact tax-breakdown">
          <thead>
            <tr>
              <th className="left" />
              <th>{cur}</th>
              <th>NBP rate</th>
              <th>PLN</th>
            </tr>
          </thead>
          <tbody>
            {body}
            <BRow strong label="Income" pln={i.income} cls={signClass(i.income)} />
            <BRow label="Tax 19%" pln={i.tax} />
            {(i.withheld ?? []).map((w, k) => (
              <BRow key={k} label="Tax withheld abroad" amount={w.amount} c={w} />
            ))}
            {i.foreignTax > 0 && <BRow label="Credited (up to 19% of the income)" pln={i.credit} />}
          </tbody>
        </table>
      </div>
      <Problems list={i.problems} />
    </div>
  );
}
