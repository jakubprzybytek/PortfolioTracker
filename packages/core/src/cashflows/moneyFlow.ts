// Where the money came from and where it went: the Cash flows view by asset class. Every transaction's effect on cash,
// in PLN at the NBP rate of the day before, falls into one bucket, so the two sides always balance:
//   net deposits + income + costs = net bought (shares, bonds, other) + change in cash.
// Foreign currency held as an "instrument" (type CURRENCY) is cash, so buying it moves nothing out of cash.

import { round2 } from "../bonds/izIndex.ts";
import type { TransactionItem } from "../db/items.ts";
import { cashEffects } from "../valuation/cash.ts";
import { type FxHistory, toPlnD1 } from "../valuation/fx.ts";
import { type AssetClass, assetClassOf } from "../valuation/history.ts";
import type { Months } from "./cashFlows.ts";

/** The classes money is invested in; cash is what's left. */
export const INVESTED_CLASSES = ["SHARES", "BONDS", "OTHER"] as const satisfies readonly AssetClass[];
export type InvestedClass = (typeof INVESTED_CLASSES)[number];

export interface MoneyRow {
  net: Months;
  total: number;
}

export interface InstrumentFlows extends MoneyRow {
  isin: string;
  code: string;
  name: string;
}

export interface ClassFlows extends MoneyRow {
  assetClass: InvestedClass;
  /** Paid for purchases, fees included, per month (≥ 0). */
  bought: Months;
  /** Received from sales and redemptions, after fees, per month (≥ 0). */
  sold: Months;
  totals: { bought: number; sold: number };
  /** The instruments bought or sold in the year, the largest turnover first. */
  instruments: InstrumentFlows[];
}

/** One year's balance, signed: classes and cash = money that went into them; the rest = money that came from them. */
export type MoneyYear = { year: number; deposits: number; income: number; costs: number } & Record<AssetClass, number>;

export interface MoneyFlow {
  /** The one account counted, or null for all together. */
  account: string | null;
  /** Every account with a transaction, by name (the filter). */
  accounts: string[];
  classes: ClassFlows[];
  /** The change in cash. */
  cash: MoneyRow;
  /** Deposits − withdrawals. */
  deposits: MoneyRow;
  /** Coupons, dividends and interest received. */
  income: MoneyRow;
  /** Fees and taxes charged on their own, and what currency exchanges lost against the NBP rate (≤ 0 as a rule). */
  costs: MoneyRow;
  /** Every year with a transaction, oldest first. */
  byYear: MoneyYear[];
  /** Transactions of the year in a currency without an NBP rate: left out. */
  missingRates?: string[];
}

type Instrument = { isin: string; code: string; name: string; type: string; assetClass?: AssetClass };
type Bucket = "deposits" | "income" | "costs" | `${InvestedClass}:${"bought" | "sold"}`;

const zeros = (): Months => Array.from({ length: 12 }, () => 0);
const rowOf = (net: Months): MoneyRow => ({ net, total: round2(net.reduce((s, v) => s + v, 0)) });
const INCOME = new Set(["COUPON", "DIVIDEND", "INTEREST"]);
const DISPOSAL = new Set(["SELL", "REDEMPTION", "WRITE_OFF"]);

export function moneyFlow(
  transactions: TransactionItem[],
  instruments: Instrument[],
  year: number,
  fx?: FxHistory,
  account: string | null = null,
): MoneyFlow {
  const byIsin = new Map(instruments.map((i) => [i.isin, i]));
  const accounts = [...new Set(transactions.map((t) => t.account))].sort((a, b) => a.localeCompare(b, "pl"));
  const years = new Map<number, Map<Bucket, Months>>();
  const perInstrument = new Map<string, { cls: InvestedClass; net: Months; turnover: number }>();
  const missing: string[] = [];

  for (const t of transactions) {
    if (account !== null && t.account !== account) continue;
    const y = Number(t.date.slice(0, 4));
    const m = Number(t.date.slice(5, 7)) - 1;
    let pln = 0;
    for (const [currency, v] of cashEffects(t)) if (v !== 0) pln += toPlnD1(v, currency, t.date, fx);
    if (Number.isNaN(pln)) {
      if (y === year) missing.push(`${t.date} ${t.account} ${t.amount} ${t.currency}`);
      continue;
    }
    let bucket: Bucket = "costs"; // fees, taxes, an exchange's difference
    if (t.type === "DEPOSIT" || t.type === "WITHDRAWAL") bucket = "deposits";
    else if (INCOME.has(t.type)) bucket = "income";
    else if (t.type === "BUY" || DISPOSAL.has(t.type)) {
      const i = t.isin ? byIsin.get(t.isin) : undefined;
      const cls = i ? assetClassOf(i) : "OTHER";
      if (cls === "CASH") {
        if (!years.has(y)) years.set(y, new Map());
        continue;
      }
      bucket = `${cls}:${t.type === "BUY" ? "bought" : "sold"}`;
      if (y === year && t.isin) {
        const p = perInstrument.get(t.isin) ?? { cls, net: zeros(), turnover: 0 };
        p.net[m]! -= pln;
        p.turnover += Math.abs(pln);
        perInstrument.set(t.isin, p);
      }
    }
    const buckets = years.get(y) ?? new Map<Bucket, Months>();
    const months = buckets.get(bucket) ?? zeros();
    months[m]! += pln;
    buckets.set(bucket, months);
    years.set(y, buckets);
  }

  /** A year from its months, each rounded to the grosz: cash is what's left of them, so the rows shown add up. */
  const yearOf = (y: number) => {
    const of = (b: Bucket, sign = 1) => (years.get(y)?.get(b) ?? zeros()).map((v) => round2(sign * v) + 0);
    const [deposits, income, costs] = [of("deposits"), of("income"), of("costs")];
    const classes = INVESTED_CLASSES.map((assetClass) => {
      const bought = of(`${assetClass}:bought`, -1);
      const sold = of(`${assetClass}:sold`);
      return { assetClass, bought, sold, ...rowOf(bought.map((v, i) => round2(v - sold[i]!))) };
    });
    const cash = zeros().map((_, i) =>
      round2(deposits[i]! + income[i]! + costs[i]! - classes.reduce((s, c) => s + c.net[i]!, 0)),
    );
    return { deposits: rowOf(deposits), income: rowOf(income), costs: rowOf(costs), classes, cash: rowOf(cash) };
  };

  const shown = yearOf(year);
  return {
    account,
    accounts,
    ...shown,
    classes: shown.classes.map((c) => ({
      ...c,
      totals: { bought: rowOf(c.bought).total, sold: rowOf(c.sold).total },
      instruments: [...perInstrument]
        .filter(([, p]) => p.cls === c.assetClass && p.turnover > 0)
        .sort(([, a], [, b]) => b.turnover - a.turnover)
        .map(([isin, p]) => ({
          isin,
          code: byIsin.get(isin)?.code ?? isin,
          name: byIsin.get(isin)?.name ?? isin,
          ...rowOf(p.net.map(round2)),
        })),
    })),
    byYear: [...years.keys()]
      .sort((a, b) => a - b)
      .map((y) => {
        const r = yearOf(y);
        const [SHARES, BONDS, OTHER] = r.classes.map((c) => c.total) as [number, number, number];
        return {
          year: y,
          deposits: r.deposits.total,
          income: r.income.total,
          costs: r.costs.total,
          SHARES,
          BONDS,
          OTHER,
          CASH: r.cash.total,
        };
      }),
    ...(missing.length ? { missingRates: missing } : {}),
  };
}
