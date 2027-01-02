// The Tax view: what to declare for the accounts whose tax you settle yourself (a foreign broker such as IBKR: no
// Polish payer, no PIT-8C), per year. The rules and their sources are in docs/tax-foreign-bonds.md (R1–R9); in short:
//
// - every amount in PLN at the NBP mid rate of the last working day before it (R1); a trade's day is its settlement
//   day (R2, `settleDateOf`);
// - sales: PIT-38 section C. Proceeds include the accrued interest the buyer paid; costs are the FIFO purchases
//   (accrued interest paid and commissions included) and the sale's commission. Gains and losses of all countries are
//   added up; PIT/ZG shows each country's (R3);
// - coupons, broker interest and dividends: section G, 19 % of the gross, foreign tax credited up to 19 % (R4);
// - a coupon bond's redemption: section G, amount repaid + the last coupon − the purchases' cost, each converted on
//   its own day; a loss counts as zero (R5);
// - a bill or zero-coupon bond redeemed: the discount in its currency, converted once at the rate before redemption,
//   no costs (R6);
// - foreign cash: a pool per currency with a PLN cost (FIFO). Paying for a security, a fee or tax with it, or
//   converting it, realises the difference between its PLN value that day and its cost: income from "other sources"
//   on PIT-36 (R9).

import { addDays, daysBetween, type IsoDate } from "../dates.ts";
import type { AccountItem, InstrumentItem, TransactionItem } from "../db/items.ts";
import { type FxHistory, rateOn } from "../valuation/fx.ts";
import { countryOf } from "./country.ts";
import { settleDateOf } from "./settle.ts";
import { type TaxMode, taxModeOf } from "./taxMode.ts";

export const TAX_RATE = 0.19;
const EPS = 1e-9;
/** How far apart a redemption and its last coupon, or a sale and its accrued interest, may be booked (days). */
const MATCH_DAYS = 10;

const round2 = (v: number) => Math.round(v * 100) / 100 + 0;
/** Up to the full grosz (art. 63 § 1a Ordynacja podatkowa: the flat tax of art. 30a ust. 1 pkt 1–3). */
const ceilGrosz = (v: number) => Math.ceil(Math.round(v * 1e6) / 1e4) / 100 + 0;
/** To the full złoty, 50 gr up (art. 63 § 1 Ordynacja podatkowa). */
const roundZl = (v: number) => Math.round(v) + 0;

/** An amount in its currency, the NBP rate used (PLN per unit, of `rateDate`), and its PLN value. */
export interface Converted {
  amount: number;
  currency: string;
  rate: number;
  rateDate: IsoDate | null;
  pln: number;
}

/** The part of a sale or redemption taken from one purchase (FIFO). */
export interface TaxLot {
  buyDate: IsoDate;
  /** The day it counts from (settlement). */
  settleDate: IsoDate;
  quantity: number;
  /** What those units cost: price, accrued interest paid and commission. */
  cost: Converted;
  /** Of which the commission, in the currency paid. */
  fee: number;
  /** Of which accrued interest paid to the seller (from the purchase's note), in the currency paid. */
  accrued: number;
  /** The clean price paid, % of nominal (bonds) or per unit, when the purchase has one. */
  price?: number;
}

/** A sale (PIT-38 section C). */
export interface SaleTax {
  id: string;
  account: string;
  isin: string;
  code: string;
  name: string;
  country: string | null;
  tradeDate: IsoDate;
  settleDate: IsoDate;
  quantity: number;
  /** What the buyer paid, before the commission: price + accrued interest. */
  proceeds: Converted;
  /** Of which accrued interest (booked as its own interest row), in the sale's currency. */
  accruedInterest: number;
  /** The sale's commission, at the sale's rate. */
  fee: Converted;
  lots: TaxLot[];
  /** Lots' costs + the commission, PLN. */
  cost: number;
  income: number;
  problems: string[];
}

export type IncomeKind = "COUPON" | "INTEREST" | "DIVIDEND" | "REDEMPTION" | "DISCOUNT";

/** One flat-taxed income (PIT-38 section G): a coupon, broker interest, a dividend, a redemption or a bill's discount. */
export interface IncomeTax {
  id: string;
  kind: IncomeKind;
  account: string;
  isin: string | null;
  code: string;
  name: string;
  country: string | null;
  date: IsoDate;
  quantity?: number;
  /** What came in, each on its own day: the coupon (gross), or the redemption (before its commission and tax) and its last coupon. */
  parts: { label: string; value: Converted }[];
  /** PLN: what came in (the parts); a bill's at the rate before its redemption. */
  proceeds: number;
  /** PLN: what is deducted (the purchases with accrued interest and commissions, the redemption's commission); 0 for a coupon, interest or dividend. A bill's at the rate before its redemption. */
  costs: number;
  /** Redemptions: the purchases (FIFO). */
  lots?: TaxLot[];
  /** Bills: the discount in the bill's currency (redeemed − purchases and commissions), converted once. */
  discount?: Converted;
  /** Redemptions: the redemption's own commission, deducted. */
  fee?: Converted;
  /** Tax withheld abroad, each at the rate before it was paid (a refund negative). */
  withheld?: Converted[];
  /** PLN, `proceeds − costs`; never below 0 (a redemption at a loss is no income, R5). */
  income: number;
  /** The result before the zero floor, when it was a loss. */
  loss?: number;
  /** 19 % of the income. */
  tax: number;
  /** Tax withheld abroad, PLN at the rate before it was paid. */
  foreignTax: number;
  /** What of it is credited: up to 19 % of the income, none where the treaty exempts the income. */
  credit: number;
  problems: string[];
}

/** Where some of the foreign cash that left came from (FIFO): an inflow's part and its PLN cost. */
export interface CashSource {
  /** The day it came in; null for currency missing from the accounts (counted at its own value). */
  date: IsoDate | null;
  what: string;
  amount: number;
  cost: number;
  /** PLN per unit: the NBP rate of `rateDate`, or (no `rateDate`) what was actually paid for it. */
  rate: number;
  rateDate: IsoDate | null;
}

/** Foreign cash leaving the pool (PIT-36, "other sources"). */
export interface CurrencyDisposal {
  id: string;
  account: string;
  date: IsoDate;
  currency: string;
  /** Units of the currency that left. */
  amount: number;
  what: string;
  /** Its PLN value: what was received for it, or the NBP rate of the day before. */
  proceeds: number;
  /** How `proceeds` was set: the NBP rate (and its day) applied, and for an exchange what came in for it. */
  value: { rate: number | null; rateDate: IsoDate | null; received?: { amount: number; currency: string } };
  /** The inflows its units came from (FIFO), whose costs add up to `cost`. */
  sources: CashSource[];
  /** FIFO cost of those units, PLN. */
  cost: number;
  result: number;
}

export interface TaxYear {
  year: number;
  sales: SaleTax[];
  /** PIT-38 section C, row 2 (poz. 22–23) and the tax (poz. 26–35, without losses of past years). */
  sectionC: { proceeds: number; costs: number; income: number; loss: number; base: number; tax: number };
  /** Per country (PIT/ZG, art. 30b income): the sales' proceeds, costs and income. */
  countries: { country: string | null; proceeds: number; costs: number; income: number }[];
  income: IncomeTax[];
  /**
   * Section G: income abroad (poz. 47–49: the tax, foreign tax credited, the difference) and, separately, Polish
   * income with no payer (poz. 46).
   */
  sectionG: {
    abroad: { income: number; tax: number; credit: number; due: number };
    poland: { income: number; tax: number };
  };
  currency: CurrencyDisposal[];
  /** PIT-36, other sources: what the currency that left brought in, what it cost, the difference. */
  currencyTotals: { proceeds: number; costs: number; income: number };
}

export interface TaxReport {
  /** Every account with transactions, with its mode (set or the rule). */
  accounts: { account: string; taxMode: TaxMode; set: boolean }[];
  /** Newest first; only accounts in mode SELF. */
  years: TaxYear[];
  /** What couldn't be matched or converted. */
  problems: string[];
}

interface Lot {
  buyDate: IsoDate;
  settleDate: IsoDate;
  quantity: number;
  /** Paid in `currency`, commission included, and the commission and the accrued interest alone. */
  paid: number;
  fee: number;
  accrued: number;
  price?: number;
  currency: string;
  rate: number;
  rateDate: IsoDate | null;
}

/** Pool lot of foreign cash: units, their PLN cost, and where they came from. */
interface CashLot {
  amount: number;
  cost: number;
  date: IsoDate;
  what: string;
  /** The NBP rate's day when the cost is an NBP value; null when it is what was paid. */
  rateDate: IsoDate | null;
}

const isIncome = (t: TransactionItem) =>
  t.type === "COUPON" || t.type === "DIVIDEND" || (t.type === "INTEREST" && t.amount > 0);
const isSaleAccrued = (t: TransactionItem) => t.type === "INTEREST" && /^Sales Accrued Interest/i.test(t.note ?? "");
const ISIN_IN_TEXT = /\b([A-Z]{2}[A-Z0-9]{9}\d)\b/;
/** The accrued interest a purchase paid, as the IBKR import notes it: "incl. 2.21 EUR accrued interest". */
const ACCRUED_IN_NOTE = /incl\. (-?[\d.]+) [A-Z]{3} accrued interest/;
export const accruedOfPurchase = (t: Pick<TransactionItem, "note">): number =>
  Number(ACCRUED_IN_NOTE.exec(t.note ?? "")?.[1] ?? 0);

/** Whether a bond pays no coupons (a bill or zero-coupon bond): its terms say 0 %, or without terms, no coupon was ever paid on it. */
export function isZeroCoupon(inst: InstrumentItem | undefined, transactions: TransactionItem[]): boolean {
  if (!inst) return false;
  if (inst.terms) return inst.terms.couponType === "FIXED" && !inst.terms.couponRate;
  if (inst.retail) return false;
  return !transactions.some((t) => t.isin === inst.isin && t.type === "COUPON");
}

/** The tax report for the accounts you declare yourself (mode SELF). */
export function taxReport(input: {
  transactions: TransactionItem[];
  instruments: InstrumentItem[];
  accounts: Pick<AccountItem, "account" | "taxMode">[];
  fx: FxHistory;
}): TaxReport {
  const { transactions, instruments, fx } = input;
  const byIsin = new Map(instruments.map((i) => [i.isin, i]));
  const names = [...new Set([...input.accounts.map((a) => a.account), ...transactions.map((t) => t.account)])].sort(
    (a, b) => a.localeCompare(b),
  );
  const accounts = names.map((account) => ({
    account,
    taxMode: taxModeOf(account, input.accounts),
    set: !!input.accounts.find((a) => a.account === account)?.taxMode,
  }));
  const self = new Set(accounts.filter((a) => a.taxMode === "SELF").map((a) => a.account));
  const txs = transactions.filter((t) => self.has(t.account));
  const problems: string[] = [];
  const missingRates = new Set<string>();

  const convert = (amount: number, currency: string, day: IsoDate): Converted => {
    if (currency === "PLN") return { amount: round2(amount), currency, rate: 1, rateDate: null, pln: round2(amount) };
    const r = rateOn(fx, currency, addDays(day, -1));
    if (!r) {
      missingRates.add(`${currency} before ${day}`);
      return { amount: round2(amount), currency, rate: NaN, rateDate: null, pln: NaN };
    }
    return { amount: round2(amount), currency, rate: r.mid, rateDate: r.date, pln: round2(amount * r.mid) };
  };
  const instOf = (isin: string | undefined) => (isin ? byIsin.get(isin) : undefined);
  const label = (isin: string | undefined) => {
    const i = instOf(isin);
    return {
      isin: isin ?? null,
      code: i?.code ?? isin ?? "—",
      name: i?.name ?? isin ?? "",
      country: i ? (countryOf(i) ?? null) : isin ? (countryOf({ isin }) ?? null) : null,
    };
  };
  const effDate = (t: TransactionItem) => settleDateOf(t, instOf(t.isin)?.currency ?? t.currency);
  const isCash = (isin: string | undefined) => instOf(isin)?.type === "CURRENCY" || instOf(isin)?.type === "CASH";

  // --- Matching: accrued interest to sales, last coupons to redemptions, withholding tax to income.
  const sells = txs.filter((t) => t.type === "SELL" && t.isin && !isCash(t.isin));
  const accruedOf = new Map<string, TransactionItem[]>(); // sale id → its accrued-interest rows
  const consumed = new Set<string>();
  for (const t of txs.filter(isSaleAccrued)) {
    const near = sells
      .filter(
        (s) =>
          s.account === t.account &&
          s.currency === t.currency &&
          (!t.isin || s.isin === t.isin) &&
          Math.abs(daysBetween(s.date, t.date)) <= MATCH_DAYS,
      )
      .sort((a, b) => Math.abs(daysBetween(a.date, t.date)) - Math.abs(daysBetween(b.date, t.date)));
    const sameDay = near.filter(
      (s) => Math.abs(daysBetween(s.date, t.date)) === Math.abs(daysBetween(near[0]?.date ?? t.date, t.date)),
    );
    if (near.length === 0 || (!t.isin && sameDay.length > 1)) {
      problems.push(
        `${t.date} ${t.account}: "${t.note}" (${t.amount} ${t.currency}) not matched to one sale: counted as interest (section G) instead of sale proceeds.`,
      );
      continue;
    }
    accruedOf.set(near[0]!.id, [...(accruedOf.get(near[0]!.id) ?? []), t]);
    consumed.add(t.id);
  }
  const lastCouponOf = new Map<string, TransactionItem>(); // redemption id → its last coupon
  for (const r of txs.filter((t) => t.type === "REDEMPTION" && t.isin)) {
    if (isZeroCoupon(instOf(r.isin), transactions)) continue;
    const c = txs
      .filter(
        (t) =>
          t.type === "COUPON" &&
          t.account === r.account &&
          t.isin === r.isin &&
          !consumed.has(t.id) &&
          Math.abs(daysBetween(t.date, r.date)) <= MATCH_DAYS,
      )
      .sort((a, b) => Math.abs(daysBetween(a.date, r.date)) - Math.abs(daysBetween(b.date, r.date)))[0];
    if (c) {
      lastCouponOf.set(r.id, c);
      consumed.add(c.id);
    }
  }
  // Withholding tax: by its ISIN (field or note), else the one income of that account, day and currency.
  const incomeRows = txs.filter((t) => isIncome(t) && !isSaleAccrued(t));
  const taxTargets = [...incomeRows, ...txs.filter((t) => t.type === "REDEMPTION" && t.isin)];
  const taxOf = new Map<string, TransactionItem[]>(); // income or redemption row id → TAX rows
  for (const t of txs.filter((x) => x.type === "TAX")) {
    const isin = t.isin ?? ISIN_IN_TEXT.exec(t.note ?? "")?.[1];
    const pool = taxTargets.filter((i) => i.account === t.account && i.currency === t.currency);
    const target = isin
      ? pool
          .filter((i) => i.isin === isin && Math.abs(daysBetween(i.date, t.date)) <= MATCH_DAYS)
          .sort((a, b) => Math.abs(daysBetween(a.date, t.date)) - Math.abs(daysBetween(b.date, t.date)))[0]
      : (() => {
          const same = pool.filter((i) => i.date === t.date);
          return same.length === 1 ? same[0] : undefined;
        })();
    if (!target) {
      problems.push(
        `${t.date} ${t.account}: tax ${t.amount} ${t.currency} ("${t.note ?? ""}") not matched to a coupon, interest or dividend: not credited.`,
      );
      continue;
    }
    taxOf.set(target.id, [...(taxOf.get(target.id) ?? []), t]);
  }

  /** Foreign tax of an income row, in its currency (positive): the `tax` field plus matched TAX rows (a refund lowers it). */
  const withheld = (t: TransactionItem) => (t.tax ?? 0) - (taxOf.get(t.id) ?? []).reduce((s, x) => s + x.amount, 0);
  /** Withholding tax rows are dated when paid; the tax field with the income. Sum of their PLN values. */
  const withheldParts = (t: TransactionItem): Converted[] => [
    ...(t.tax ? [convert(t.tax, t.currency, t.date)] : []),
    ...(taxOf.get(t.id) ?? []).map((x) => convert(-x.amount, x.currency, x.date)),
  ];
  const withheldPln = (t: TransactionItem) => round2(withheldParts(t).reduce((s, c) => s + c.pln, 0));
  /** The treaty exempts US interest (art. 12): US tax withheld on it can't be credited (KIS 0115-KDIT2.4011.484.2026.1.ENB). */
  const creditOf = (
    kind: IncomeKind,
    country: string | null,
    foreignTax: number,
    income: number,
    problemsOf: string[],
  ) => {
    if (foreignTax <= 0) return 0;
    if (country === "PL") return 0;
    if (country === "US" && kind !== "DIVIDEND") {
      problemsOf.push(
        "US tax withheld on US interest: the treaty exempts it, so it can't be credited here (reclaim it from the IRS; a W-8BEN on file prevents it).",
      );
      return 0;
    }
    return round2(Math.min(foreignTax, income * TAX_RATE));
  };

  // --- Securities: FIFO per account and ISIN, in settlement order.
  const order = [...txs].sort(
    (a, b) => effDate(a).localeCompare(effDate(b)) || rank(a) - rank(b) || a.id.localeCompare(b.id),
  );
  const lots = new Map<string, Lot[]>();
  const sales: SaleTax[] = [];
  const income: IncomeTax[] = [];
  const take = (key: string, quantity: number): { taken: TaxLot[]; short: number } => {
    const open = lots.get(key) ?? [];
    let left = quantity;
    const taken: TaxLot[] = [];
    while (left > EPS && open.length) {
      const l = open[0]!;
      const q = Math.min(left, l.quantity);
      const share = q / l.quantity;
      const paid = l.paid * share;
      const fee = l.fee * share;
      const accrued = l.accrued * share;
      taken.push({
        buyDate: l.buyDate,
        settleDate: l.settleDate,
        quantity: round6(q),
        fee: round2(fee),
        accrued: round2(accrued),
        ...(l.price !== undefined ? { price: l.price } : {}),
        cost: {
          amount: round2(paid),
          currency: l.currency,
          rate: l.rate,
          rateDate: l.rateDate,
          pln: round2(paid * l.rate),
        },
      });
      l.paid -= paid;
      l.fee -= fee;
      l.accrued -= accrued;
      l.quantity -= q;
      left -= q;
      if (l.quantity <= EPS) open.shift();
    }
    return { taken, short: left > EPS ? round6(left) : 0 };
  };

  for (const t of order) {
    if (!t.isin || isCash(t.isin)) continue;
    const key = `${t.account}|${t.isin}`;
    const day = effDate(t);
    const who = label(t.isin);
    if (t.type === "BUY" && (t.quantity ?? 0) > 0) {
      const paid = -t.amount + (t.fee ?? 0);
      const c = convert(paid, t.currency, day);
      lots.set(key, [
        ...(lots.get(key) ?? []),
        {
          buyDate: t.date,
          settleDate: day,
          quantity: t.quantity!,
          paid,
          fee: t.fee ?? 0,
          accrued: accruedOfPurchase(t),
          ...(t.price !== undefined ? { price: t.price } : {}),
          currency: t.currency,
          rate: c.rate,
          rateDate: c.rateDate,
        },
      ]);
    } else if (t.type === "SPLIT") {
      for (const l of lots.get(key) ?? []) l.quantity *= t.ratio ?? 1;
    } else if (t.type === "SELL") {
      const p: string[] = [];
      const { taken, short } = take(key, t.quantity ?? 0);
      if (short) p.push(`${short} units sold weren't bought in this account: their cost is missing.`);
      const accrued = (accruedOf.get(t.id) ?? []).reduce((s, x) => s + x.amount, 0);
      const fee = t.fee ?? 0;
      const proceeds = convert(t.amount + fee + accrued, t.currency, day);
      const feeC = convert(fee, t.currency, day);
      const cost = round2(taken.reduce((s, l) => s + l.cost.pln, 0) + feeC.pln);
      sales.push({
        id: t.id,
        account: t.account,
        ...who,
        isin: t.isin,
        tradeDate: t.date,
        settleDate: day,
        quantity: t.quantity ?? 0,
        proceeds,
        accruedInterest: round2(accrued),
        fee: feeC,
        lots: taken,
        cost,
        income: round2(proceeds.pln - cost),
        problems: p,
      });
    } else if (t.type === "REDEMPTION") {
      // Both kinds: what came in (before the redemption's commission and tax), minus the purchases (price, accrued
      // interest, commissions) and the redemption's commission; a loss counts as zero; tax withheld credited.
      // They differ only where the law does: a coupon bond adds its last coupon and converts each amount on its own
      // day (R5); a bill's discount is worked out in its currency and converted once (R6).
      const p: string[] = [];
      const bill = isZeroCoupon(instOf(t.isin), transactions);
      const { taken, short } = take(key, t.quantity ?? 0);
      if (short) p.push(`${short} units redeemed weren't bought in this account: their cost is missing.`);
      const last = bill ? undefined : lastCouponOf.get(t.id);
      if (!bill && !last)
        p.push("No coupon found within 10 days of the redemption: if the last coupon was paid, it belongs here.");
      const parts = [{ label: "Redeemed", value: convert(t.amount + (t.fee ?? 0) + (t.tax ?? 0), t.currency, t.date) }];
      if (last)
        parts.push({
          label: `Last coupon (${last.date})`,
          value: convert(last.amount + (last.tax ?? 0), last.currency, last.date),
        });
      const fee = t.fee ? convert(t.fee, t.currency, t.date) : undefined;
      let proceeds = round2(parts.reduce((s, x) => s + x.value.pln, 0));
      let costs = round2(taken.reduce((s, l) => s + l.cost.pln, 0) + (fee?.pln ?? 0));
      let discount: Converted | undefined;
      if (bill) {
        if (taken.some((l) => l.cost.currency !== t.currency))
          p.push(`Bought in another currency than it was redeemed in: the discount needs both in ${t.currency}.`);
        const paid = taken.reduce((s, l) => s + l.cost.amount, 0) + (fee?.amount ?? 0);
        discount = convert(parts[0]!.value.amount - paid, t.currency, t.date);
        proceeds = parts[0]!.value.pln;
        costs = round2(proceeds - discount.pln); // at the same rate, so that proceeds − costs is the discount converted
      }
      const value = round2(proceeds - costs);
      const withheld = [...withheldParts(t), ...(last ? withheldParts(last) : [])];
      const foreignTax = round2(withheld.reduce((s, c) => s + c.pln, 0));
      const inc = Math.max(0, value);
      const kind: IncomeKind = bill ? "DISCOUNT" : "REDEMPTION";
      income.push({
        id: t.id,
        kind,
        account: t.account,
        ...who,
        date: t.date,
        quantity: t.quantity ?? 0,
        parts,
        proceeds,
        costs,
        lots: taken,
        ...(discount ? { discount } : {}),
        ...(fee ? { fee } : {}),
        ...(withheld.length ? { withheld } : {}),
        income: inc,
        ...(value < 0 ? { loss: value } : {}),
        tax: round2(inc * TAX_RATE),
        foreignTax,
        credit: creditOf(kind, who.country, foreignTax, inc, p),
        problems: p,
      });
    } else if (t.type === "WRITE_OFF") {
      take(key, t.quantity ?? 0);
      problems.push(`${t.date} ${t.account}: write-off of ${who.code} left out (not a sale or redemption).`);
    }
  }

  // --- Coupons, interest, dividends not folded into a sale or redemption.
  for (const t of incomeRows) {
    if (consumed.has(t.id)) continue;
    const who = label(t.isin);
    const kind: IncomeKind = t.type === "COUPON" ? "COUPON" : t.type === "DIVIDEND" ? "DIVIDEND" : "INTEREST";
    const gross = convert(t.amount + (t.tax ?? 0), t.currency, t.date);
    const foreignTax = withheldPln(t);
    const p: string[] = [];
    const inc = gross.pln;
    income.push({
      id: t.id,
      kind,
      account: t.account,
      ...who,
      ...(t.isin ? {} : { code: "Interest", name: t.note ?? "broker interest", country: null }),
      date: t.date,
      parts: [{ label: withheld(t) > 0 ? "Gross (before tax withheld)" : "Received", value: gross }],
      ...(withheldParts(t).length ? { withheld: withheldParts(t) } : {}),
      proceeds: inc,
      costs: 0,
      income: inc,
      tax: round2(inc * TAX_RATE),
      foreignTax,
      credit: creditOf(kind, t.isin ? who.country : null, foreignTax, inc, p),
      problems: p,
    });
  }

  // --- Foreign cash pool (R9), per currency across the accounts you declare.
  const pool = new Map<string, CashLot[]>();
  const currency: CurrencyDisposal[] = [];
  const shortOf = new Set<string>();
  /** Where an inflow came from, for the sources of what later leaves. */
  const inflowWhat = (t: TransactionItem): string => {
    const code = t.isin ? label(t.isin).code : "";
    switch (t.type) {
      case "DEPOSIT":
        return "deposit";
      case "EXCHANGE":
        return `exchanged from ${t.currency}`;
      case "SELL":
        return `sale of ${code}`;
      case "REDEMPTION":
        return `redemption of ${code}`;
      case "COUPON":
        return `coupon of ${code}`;
      case "DIVIDEND":
        return `dividend of ${code}`;
      case "INTEREST":
        return t.note ?? "interest";
      default:
        return t.note ?? t.type.toLowerCase();
    }
  };
  const inflow = (c: string, amount: number, cost: number, date: IsoDate, what: string, rateDate: IsoDate | null) =>
    pool.set(c, [...(pool.get(c) ?? []), { amount, cost, date, what, rateDate }]);
  /** Takes `amount` of `c` from the pool (FIFO): the parts taken, their cost, and how much was missing. */
  const outflow = (c: string, amount: number): { cost: number; short: number; sources: CashSource[] } => {
    const open = pool.get(c) ?? [];
    let left = amount;
    let cost = 0;
    const sources: CashSource[] = [];
    while (left > EPS && open.length) {
      const l = open[0]!;
      const q = Math.min(left, l.amount);
      const part = l.cost * (q / l.amount);
      sources.push({
        date: l.date,
        what: l.what,
        amount: round2(q),
        cost: round2(part),
        rate: round6(part / q),
        rateDate: l.rateDate,
      });
      cost += part;
      l.cost -= part;
      l.amount -= q;
      left -= q;
      if (l.amount <= EPS) open.shift();
    }
    if (left > 1e-6) shortOf.add(c);
    return { cost, short: left > 1e-6 ? left : 0, sources };
  };
  /** Foreign cash leaving: its PLN value (as set), its FIFO cost and sources; a missing part counts at its own value (no result on it). */
  const dispose = (
    t: TransactionItem,
    day: IsoDate,
    c: string,
    amount: number,
    what: string,
    proceeds: number,
    value: CurrencyDisposal["value"],
  ) => {
    const { cost, short, sources } = outflow(c, amount);
    const shortCost = amount > 0 ? (proceeds * short) / amount : 0;
    if (short)
      sources.push({
        date: null,
        what: "not found in the accounts: counted at its own value",
        amount: round2(short),
        cost: round2(shortCost),
        rate: round6(shortCost / short),
        rateDate: null,
      });
    const total = round2(cost + shortCost);
    currency.push({
      id: t.id,
      account: t.account,
      date: day,
      currency: c,
      amount: round2(amount),
      what,
      proceeds,
      value,
      sources,
      cost: total,
      result: round2(proceeds - total),
    });
  };
  for (const t of order) {
    const day = effDate(t);
    const inst = instOf(t.isin);
    // Currency held as an instrument (bought for PLN at the broker's rate): its units are the cash.
    if (inst?.type === "CURRENCY" && inst.currency !== "PLN" && (t.type === "BUY" || t.type === "SELL")) {
      const q = t.quantity ?? 0;
      const nbp = convert(q, inst.currency, day);
      if (t.type === "BUY") {
        if (t.currency === "PLN")
          inflow(inst.currency, q, round2(-t.amount + (t.fee ?? 0)), day, "bought for PLN", null);
        else inflow(inst.currency, q, nbp.pln, day, `bought for ${t.currency}`, nbp.rateDate);
      } else if (t.currency === "PLN")
        dispose(t, day, inst.currency, q, t.note ?? "sold", round2(t.amount), {
          rate: null,
          rateDate: null,
          received: { amount: round2(t.amount), currency: "PLN" },
        });
      else dispose(t, day, inst.currency, q, t.note ?? "sold", nbp.pln, { rate: nbp.rate, rateDate: nbp.rateDate });
      continue;
    }
    const effects: [string, number][] =
      t.type === "BUY"
        ? [[t.currency, t.amount - (t.fee ?? 0)]]
        : t.type === "EXCHANGE"
          ? [
              [t.currency, t.amount - (t.fee ?? 0)],
              [t.toCurrency ?? t.currency, t.toAmount ?? 0],
            ]
          : [[t.currency, t.amount]];
    // An exchange's value: what came in (PLN as received; another currency at NBP), the same for both sides.
    const toPln =
      t.type === "EXCHANGE" && t.toCurrency !== "PLN"
        ? convert(t.toAmount ?? 0, t.toCurrency ?? "PLN", day)
        : undefined;
    const exchangeValue = t.type === "EXCHANGE" ? (toPln ? toPln.pln : (t.toAmount ?? 0)) : 0;
    for (const [c, delta] of effects) {
      if (!c || c === "PLN" || Math.abs(delta) < EPS) continue;
      if (delta > 0) {
        if (t.type === "EXCHANGE" && t.currency === "PLN")
          inflow(c, delta, -t.amount + (t.fee ?? 0), day, inflowWhat(t), null);
        else if (t.type === "EXCHANGE") inflow(c, delta, exchangeValue, day, inflowWhat(t), toPln?.rateDate ?? null);
        else {
          const v = convert(delta, c, day);
          inflow(c, delta, v.pln, day, inflowWhat(t), v.rateDate);
        }
        continue;
      }
      const out = -delta;
      if (t.type === "WITHDRAWAL") {
        outflow(c, out); // to your own account elsewhere: the currency stays yours, nothing is realised
        continue;
      }
      const what =
        t.type === "EXCHANGE"
          ? `exchanged for ${t.toCurrency}`
          : t.type === "BUY"
            ? `paid for ${label(t.isin).code}`
            : t.type === "FEE"
              ? `fee${t.note ? ` (${t.note})` : ""}`
              : t.type === "TAX"
                ? "tax withheld"
                : t.type.toLowerCase();
      if (t.type === "EXCHANGE")
        dispose(t, day, c, out, what, round2(exchangeValue), {
          rate: toPln ? toPln.rate : null,
          rateDate: toPln?.rateDate ?? null,
          received: { amount: round2(t.toAmount ?? 0), currency: t.toCurrency ?? "PLN" },
        });
      else {
        const v = convert(out, c, day);
        dispose(t, day, c, out, what, v.pln, { rate: v.rate, rateDate: v.rateDate });
      }
    }
  }
  for (const c of shortOf)
    problems.push(
      `More ${c} left the accounts than came in (or came in before the first transaction): the cost of the missing part counts as its value, so it adds no result.`,
    );
  for (const m of missingRates) problems.push(`No NBP rate for ${m}: amounts in it are missing.`);

  // --- Per year.
  const yearOf = (d: IsoDate) => Number(d.slice(0, 4));
  const years = new Set([
    ...sales.map((s) => yearOf(s.settleDate)),
    ...income.map((i) => yearOf(i.date)),
    ...currency.map((c) => yearOf(c.date)),
  ]);
  const out: TaxYear[] = [...years]
    .sort((a, b) => b - a)
    .map((year) => {
      const ys = sales
        .filter((s) => yearOf(s.settleDate) === year)
        .sort((a, b) => b.settleDate.localeCompare(a.settleDate) || a.code.localeCompare(b.code));
      const yi = income
        .filter((i) => yearOf(i.date) === year)
        .sort((a, b) => b.date.localeCompare(a.date) || a.code.localeCompare(b.code));
      const yc = currency.filter((c) => yearOf(c.date) === year).sort((a, b) => b.date.localeCompare(a.date));
      const proceeds = round2(ys.reduce((s, x) => s + x.proceeds.pln, 0));
      const costs = round2(ys.reduce((s, x) => s + x.cost, 0));
      const net = round2(proceeds - costs);
      const base = net > 0 ? roundZl(net) : 0;
      const byCountry = new Map<
        string | null,
        { country: string | null; proceeds: number; costs: number; income: number }
      >();
      for (const s of ys) {
        const c = byCountry.get(s.country) ?? { country: s.country, proceeds: 0, costs: 0, income: 0 };
        c.proceeds += s.proceeds.pln;
        c.costs += s.cost;
        byCountry.set(s.country, c);
      }
      const abroad = yi.filter((i) => i.country !== "PL");
      const poland = yi.filter((i) => i.country === "PL");
      const abroadIncome = round2(abroad.reduce((s, i) => s + i.income, 0));
      const abroadTax = ceilGrosz(abroadIncome * TAX_RATE);
      const credit = round2(
        Math.min(
          abroadTax,
          abroad.reduce((s, i) => s + i.credit, 0),
        ),
      );
      const polandIncome = round2(poland.reduce((s, i) => s + i.income, 0));
      const cp = round2(yc.reduce((s, c) => s + c.proceeds, 0));
      const cc = round2(yc.reduce((s, c) => s + c.cost, 0));
      return {
        year,
        sales: ys,
        sectionC: {
          proceeds,
          costs,
          income: Math.max(0, net),
          loss: Math.max(0, -net),
          base,
          tax: roundZl(base * TAX_RATE),
        },
        countries: [...byCountry.values()]
          .map((c) => ({
            ...c,
            proceeds: round2(c.proceeds),
            costs: round2(c.costs),
            income: round2(c.proceeds - c.costs),
          }))
          .sort((a, b) => b.income - a.income),
        income: yi,
        sectionG: {
          abroad: { income: abroadIncome, tax: abroadTax, credit, due: ceilGrosz(abroadTax - credit) },
          poland: { income: polandIncome, tax: ceilGrosz(polandIncome * TAX_RATE) },
        },
        currency: yc,
        currencyTotals: { proceeds: cp, costs: cc, income: round2(cp - cc) },
      };
    });
  return { accounts, years: out, problems };
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
// Within a day: buys first, then income, sales and redemptions last.
const rank = (t: TransactionItem) =>
  t.type === "BUY" || t.type === "DEPOSIT" || t.type === "EXCHANGE"
    ? 0
    : t.type === "SELL" || t.type === "REDEMPTION" || t.type === "WRITE_OFF"
      ? 2
      : 1;
