import type {
  Converted,
  CurrencyDisposal,
  IncomeTax,
  SaleTax,
  TaxLot,
  TaxMode,
  TaxReport,
  TaxYear,
} from "@portfolio/core";
import { countryName } from "@portfolio/core/tax/country";
import { defaultTaxMode, TAX_MODE_LABELS, TAX_MODES } from "@portfolio/core/tax/taxMode";
import { Fragment, type ReactNode, useState } from "react";
import { apiSend } from "../app/api.ts";
import { useApi } from "../app/useApi.ts";
import { fmtMoney, fmtNum, fmtPln, signClass } from "../ui/format.ts";
import { InstrumentLabel } from "../ui/InstrumentLabel.tsx";
import { SkeletonRows } from "../ui/Placeholders.tsx";

const KIND_LABELS: Record<IncomeTax["kind"], string> = {
  COUPON: "coupon",
  INTEREST: "interest",
  DIVIDEND: "dividend",
  REDEMPTION: "redemption",
  DISCOUNT: "bill's discount",
};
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
 * The rules: the Wiki's "Tax on foreign bonds" (docs/tax-foreign-bonds.md).
 */
export function TaxView({
  params,
  setParams,
}: {
  params: Record<string, string>;
  setParams: (p: Record<string, string | undefined>) => void;
}) {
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
        For accounts at a foreign broker (IBKR) nobody withholds Polish tax or sends a PIT-8C: you declare it. This page
        works it out per year from your transactions, in PLN at the NBP rate of the working day before each amount (a
        trade's day is its settlement day). How and why: <a href="#/wiki?page=foreign-bond-tax">Tax on foreign bonds</a>
        . Not tax advice: check it before you file.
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
          <b>Polish broker</b>: it withholds the tax on coupons and redemptions and sends a PIT-8C for sales (the Sales
          page checks it). <b>I declare it myself</b>: worked out below. <b>Tax-free</b>: IKE/IKZE. Accounts with IKE or
          IKZE in the name are tax-free unless set otherwise; the rest are at a Polish broker.
        </p>
      </section>

      {d && selfAccounts.length === 0 && (
        <p className="muted callout">
          No account is set to "I declare it myself" yet: choose it above for your foreign broker's account.
        </p>
      )}
      {d && selfAccounts.length > 0 && years.length === 0 && (
        <p className="muted callout">Nothing to declare yet in {selfAccounts.map((a) => a.account).join(", ")}.</p>
      )}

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
              <button
                key={y.year}
                type="button"
                className={y === year ? "active" : ""}
                aria-pressed={y === year}
                onClick={() => setParams({ year: String(y.year) })}
                data-testid="tax-year"
              >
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
      await apiSend("PUT", `/accounts/${encodeURIComponent(account)}/tax-mode`, {
        taxMode: next === rule ? null : next,
      });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(null);
    }
  };
  return (
    <>
      <select
        value={pending ?? value}
        disabled={pending !== null}
        onChange={(e) => void change(e.target.value as TaxMode)}
        data-testid="tax-mode-select"
      >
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
              {c.loss > 0 ? (
                <Field no="poz. 29" label="Strata (loss)" value={fmtPln(c.loss)} cls="neg" />
              ) : (
                <Field no="poz. 28" label="Dochód (income)" value={fmtPln(c.income)} cls="pos" />
              )}
              <Field no="poz. 31" label="Podstawa (base, to the złoty)" value={fmtPln(c.base)} />
              <Field no="poz. 33" label="Podatek 19% (tax)" value={fmtPln(c.tax)} />
            </dl>
            <p className="muted pit-note">
              Add these to your other sales of the year (poz. 22–23 also take other income without a PIT-8C); a loss
              from the past five years can still lower the base (poz. 30), which isn't counted here. Gains and losses of
              all countries are added together.
            </p>
            {zg.length > 0 && (
              <div className="table-wrap">
                <table className="static compact tax-zg" data-testid="tax-zg">
                  <thead>
                    <tr>
                      <th className="left">PIT/ZG: country</th>
                      <th>Proceeds</th>
                      <th>Costs</th>
                      <th title="Dochód: one PIT/ZG for each country with income (a country with a loss needs none)">
                        Income
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {zg.map((x) => (
                      <tr key={x.country ?? "none"}>
                        <td className="left">
                          {x.country ? (
                            `${countryName(x.country)} (${x.country})`
                          ) : (
                            <span className="neg">country not set: choose it on the instrument's page</span>
                          )}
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
                    <th className="left" title="Trade date → settlement day (the day it counts from)">
                      Settled
                    </th>
                    <th>Quantity</th>
                    <th className="left" title="What the buyer paid, accrued interest included, before the commission">
                      Proceeds
                    </th>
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
              <Field
                no="poz. 47"
                label="Podatek 19% od dochodów za granicą (tax on income abroad, up to the grosz)"
                value={fmtPln(g.abroad.tax)}
              />
              <Field
                no="poz. 48"
                label="Podatek zapłacony za granicą (foreign tax credited)"
                value={fmtPln(g.abroad.credit)}
              />
              <Field no="poz. 49" label="Różnica (to pay)" value={fmtPln(g.abroad.due)} />
              {g.poland.income > 0 && (
                <Field
                  no="poz. 46"
                  label="Podatek od dochodów w Polsce bez płatnika (Polish income, no payer)"
                  value={fmtPln(g.poland.tax)}
                />
              )}
            </dl>
            <p className="muted pit-note">
              All in złoty, each amount at the NBP rate of the working day before it; a bill's discount is converted
              once, at the rate before its redemption. Click a row for its amounts in their own currency. Foreign tax is
              credited up to 19% of each income, and only where it was withheld in line with the treaty. A year with
              this income but no sales goes on PIT-36 instead (the same amounts).
            </p>
            <IncomeTable y={y} open={open} toggle={toggle} />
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
              <Field
                no=""
                label={y.currencyTotals.income < 0 ? "Strata (loss)" : "Dochód (income)"}
                value={fmtPln(y.currencyTotals.income)}
                cls={signClass(y.currencyTotals.income)}
              />
            </dl>
            <p className="muted pit-note">
              Income from "other sources" (inne źródła) on PIT-36, at your scale rate, not PIT-38. Foreign cash is a
              pool per currency with a PLN cost (FIFO): money coming in (deposits, sales, coupons) counts at its NBP
              value; paying for a bond, a fee or tax with it, or converting it, realises its value then minus its cost.
              Moving it to your own account elsewhere doesn't. A deposit counts at the NBP rate: if you bought the
              currency in a bank, its real cost is what you paid.
            </p>
            <div className="table-wrap">
              <table className="static compact tax-cur" data-testid="tax-currency-table">
                <thead>
                  <tr>
                    <th className="left md-hide">Date</th>
                    <th className="left">What</th>
                    <th>Amount</th>
                    <th className="ph-hide">Value</th>
                    <th className="ph-hide">Cost</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {y.currency.map((x) => (
                    <CurrencyRows
                      key={`${x.id}|${x.currency}`}
                      x={x}
                      open={open === `cur|${x.id}|${x.currency}`}
                      toggle={() => toggle(`cur|${x.id}|${x.currency}`)}
                    />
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
      <tr
        className={`clickable${open ? " selected" : ""}`}
        onClick={toggle}
        aria-expanded={open}
        data-testid="tax-sale"
      >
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
          {s.accruedInterest !== 0 && (
            <div className="sub muted">incl. {fmtMoney(s.accruedInterest, s.proceeds.currency)} accrued interest</div>
          )}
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

/** " at 97.823%": a purchase's clean price, % of nominal. */
const priceOf = (l: TaxLot) =>
  l.price === undefined
    ? ""
    : ` at ${fmtNum(l.price, l.price % 1 === 0 ? 0 : Math.min(4, String(l.price).split(".")[1]?.length ?? 0))}%`;
const sum = (vs: number[]) => Math.round(vs.reduce((a, b) => a + b, 0) * 100) / 100;

/**
 * One row of a breakdown: what it is, the amount in its currency, and the rate and złoty only where it is converted.
 * The rate's note: the NBP table's day, or "paid" for what was actually paid.
 */
function BRow({
  label,
  amount,
  rate,
  rateNote,
  pln,
  cls = "",
  head = false,
  sep = false,
  indent = false,
  note,
}: {
  label: ReactNode;
  amount?: number | null;
  rate?: number | null;
  rateNote?: string | null;
  pln?: number | null;
  cls?: string;
  /** A block's heading, carrying its total: bold, its items indented under it. */
  head?: boolean;
  /** The result, under a double line. */
  sep?: boolean;
  indent?: boolean;
  note?: ReactNode;
}) {
  return (
    <tr className={[head ? "head" : "", sep ? "result" : "", indent ? "sub-row" : ""].filter(Boolean).join(" ")}>
      <td className="left wrap">
        {label}
        {note && <div className="sub muted">{note}</div>}
      </td>
      <td>
        {amount === undefined || amount === null ? "" : fmtNum(amount, 2)}
        {rate !== undefined && rate !== null && (
          <div className="sub muted ph-only rate-under">
            × {Number.isNaN(rate) ? "?" : fmtNum(rate, 4)}
            {rateNote && <div>{rateNote}</div>}
          </div>
        )}
      </td>
      <td className="ph-hide">
        {rate === undefined || rate === null ? (
          ""
        ) : (
          <span
            title={
              rateNote && rateNote !== "paid"
                ? `NBP table A mid rate of ${rateNote}, the working day before`
                : "what was actually paid per unit"
            }
          >
            {Number.isNaN(rate) ? "?" : fmtNum(rate, 4)}
            {rateNote && <div className="sub muted">{rateNote}</div>}
          </span>
        )}
      </td>
      <td className={cls}>{pln === undefined || pln === null ? "" : fmtPln(pln)}</td>
    </tr>
  );
}
/** A converted amount's columns. */
const conv = (c: Converted) =>
  c.currency === "PLN"
    ? { amount: c.amount, pln: c.pln }
    : { amount: c.amount, rate: c.rate, rateNote: c.rateDate, pln: c.pln };

/** The breakdown table: a label column, the currency's, the rate's and złoty's. */
function Breakdown({ currency, children }: { currency: string; children: ReactNode }) {
  return (
    <div className="table-wrap">
      <table className="static compact tax-breakdown">
        <thead>
          <tr>
            <th className="left" />
            <th>{currency}</th>
            <th className="ph-hide">{currency === "PLN" ? "" : "Rate"}</th>
            <th>PLN</th>
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/**
 * A purchase as one row of a redemption's cost: its total in the amount column, what it is made of (price, accrued
 * interest, commission: only the parts it has) under the label; converted at its own rate for a coupon bond (with
 * the settlement day the rate comes from), not at all for a bill.
 */
function LotCost({ l, converted }: { l: TaxLot; converted: boolean }) {
  const clean = l.cost.amount - l.fee - l.accrued;
  const parts = [
    l.accrued !== 0 || l.fee !== 0 ? `price ${fmtNum(clean, 2)}` : "",
    l.accrued !== 0 ? `+ accrued interest ${fmtNum(l.accrued, 2)}` : "",
    l.fee !== 0 ? `+ commission ${fmtNum(l.fee, 2)}` : "",
  ].filter(Boolean);
  const note = [converted && l.settleDate !== l.buyDate ? `settled ${l.settleDate}` : "", parts.join(" ")]
    .filter(Boolean)
    .join(" · ");
  return (
    <BRow
      indent
      label={`Bought ${l.buyDate}, ${qty(l.quantity)}${priceOf(l)}`}
      note={note || undefined}
      amount={l.cost.amount}
      {...(converted ? { rate: l.cost.rate, rateNote: l.cost.rateDate, pln: l.cost.pln } : {})}
    />
  );
}

/** What a section G row is made of, in its own currency: what came in, what it cost, the tax withheld abroad. */
function IncomeDetails({ i }: { i: IncomeTax }) {
  const cur = i.discount?.currency ?? i.parts[0]?.value.currency ?? "PLN";
  const lots = i.lots ?? [];
  const each = (label: string) =>
    label === "Redeemed"
      ? `Redeemed, ${qty(i.quantity ?? 0)} × ${fmtNum((i.parts[0]?.value.amount ?? 0) / (i.quantity || 1), 2)}`
      : label;
  const lossNote = i.loss !== undefined ? "a loss counts as 0" : "";
  let rows: ReactNode;
  if (i.kind === "DISCOUNT" && i.discount) {
    // R6: one rate, the redemption's, for proceeds, cost and the discount: it sits on the headings.
    const d = i.discount;
    const paid = sum([...lots.map((l) => l.cost.amount), i.fee?.amount ?? 0]);
    const at = { rate: d.rate, rateNote: d.rateDate };
    rows = (
      <>
        <BRow head label="Proceeds" amount={sum(i.parts.map((p) => p.value.amount))} {...at} pln={i.proceeds} />
        {i.parts.map((p) => (
          <BRow key={p.label} indent label={each(p.label)} amount={p.value.amount} />
        ))}
        <BRow head label="Cost" amount={paid} {...at} pln={i.costs} />
        {lots.map((l, k) => (
          <LotCost key={k} l={l} converted={false} />
        ))}
        {i.fee && <BRow indent label="Redemption's commission" amount={i.fee.amount} />}
        <BRow
          sep
          label="Discount"
          amount={d.amount}
          {...at}
          pln={d.pln}
          cls={signClass(d.pln)}
          note={["converted once, at the rate before redemption", lossNote].filter(Boolean).join("; ")}
        />
      </>
    );
  } else if (i.kind === "REDEMPTION") {
    // R5: each amount at its own day's rate: the rates sit on the items.
    const same = lots.every((l) => l.cost.currency === cur) && i.parts.every((p) => p.value.currency === cur);
    const received = sum(i.parts.map((p) => p.value.amount));
    const paid = sum([...lots.map((l) => l.cost.amount), i.fee?.amount ?? 0]);
    rows = (
      <>
        <BRow head label="Proceeds" amount={same ? received : null} pln={i.proceeds} />
        {i.parts.map((p) => (
          <BRow key={p.label} indent label={each(p.label)} {...conv(p.value)} />
        ))}
        <BRow head label="Cost" amount={same ? paid : null} pln={i.costs} />
        {lots.map((l, k) => (
          <LotCost key={k} l={l} converted />
        ))}
        {i.fee && <BRow indent label="Redemption's commission" {...conv(i.fee)} />}
        <BRow
          sep
          label="Result"
          amount={same ? Math.round((received - paid) * 100) / 100 : null}
          pln={i.loss ?? i.income}
          cls={signClass(i.loss ?? i.income)}
          note={[same ? `in ${cur} for comparison` : "", lossNote].filter(Boolean).join("; ") || undefined}
        />
      </>
    );
  } else {
    const what = i.kind === "COUPON" ? "Coupon" : i.kind === "DIVIDEND" ? "Dividend" : "Interest";
    rows = i.parts[0] && (
      <BRow head label={`${what}${i.withheld?.length ? ", gross" : ""}`} {...conv(i.parts[0].value)} />
    );
  }
  return (
    <>
      <Breakdown currency={cur}>
        {rows}
        {(i.withheld ?? []).map((w, k) => (
          <BRow key={`w${k}`} sep={k === 0} label="Tax withheld abroad" {...conv(w)} />
        ))}
        {i.foreignTax > 0 && (
          <BRow label="Credited" pln={i.credit} note={`up to 19% of the income (${fmtPln(i.tax)})`} />
        )}
      </Breakdown>
      <Problems list={i.problems} />
    </>
  );
}

/** Section G: one row per income (PLN), folding out into its amounts in their own currency; totals per poz. */
function IncomeTable({ y, open, toggle }: { y: TaxYear; open: string | null; toggle: (id: string) => void }) {
  const credits = y.income.some((i) => i.foreignTax > 0);
  const cols = credits ? 7 : 6;
  const abroad = y.income.filter((i) => i.country !== "PL");
  const poland = y.income.filter((i) => i.country === "PL");
  const g = y.sectionG;
  const total = (label: ReactNode, items: IncomeTax[], tax: number, credit: number | null) => (
    <tr className="total">
      <td className="left">{label}</td>
      <td className="md-hide" />
      <td className="ph-hide">{fmtPln(sum(items.map((i) => i.proceeds)))}</td>
      <td className="ph-hide">{fmtPln(sum(items.map((i) => i.costs)))}</td>
      <td>{fmtPln(sum(items.map((i) => i.income)))}</td>
      <td>{fmtPln(tax)}</td>
      {credits && <td className="ph-hide">{credit === null ? "" : fmtPln(credit)}</td>}
    </tr>
  );
  return (
    <div className="table-wrap">
      <table className="static tax-g" data-testid="tax-income">
        <thead>
          <tr>
            <th className="left">Bond</th>
            <th className="left md-hide">Date</th>
            <th className="ph-hide">Proceeds</th>
            <th className="ph-hide">Costs</th>
            <th>Income</th>
            <th>Tax 19%</th>
            {credits && <th className="ph-hide">Credited</th>}
          </tr>
        </thead>
        <tbody>
          {y.income.map((i) => {
            const id = `g|${i.id}`;
            const isOpen = open === id;
            return (
              <Fragment key={i.id}>
                <tr
                  className={`clickable${isOpen ? " selected" : ""}`}
                  onClick={() => toggle(id)}
                  aria-expanded={isOpen}
                  data-testid="tax-income-row"
                  data-kind={i.kind}
                >
                  <td className="left instrument">
                    <span className="caret" aria-hidden>
                      {isOpen ? "▾" : "▸"}
                    </span>{" "}
                    <InstrumentLabel code={i.code} name={i.name} />
                    <div className="sub muted">
                      {KIND_LABELS[i.kind]}
                      <span className="md-only"> · {i.date}</span>
                      {i.country ? ` · ${i.country}` : ""} · {i.account}
                      {i.problems.length > 0 && <span className="flag">check</span>}
                    </div>
                  </td>
                  <td className="left md-hide">{i.date}</td>
                  <td className="ph-hide">{fmtPln(i.proceeds)}</td>
                  <td className="ph-hide">{i.costs ? fmtPln(i.costs) : "–"}</td>
                  <td className={signClass(i.income)}>
                    {fmtPln(i.income)}
                    {i.loss !== undefined && (
                      <div className="sub muted" title="a loss counts as 0">
                        loss {fmtPln(i.loss)}
                      </div>
                    )}
                  </td>
                  <td>{fmtPln(i.tax)}</td>
                  {credits && <td className="ph-hide">{i.foreignTax ? fmtPln(i.credit) : "–"}</td>}
                </tr>
                {isOpen && (
                  <tr className="sale-pair">
                    <td className="left" colSpan={cols}>
                      <IncomeDetails i={i} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
        <tfoot>
          {abroad.length > 0 &&
            total(
              <>
                {poland.length > 0 ? "Abroad" : "Total"}
                <div className="sub muted">
                  tax: 19% of the total, rounded up to the grosz (poz. 47){credits ? "; credited: poz. 48" : ""}
                </div>
              </>,
              abroad,
              g.abroad.tax,
              g.abroad.credit,
            )}
          {poland.length > 0 &&
            total(
              <>
                Poland, no payer
                <div className="sub muted">poz. 46</div>
              </>,
              poland,
              g.poland.tax,
              null,
            )}
        </tfoot>
      </table>
    </div>
  );
}

/** A PIT-36 row: the foreign cash that left, folding out into how its value was set and the inflows its cost came from. */
function CurrencyRows({ x, open, toggle }: { x: CurrencyDisposal; open: boolean; toggle: () => void }) {
  const v = x.value;
  return (
    <>
      <tr
        className={`clickable${open ? " selected" : ""}`}
        onClick={toggle}
        aria-expanded={open}
        data-testid="tax-currency-row"
      >
        <td className="left md-hide">{x.date}</td>
        <td className="left what">
          <span className="caret" aria-hidden>
            {open ? "▾" : "▸"}
          </span>{" "}
          {x.what}
          <div className="sub muted">
            <span className="md-only">{x.date} · </span>
            {x.account}
          </div>
        </td>
        <td>
          {fmtNum(x.amount, 2)}
          <span className="cur-code"> {x.currency}</span>
        </td>
        <td className="ph-hide">{fmtPln(x.proceeds)}</td>
        <td className="ph-hide">{fmtPln(x.cost)}</td>
        <td className={signClass(x.result)}>{fmtPln(x.result)}</td>
      </tr>
      {open && (
        <tr className="sale-pair">
          <td className="left" colSpan={6}>
            <Breakdown currency={x.currency}>
              {v.received && v.received.currency === "PLN" ? (
                <BRow
                  head
                  label={`Value: received ${fmtMoney(v.received.amount, "PLN")}`}
                  amount={x.amount}
                  rate={x.amount ? x.proceeds / x.amount : null}
                  rateNote="paid"
                  pln={x.proceeds}
                />
              ) : v.received ? (
                <BRow
                  head
                  label="Value"
                  note={`received ${fmtMoney(v.received.amount, v.received.currency)} × ${fmtNum(v.rate ?? Number.NaN, 4)} (NBP ${v.rateDate ?? "?"})`}
                  amount={x.amount}
                  pln={x.proceeds}
                />
              ) : (
                <BRow head label="Value" amount={x.amount} rate={v.rate} rateNote={v.rateDate} pln={x.proceeds} />
              )}
              <BRow
                head
                label="Cost"
                note={`where the ${x.currency} came from, oldest first`}
                amount={x.amount}
                pln={x.cost}
              />
              {x.sources.map((src, k) => (
                <BRow
                  key={k}
                  indent
                  label={src.date ? `${src.what}, ${src.date}` : src.what}
                  amount={src.amount}
                  rate={src.rate}
                  rateNote={src.rateDate ?? "paid"}
                  pln={src.cost}
                />
              ))}
              <BRow sep label="Result" pln={x.result} cls={signClass(x.result)} />
            </Breakdown>
          </td>
        </tr>
      )}
    </>
  );
}
