// Hold or sell a bond (docs/ui.md, "Hold or sell"): is a bond worth more kept to maturity, or sold today with the
// money put into an alternative (by default the retail treasury bond on offer with the nearest term) until that day?
// What was paid doesn't matter, only what the bond still pays from today against what selling it brings today.
//
// Per position: the cash flows still to come (coupons, the nominal at maturity), each after tax, and the net amount a
// sale (or an early redemption) brings today. Future rates come from assumptions: a flat CPI (IZ, EDO, COI, ROD …), a
// flat WIBOR (floating corporates) and a flat NBP reference rate (ROR, DOR). Both sides grow at the alternative's
// after-tax yield to the bond's maturity; the difference there is the answer.

import { z } from "zod";
import { couponOf } from "../bonds/accrued.ts";
import { INTEREST_TAX, type InterestPeriod, isTaxFreeAccount } from "../bonds/couponPeriods.ts";
import { indexRatioAt, type ReferenceIndex } from "../bonds/izIndex.ts";
import { grosz, lotSeries, publishedRatePeriods, type RetailRatePeriod, valueRetailBond } from "../bonds/retail.ts";
import type { BondTerms } from "../bonds/terms.ts";
import { type BondFlow, irr, netOfTax, periodFlows, yearlyCouponFlows, yearsBetween } from "../bonds/yield.ts";
import { addDays, daysBetween, type IsoDate, shiftMonth } from "../dates.ts";
import type { HoldingSnapshot, InstrumentItem, TransactionItem } from "../db/items.ts";
import type { RetailKind, RetailTerms } from "../mf/retailRates.ts";
import { settlementDate } from "../settlement.ts";
import { retailLotsAt } from "../valuation/retailLots.ts";
import { EVEN_BAND, sortReview } from "./order.ts";

/** What the future rates are taken to be (annual fractions), and what the money from a sale would go into. */
export interface HoldSellAssumptions {
  /** CPI y/y, flat (IZ indexation, EDO/COI/ROS/ROD periods after the first). */
  cpi: number;
  /** WIBOR (3M/6M alike), flat: floating corporate bonds (WIBOR + margin). */
  wibor: number;
  /** NBP reference rate, flat: ROR and DOR (reference rate + margin). */
  nbpRate: number;
  /** "retail": the retail bond on offer with the nearest term; "rate": `altRate` (before tax). */
  alternative: "retail" | "rate";
  altRate?: number;
  /** A sale's commission as a fraction of its value, for every account; absent: each account's own, from its trades. */
  commission?: number;
  /** The rules of "buy more" (risk.ts); absent: `DEFAULT_RISK_RULES`. */
  corporateExtra?: number;
  maxIssuer?: number;
  maxBond?: number;
}

export const DEFAULT_ASSUMPTIONS: HoldSellAssumptions = {
  cpi: 0.025,
  wibor: 0.045,
  nbpRate: 0.04,
  alternative: "retail",
};

const rateField = z.number().min(-0.05).max(0.5);
/** The assumptions as sent by the app (PUT /hold-sell/assumptions). */
export const HoldSellAssumptionsInput = z.object({
  cpi: rateField,
  wibor: rateField,
  nbpRate: rateField,
  alternative: z.enum(["retail", "rate"]),
  altRate: rateField.optional(),
  commission: z.number().min(0).max(0.05).optional(),
  corporateExtra: z.number().min(0).max(0.2).optional(),
  maxIssuer: z.number().gt(0).max(1).optional(),
  maxBond: z.number().gt(0).max(1).optional(),
});

/** A broker's commission on bonds when an account has no trades with a fee to learn it from. */
export const DEFAULT_COMMISSION = 0.0019;

export interface HoldFlow {
  date: IsoDate;
  kind: "coupon" | "interest" | "redemption";
  /** Before tax, for the whole position (PLN). */
  amount: number;
  tax: number;
  /** The amount came from an assumption (a projected rate or index), not a known one. */
  projected?: boolean;
}

export interface SellNow {
  /** What the position is worth today (price + accrued interest; retail: nominal + interest). */
  value: number;
  commission: number;
  /** Retail bonds: the Ministry's early-redemption fee. */
  fee: number;
  tax: number;
  net: number;
}

export interface Alternative {
  label: string;
  /** The retail series, when the alternative is one. */
  series?: string;
  /** After tax (none in IKE/IKZE), annual. */
  yield: number;
}

export interface HoldSellRow {
  account: string;
  isin: string;
  code: string;
  name: string;
  type: InstrumentItem["type"];
  quantity: number;
  maturity: IsoDate;
  years: number;
  taxFree: boolean;
  /** The commission rate used for a sale. */
  commissionRate: number;
  sellNow: SellNow;
  flows: HoldFlow[];
  /** Annual yield of giving up `sellNow.net` today for the flows (after tax). */
  yieldIfHeld: number;
  alternative: Alternative;
  /** Both sides at maturity, growing at the alternative's yield: kept (flows reinvested) vs sold today. */
  holdAtMaturity: number;
  sellAtMaturity: number;
  /** holdAtMaturity − sellAtMaturity: above 0 keeping pays more. */
  difference: number;
  verdict: "HOLD" | "SELL" | "EVEN";
  /** What the result rests on: the assumptions that were used. */
  notes: string[];
}

export interface HoldSellSkipped {
  account: string;
  isin: string;
  code: string;
  reason: string;
}

export interface HoldSellInput {
  today: IsoDate;
  holdings: HoldingSnapshot[];
  instruments: ReadonlyMap<string, InstrumentItem>;
  transactions: TransactionItem[];
  /** Corporate bonds' interest periods. */
  couponPeriods: ReadonlyMap<string, InterestPeriod[]>;
  referenceIndex: ReferenceIndex;
  /** Retail series on sale today (the alternative). */
  offers: RetailTerms[];
  assumptions: HoldSellAssumptions;
}

export const BOND_TYPES: ReadonlySet<string> = new Set(["BOND_LISTED", "BOND_CORPORATE", "BOND_RETAIL", "BOND_IBKR"]);
const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
const pct = (x: number) => `${(x * 100).toFixed(2).replace(".", ",")}%`;

// --- retail bonds -----------------------------------------------------------------------------------

/** Retail series offered to everyone, with their terms in months: the alternatives (ROS, ROD: families on 800+ only; OTS isn't in the Ministry file). */
export const RETAIL_OFFER_TERMS: { kind: RetailKind; months: number }[] = [
  { kind: "ROR", months: 12 },
  { kind: "DOR", months: 24 },
  { kind: "TOS", months: 36 },
  { kind: "COI", months: 48 },
  { kind: "EDO", months: 120 },
];

/** The series code sold in `month` ("YYYY-MM"): the kind and its maturity month, e.g. EDO1036 in 2026-10. */
export function offerSeriesCode(kind: RetailKind, months: number, month: string): string {
  const m = shiftMonth(month, months);
  return `${kind}${m.slice(5, 7)}${m.slice(2, 4)}`;
}

/**
 * The Ministry's fee for redeeming one bond early (PLN). Raised for series sold from September 2024 (TOS 0,70 → 1,
 * COI 0,70 → 2, EDO 2 → 3). TOS, EDO, ROS and ROD never take more than the interest earned; ROR, DOR and COI only in
 * their first interest period.
 */
export function earlyRedemptionFee(
  kind: RetailKind,
  saleStart: IsoDate,
  interest: number,
  firstPeriod: boolean,
): number {
  const raised = saleStart >= "2024-09-01";
  const fee: Record<RetailKind, number> = {
    ROR: 0.5,
    DOR: 0.7,
    TOS: raised ? 1 : 0.7,
    COI: raised ? 2 : 0.7,
    EDO: raised ? 3 : 2,
    ROS: raised ? 1 : 0.7,
    ROD: raised ? 3 : 2,
  };
  const capped = kind === "TOS" || kind === "EDO" || kind === "ROS" || kind === "ROD" || firstPeriod;
  return capped ? Math.min(fee[kind], Math.max(0, interest)) : fee[kind];
}

/** A series' periods with the published rates, and an assumed rate for those not published yet. */
function projectedPeriods(
  terms: RetailTerms,
  valueDate: IsoDate,
  a: HoldSellAssumptions,
): { periods: RetailRatePeriod[]; projected: Set<RetailRatePeriod> } {
  const series = lotSeries(terms, valueDate);
  const projected = new Set<RetailRatePeriod>();
  const periods = publishedRatePeriods(series, terms.rates).map((p) => {
    if (p.basis !== "unknown") return p;
    const margin = terms.margin ?? 0;
    const rate =
      terms.kind === "ROR" || terms.kind === "DOR"
        ? a.nbpRate + margin
        : terms.margin === undefined
          ? (terms.rates[0] ?? p.rate)
          : Math.max(a.cpi, 0) + margin;
    const q = { ...p, rate };
    projected.add(q);
    return q;
  });
  return { periods, projected };
}

interface PerBond {
  flows: BondFlow[];
  sell: { value: number; fee: number; taxBase: number };
  maturity: IsoDate;
}

/** One retail bond bought on `valueDate`: what it still pays from `today`, and what redeeming it today brings. */
function retailBond(
  terms: RetailTerms,
  valueDate: IsoDate,
  today: IsoDate,
  a: HoldSellAssumptions,
  redeemOn?: IsoDate,
): PerBond {
  const series = lotSeries(terms, valueDate);
  const { periods, projected } = projectedPeriods(terms, valueDate, a);
  const months = series.periodMonths ?? 12;
  const flows: PerBond["flows"] = [];
  const end = redeemOn && redeemOn < series.maturity ? redeemOn : series.maturity;
  if (series.capitalises) {
    const v = valueRetailBond(series, periods, end);
    flows.push({
      date: end,
      kind: "redemption",
      perBond: v.value,
      taxBase: v.value - 100,
      projected: periods.some((p) => projected.has(p) && p.start < end),
    });
  } else {
    for (const p of periods) {
      if (p.end <= today || p.end > end) continue;
      const interest = grosz(100 * p.rate * (months / 12));
      flows.push({
        date: p.end,
        kind: "interest",
        perBond: interest,
        taxBase: interest,
        ...(projected.has(p) ? { projected: true } : {}),
      });
    }
    if (end < series.maturity) {
      const v = valueRetailBond(series, periods, end);
      flows.push({ date: end, kind: "interest", perBond: v.accrued, taxBase: v.accrued });
    }
    flows.push({ date: end, kind: "redemption", perBond: 100, taxBase: 0 });
  }
  // Redeemed before maturity (today, or at `redeemOn`): the fee comes off the last flow.
  const sell = valueRetailBond(series, periods, today);
  const interestNow = sell.value - 100;
  const firstPeriod = periods[0] ? today < periods[0].end : true;
  const fee = earlyRedemptionFee(terms.kind, terms.saleStart, interestNow, firstPeriod);
  if (end < series.maturity) {
    const at = valueRetailBond(series, periods, end);
    const feeThen = earlyRedemptionFee(
      terms.kind,
      terms.saleStart,
      at.value - 100,
      periods[0] ? end < periods[0].end : true,
    );
    const last = flows.at(-1)!;
    last.perBond -= feeThen;
    if (series.capitalises) last.taxBase -= feeThen;
    else flows.at(-2)!.taxBase = Math.max(0, flows.at(-2)!.taxBase - feeThen);
  }
  return {
    flows,
    sell: { value: sell.value, fee, taxBase: Math.max(0, interestNow - fee) },
    maturity: series.maturity,
  };
}

/**
 * The annual after-tax yield of the alternative over `years` (from today): one bond of the series bought today, held
 * to its maturity (then the same again) or redeemed early at the horizon, with its fee.
 */
export function retailOfferYield(
  terms: RetailTerms,
  today: IsoDate,
  horizon: IsoDate,
  taxFree: boolean,
  a: HoldSellAssumptions,
): number {
  const b = retailBond(terms, today, today, a, horizon);
  const tax = taxFree ? 0 : INTEREST_TAX;
  const flows = b.flows.map((f) => ({
    t: yearsBetween(today, f.date),
    amount: f.perBond - Math.max(0, f.taxBase) * tax,
  }));
  return irr(100, flows);
}

// --- listed treasury, corporate and IBKR bonds -----------------------------------------------------------

/** The reference index carried on past its last month at the assumed CPI (for IZ coupons and redemption). */
export function extendReferenceIndex(index: ReferenceIndex, to: IsoDate, cpi: number): ReferenceIndex {
  const months = [...index.keys()].sort();
  const last = months.at(-1);
  if (!last) return index;
  const out = new Map(index);
  const monthly = (1 + cpi) ** (1 / 12);
  let w = index.get(last)!;
  for (let m = shiftMonth(last, 1); m <= to.slice(0, 7); m = shiftMonth(m, 1)) {
    w *= monthly;
    out.set(m, Math.round(w * 1e5) / 1e5);
  }
  return out;
}

function listedBond(
  terms: BondTerms,
  today: IsoDate,
  index: ReferenceIndex,
  a: HoldSellAssumptions,
  settle: IsoDate = settlementDate(today),
): { flows: PerBond["flows"]; maturity: IsoDate } | string {
  const known = [...index.keys()].sort().at(-1);
  const ext =
    terms.couponType === "INDEXED"
      ? extendReferenceIndex(index, shiftMonth(terms.maturity.slice(0, 7), 3) + "-01", a.cpi)
      : index;
  const flows: PerBond["flows"] = [];
  for (const p of terms.periods) {
    if (p.end <= settle) continue;
    const c = couponOf(terms, p, { referenceIndex: ext });
    if (c.problem) return `no coupon for the period from ${p.start} (${c.problem})`;
    // IZ: the index of a period's end rests on CPI 2–3 months before it; past the last published month it's assumed.
    const projected = terms.couponType === "INDEXED" && !!known && shiftMonth(p.end.slice(0, 7), -2) > known;
    flows.push({
      date: p.paymentDate,
      kind: "coupon",
      perBond: c.accruedInterest,
      taxBase: c.accruedInterest,
      ...(projected ? { projected } : {}),
    });
  }
  let nominal = terms.nominal;
  if (terms.couponType === "INDEXED" && terms.baseRef !== undefined) {
    const ratio = indexRatioAt(ext, terms.baseRef, terms.maturity);
    if (ratio !== undefined) nominal = Math.max(terms.nominal, round(terms.nominal * ratio));
  }
  flows.push({
    date: terms.maturity,
    kind: "redemption",
    perBond: nominal,
    taxBase: 0,
    ...(terms.couponType === "INDEXED" ? { projected: true } : {}),
  });
  return { flows, maturity: terms.maturity };
}

/** The margin over WIBOR in a floating bond's name ("Kruk S.A. (WIBOR 3M + 3.3%)"), as a fraction. */
export function wiborMargin(name: string): number | undefined {
  const m = /WIBOR\s*\d+M\s*\+\s*(\d+(?:[.,]\d+)?)\s*%/i.exec(name);
  return m ? Number(m[1]!.replace(",", ".")) / 100 : undefined;
}

function corporateBond(
  inst: InstrumentItem,
  periods: InterestPeriod[],
  today: IsoDate,
  a: HoldSellAssumptions,
  settle: IsoDate = settlementDate(today),
): { flows: PerBond["flows"]; maturity: IsoDate; floating: boolean } | string {
  if (!inst.nominal) return "no nominal";
  const margin = wiborMargin(inst.name);
  const lastRate = [...periods]
    .sort((x, y) => x.start.localeCompare(y.start))
    .reverse()
    .find((p) => p.rate !== undefined)?.rate;
  const projected = periodFlows(inst.nominal, periods, settle, () =>
    margin !== undefined ? a.wibor + margin : lastRate,
  );
  return typeof projected === "string" ? projected : { ...projected, floating: margin !== undefined };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** An IBKR bond's coupon and maturity from its name ("DE Govt 0.0 Nov15'27"), or the maturity from its price path. */
export function ibkrTerms(
  inst: Pick<InstrumentItem, "name" | "pricePath">,
): { coupon: number; maturity: IsoDate } | undefined {
  const m = /(\d+(?:\.\d+)?)\s+([A-Z][a-z]{2})(\d{1,2})'(\d{2})/.exec(inst.name);
  const fromName =
    m && MONTHS.includes(m[2]!)
      ? `20${m[4]}-${String(MONTHS.indexOf(m[2]!) + 1).padStart(2, "0")}-${m[3]!.padStart(2, "0")}`
      : undefined;
  const fromPath = inst.pricePath?.filter((p) => p.price === 100).at(-1)?.date;
  const maturity = fromName ?? fromPath;
  return maturity ? { coupon: m ? Number(m[1]) / 100 : 0, maturity } : undefined;
}

function ibkrBond(inst: InstrumentItem, today: IsoDate): { flows: PerBond["flows"]; maturity: IsoDate } | string {
  const t = ibkrTerms(inst);
  if (!t) return "maturity unknown";
  // Yearly coupons on the maturity's day.
  return { flows: yearlyCouponFlows(inst.nominal ?? 1000, t.coupon, t.maturity, today), maturity: t.maturity };
}

/**
 * What one bond held today still pays, from `today` on: the comparison's flows, but with the coupons whose period has
 * just ended and whose payment is still due (a sale today wouldn't bring them, the holder gets them). Retail bonds: of
 * a lot earning interest from `valueDate`. In the bond's currency; the reason instead when it can't be projected.
 */
export function heldBondFlows(
  inst: InstrumentItem,
  input: Pick<HoldSellInput, "today" | "couponPeriods" | "referenceIndex" | "assumptions">,
  valueDate?: IsoDate,
): BondFlow[] | string {
  const { today, assumptions: a } = input;
  const settle = addDays(today, -UNPAID_COUPON_DAYS);
  const per =
    inst.type === "BOND_RETAIL"
      ? inst.retail
        ? retailBond(inst.retail, valueDate ?? today, today, a)
        : "no terms (Ministry file)"
      : inst.type === "BOND_LISTED" && inst.terms
        ? listedBond(inst.terms, today, input.referenceIndex, a, settle)
        : inst.type === "BOND_CORPORATE"
          ? corporateBond(inst, input.couponPeriods.get(inst.isin) ?? [], today, a, settle)
          : inst.type === "BOND_IBKR"
            ? ibkrBond(inst, today)
            : "no terms";
  return typeof per === "string" ? per : per.flows.filter((f) => f.date >= today);
}
/** A coupon is paid within this many days of its period's end (weekends, holidays, the terms' payment day). */
const UNPAID_COUPON_DAYS = 45;

// --- the comparison -------------------------------------------------------------------------------------

/** An account's commission on bond trades: the median fee / amount of its bond trades with a fee, else the default. */
export function commissionRate(
  transactions: TransactionItem[],
  account: string,
  bondIsins: ReadonlySet<string>,
): number {
  const rates = transactions
    .filter(
      (t) =>
        t.account === account &&
        (t.type === "BUY" || t.type === "SELL") &&
        t.isin &&
        bondIsins.has(t.isin) &&
        t.fee &&
        t.amount,
    )
    .map((t) => t.fee! / Math.abs(t.amount))
    .sort((a, b) => a - b);
  return rates.length ? Math.round(rates[Math.floor(rates.length / 2)]! * 1e5) / 1e5 : DEFAULT_COMMISSION;
}

/** How far back `retailOffers` looks for a kind's newest series when this month's isn't in the Ministry file. */
export const RETAIL_OFFER_LOOKBACK_MONTHS = 12;

/**
 * The retail series on sale on `day` (the alternatives): each kind's series of this month, or the newest one in the
 * Ministry file when this month's isn't there yet (the monthly job brings it a few days into the month; an older file,
 * such as the tests' fixture, keeps its last month's series), at most a year back. `getSeries`: a series' terms by code.
 */
export async function retailOffers(
  day: IsoDate,
  getSeries: (code: string) => Promise<RetailTerms | undefined>,
): Promise<RetailTerms[]> {
  const month = day.slice(0, 7);
  const found = await Promise.all(
    RETAIL_OFFER_TERMS.map(async ({ kind, months }) => {
      for (let back = 0; back <= RETAIL_OFFER_LOOKBACK_MONTHS; back++) {
        const m = shiftMonth(month, -back);
        const s = await getSeries(offerSeriesCode(kind, months, m));
        if (s) return s;
      }
      return undefined;
    }),
  );
  return found.filter((t): t is RetailTerms => !!t);
}

/** The NBP reference rate the ROR on offer implies (it pays the rate + its margin from its second month), if known. */
export function nbpRateFromOffers(offers: RetailTerms[]): number | undefined {
  const ror = offers.find((o) => o.kind === "ROR");
  return ror?.rates[1] != null ? ror.rates[1] - (ror.margin ?? 0) : undefined;
}

/** The retail series on offer with the term nearest to `years`. */
export function nearestOffer(offers: RetailTerms[], years: number): RetailTerms | undefined {
  return [...offers].sort(
    (a, b) => Math.abs(a.termMonths / 12 - years) - Math.abs(b.termMonths / 12 - years) || a.termMonths - b.termMonths,
  )[0];
}

/** Every bond position: kept to maturity vs sold today, with the flows and the assumptions behind the result. */
export function holdOrSell(input: HoldSellInput): { rows: HoldSellRow[]; skipped: HoldSellSkipped[] } {
  const { today, assumptions: a } = input;
  const rows: HoldSellRow[] = [];
  const skipped: HoldSellSkipped[] = [];
  const bondIsins = new Set([...input.instruments.values()].filter((i) => BOND_TYPES.has(i.type)).map((i) => i.isin));

  for (const h of input.holdings) {
    if (!BOND_TYPES.has(h.type) || h.quantity <= 0) continue;
    const inst = input.instruments.get(h.isin);
    const skip = (reason: string) => skipped.push({ account: h.account, isin: h.isin, code: h.code, reason });
    if (!inst) {
      skip("unknown instrument");
      continue;
    }
    const taxFree = isTaxFreeAccount(h.account);
    const tax = taxFree ? 0 : INTEREST_TAX;
    const notes: string[] = [];
    const commission = a.commission ?? commissionRate(input.transactions, h.account, bondIsins);
    let flows: HoldFlow[];
    let sellNow: SellNow;
    let maturity: IsoDate;

    if (h.type === "BOND_RETAIL") {
      if (!inst.retail) {
        skip("no terms (Ministry file)");
        continue;
      }
      const lots = retailLotsAt(
        input.transactions.filter((t) => t.account === h.account && t.isin === h.isin),
        today,
      );
      const byDate = new Map<string, HoldFlow>();
      let value = 0;
      let fee = 0;
      let taxNow = 0;
      maturity = today;
      for (const lot of lots) {
        const b = retailBond(inst.retail, lot.valueDate, today, a);
        if (b.maturity > maturity) maturity = b.maturity;
        for (const f of b.flows) {
          const key = `${f.date}#${f.kind}`;
          const was = byDate.get(key) ?? { date: f.date, kind: f.kind, amount: 0, tax: 0 };
          was.amount += f.perBond * lot.quantity;
          was.tax += Math.max(0, f.taxBase) * tax * lot.quantity;
          if (f.projected) was.projected = true;
          byDate.set(key, was);
        }
        value += b.sell.value * lot.quantity;
        fee += b.sell.fee * lot.quantity;
        taxNow += b.sell.taxBase * tax * lot.quantity;
      }
      flows = [...byDate.values()].sort((x, y) => x.date.localeCompare(y.date) || (x.kind === "redemption" ? 1 : -1));
      sellNow = {
        value: round(value),
        commission: 0,
        fee: round(fee),
        tax: round(taxNow),
        net: round(value - fee - taxNow),
      };
      notes.push("sold = redeemed early at the Ministry: nominal + interest − its fee");
      if (flows.some((f) => f.projected))
        notes.push(
          inst.retail.kind === "ROR" || inst.retail.kind === "DOR"
            ? `later rates: NBP rate ${pct(a.nbpRate)} + margin`
            : `later rates: CPI ${pct(a.cpi)} + margin`,
        );
    } else {
      const per =
        h.type === "BOND_LISTED" && inst.terms
          ? listedBond(inst.terms, today, input.referenceIndex, a)
          : h.type === "BOND_CORPORATE"
            ? corporateBond(inst, input.couponPeriods.get(h.isin) ?? [], today, a)
            : h.type === "BOND_IBKR"
              ? ibkrBond(inst, today)
              : "no terms";
      if (typeof per === "string") {
        skip(per);
        continue;
      }
      if (h.value === null) {
        skip("no price today");
        continue;
      }
      // IBKR bonds in their currency: at today's rate throughout.
      const fx = h.type === "BOND_IBKR" ? (h.fx?.rate ?? 1) : 1;
      maturity = per.maturity;
      flows = per.flows.map((f) => ({
        date: f.date,
        kind: f.kind,
        amount: round(f.perBond * h.quantity * fx),
        tax: round(f.taxBase * h.quantity * fx * tax),
        ...(f.projected ? { projected: true } : {}),
      }));
      // The gain over cost is taxed at maturity (the redemption) when kept, today when sold.
      const redemption = flows.at(-1)!;
      redemption.tax = round(Math.max(0, redemption.amount - h.cost) * tax);
      const c = round(h.value * commission);
      const taxNow = round(Math.max(0, h.value - c - h.cost) * tax);
      sellNow = { value: h.value, commission: c, fee: 0, tax: taxNow, net: round(h.value - c - taxNow) };
      notes.push(
        `sale: ${pct(commission)} commission${a.commission === undefined ? " (the account's, from its trades)" : ""}`,
      );
      if (h.type === "BOND_LISTED" && inst.terms?.couponType === "INDEXED")
        notes.push(`IZ indexation at CPI ${pct(a.cpi)} from the last published month`);
      if ("floating" in per && per.floating && flows.some((f) => f.projected))
        notes.push(`coupons not set yet: WIBOR ${pct(a.wibor)} + margin`);
      else if (flows.some((f) => f.projected) && h.type === "BOND_CORPORATE")
        notes.push("coupons not set yet: the last known rate");
      if (h.type === "BOND_IBKR")
        notes.push(
          `in ${h.currency} at today's rate (${h.fx?.rate ?? "?"}); against an alternative in PLN the exchange rate's moves aren't counted`,
        );
    }
    if (maturity <= today || flows.length === 0) {
      skip("matured");
      continue;
    }
    if (!taxFree) notes.push("tax 19% on interest and on the gain over cost");
    else notes.push("no tax (IKE/IKZE)");

    const years = yearsBetween(today, maturity);
    let alternative: Alternative;
    if (a.alternative === "rate" || input.offers.length === 0) {
      const r = (a.altRate ?? a.nbpRate) * (1 - tax);
      alternative = {
        label: `${pct(a.altRate ?? a.nbpRate)} a year${taxFree ? "" : " before tax"}`,
        yield: round(r, 6),
      };
      if (a.alternative === "retail") notes.push("no retail bond on offer found: the rate instead");
    } else {
      const offer = nearestOffer(input.offers, years)!;
      alternative = {
        label: `${offer.series} (retail, ${offer.termMonths >= 12 ? `${offer.termMonths / 12} y` : `${offer.termMonths} m`})`,
        series: offer.series,
        yield: retailOfferYield(offer, today, maturity, taxFree, a),
      };
    }

    const net = flows.map((f) => ({ t: yearsBetween(today, f.date), amount: f.amount - f.tax }));
    const yieldIfHeld = irr(sellNow.net, net);
    const grow = (amount: number, t: number) => amount * (1 + alternative.yield) ** (years - t);
    const holdAtMaturity = round(net.reduce((s, f) => s + grow(f.amount, f.t), 0));
    const sellAtMaturity = round(grow(sellNow.net, 0));
    const difference = round(holdAtMaturity - sellAtMaturity);
    const verdict = Math.abs(yieldIfHeld - alternative.yield) < EVEN_BAND ? "EVEN" : difference > 0 ? "HOLD" : "SELL";
    rows.push({
      account: h.account,
      isin: h.isin,
      code: h.code,
      name: h.name,
      type: h.type,
      quantity: h.quantity,
      maturity,
      years: round(years, 2),
      taxFree,
      commissionRate: h.type === "BOND_RETAIL" ? 0 : commission,
      sellNow,
      flows: flows.map((f) => ({ ...f, amount: round(f.amount), tax: round(f.tax) })),
      yieldIfHeld,
      alternative,
      holdAtMaturity,
      sellAtMaturity,
      difference,
      verdict,
      notes,
    });
  }
  return { rows: rows.sort((x, y) => x.difference - y.difference), skipped };
}

// --- buy more ------------------------------------------------------------------------------------------

/**
 * "Buy more?" for a bond position held (docs/ui.md, "Hold or sell", Buy more): what one more bond bought today at its
 * last price would yield to maturity, before and after tax, after inflation, over the retail bond on offer for a
 * similar term, and how much it reacts to interest rates. Retail series can't be bought again: their row is the
 * series of the same kind on offer today.
 */
export interface BuyMoreRow {
  account: string;
  isin: string;
  code: string;
  name: string;
  type: InstrumentItem["type"];
  maturity: IsoDate;
  years: number;
  taxFree: boolean;
  /** What one more bond costs: last price + accrued interest (retail: 100 zł), the commission on top, in the bond's currency; `accrued`: the interest part. */
  price: { perBond: number; accrued: number; commission: number; date: IsoDate | null; currency: string };
  /** What one bond pays until maturity, its tax (per bond, in the bond's currency); projected = from the assumptions. */
  flows: { date: IsoDate; kind: HoldFlow["kind"]; amount: number; tax: number; projected?: boolean }[];
  /** Retail: the series on offer that "buying more" means. */
  offerSeries?: string;
  /** Yield to maturity before tax (null for retail rows: the after-tax figure is the one that matters there). */
  grossYield: number | null;
  /** After tax (none in IKE/IKZE): the figure to compare. */
  netYield: number;
  /** (1 + netYield) / (1 + CPI assumed) − 1. */
  realYield: number;
  /** The retail bond on offer for the nearest term, after tax (none for a retail row: it is one). */
  alternative: Alternative | null;
  /** netYield − the alternative's yield. */
  spread: number | null;
  /** Modified duration (years): the price moves about −duration % per +1 pp of yield. Fixed-rate bonds only. */
  duration: number | null;
  /** This instrument's share of the portfolio (positions + cash), all accounts together. */
  weight: number | null;
  notes: string[];
}

/** Modified duration of `flows` (gross, per bond) priced at `price` and yielding `y` a year. */
function modifiedDuration(price: number, flows: { t: number; amount: number }[], y: number): number {
  const weighted = flows.reduce((s, f) => s + (f.t * f.amount) / (1 + y) ** f.t, 0);
  return weighted / price / (1 + y);
}

export function buyMore(input: HoldSellInput & { portfolioValue?: number }): BuyMoreRow[] {
  const { today, assumptions: a } = input;
  const rows: BuyMoreRow[] = [];
  const bondIsins = new Set([...input.instruments.values()].filter((i) => BOND_TYPES.has(i.type)).map((i) => i.isin));
  const valueByIsin = new Map<string, number>();
  for (const h of input.holdings)
    if (h.value !== null) valueByIsin.set(h.isin, (valueByIsin.get(h.isin) ?? 0) + h.value);
  const weightOf = (isin: string) =>
    input.portfolioValue ? round((valueByIsin.get(isin) ?? 0) / input.portfolioValue, 4) : null;
  const real = (y: number) => round((1 + y) / (1 + a.cpi) - 1, 6);
  // Retail: one row per account and kind (buying more = the series on offer), weighed with all series of that kind.
  const retailKindOf = (isin: string) => input.instruments.get(isin)?.retail?.kind;
  const kindValue = new Map<string, number>();
  for (const h of input.holdings) {
    const k = h.type === "BOND_RETAIL" ? retailKindOf(h.isin) : undefined;
    if (k && h.value !== null) kindValue.set(k, (kindValue.get(k) ?? 0) + h.value);
  }
  const retailDone = new Set<string>();

  for (const h of input.holdings) {
    if (!BOND_TYPES.has(h.type) || h.quantity <= 0) continue;
    const inst = input.instruments.get(h.isin);
    if (!inst) continue;
    const taxFree = isTaxFreeAccount(h.account);
    const tax = taxFree ? 0 : INTEREST_TAX;
    const base = {
      account: h.account,
      isin: h.isin,
      code: h.code,
      name: h.name,
      type: h.type,
      taxFree,
      weight: weightOf(h.isin),
    };

    if (h.type === "BOND_RETAIL") {
      const kind = inst.retail?.kind;
      const offer = kind && input.offers.find((o) => o.kind === kind);
      if (!offer || retailDone.has(`${h.account}|${offer.series}`)) continue;
      retailDone.add(`${h.account}|${offer.series}`);
      const months = offer.termMonths;
      const maturity = lotSeries(offer, today).maturity;
      const netYield = retailOfferYield(offer, today, maturity, taxFree, a);
      const flows = retailBond(offer, today, today, a).flows.map((f) => ({
        date: f.date,
        kind: f.kind,
        amount: round(f.perBond),
        tax: round(Math.max(0, f.taxBase) * tax),
        ...(f.projected ? { projected: true } : {}),
      }));
      rows.push({
        ...base,
        code: offer.series,
        name: `${kind} on offer (you hold ${kind} series)`,
        weight: input.portfolioValue ? round((kindValue.get(kind) ?? 0) / input.portfolioValue, 4) : null,
        maturity,
        years: round(yearsBetween(today, maturity), 2),
        price: { perBond: 100, accrued: 0, commission: 0, date: today, currency: "PLN" },
        flows,
        offerSeries: offer.series,
        grossYield: null,
        netYield,
        realYield: real(netYield),
        alternative: null,
        spread: null,
        duration: null,
        notes: [
          `the series on offer now (${months >= 12 ? `${months / 12} y` : `${months} m`}), 100 zł a bond, held to maturity`,
          offer.margin !== undefined ? `later rates: CPI ${pct(a.cpi)} + margin` : "fixed rate",
        ],
      });
      continue;
    }

    const per =
      h.type === "BOND_LISTED" && inst.terms
        ? listedBond(inst.terms, today, input.referenceIndex, a)
        : h.type === "BOND_CORPORATE"
          ? corporateBond(inst, input.couponPeriods.get(h.isin) ?? [], today, a)
          : h.type === "BOND_IBKR"
            ? ibkrBond(inst, today)
            : "no terms";
    if (typeof per === "string" || h.valuePerUnit === null || per.maturity <= today || per.flows.length === 0) continue;
    const commission = a.commission ?? commissionRate(input.transactions, h.account, bondIsins);
    const notes: string[] = [];
    // The value per unit is in PLN; IBKR bonds pay in their currency, so their price goes back to it at the same rate.
    const fx = h.type === "BOND_IBKR" ? (h.fx?.rate ?? 1) : 1;
    const perBond = h.valuePerUnit / fx;
    const accrued = (h.accruedInterest ?? 0) / (h.type === "BOND_IBKR" ? fx : 1);
    const c = perBond * commission;
    const cost = perBond + c;
    const flows = per.flows.map((f) => ({
      t: yearsBetween(today, f.date),
      date: f.date,
      kind: f.kind,
      projected: !!f.projected,
      gross: f.perBond,
      net: netOfTax(f, cost, tax),
    }));
    const grossYield = irr(
      cost,
      flows.map((f) => ({ t: f.t, amount: f.gross })),
    );
    const netYield = irr(
      cost,
      flows.map((f) => ({ t: f.t, amount: f.net })),
    );
    const years = yearsBetween(today, per.maturity);
    const offer = nearestOffer(input.offers, years);
    const alternative: Alternative | null = offer
      ? {
          label: `${offer.series} (retail, ${offer.termMonths >= 12 ? `${offer.termMonths / 12} y` : `${offer.termMonths} m`})`,
          series: offer.series,
          yield: retailOfferYield(offer, today, per.maturity, taxFree, a),
        }
      : null;
    const floating = "floating" in per && per.floating;
    const fixed =
      (h.type === "BOND_LISTED" && inst.terms?.couponType === "FIXED") ||
      (h.type === "BOND_CORPORATE" && !floating) ||
      h.type === "BOND_IBKR";
    notes.push(
      `at the last price${h.priceDate ? ` (${h.priceDate})` : ""} + accrued interest; the ask can be higher, above all on Catalyst`,
    );
    notes.push(
      `purchase: ${pct(commission)} commission${a.commission === undefined ? " (the account's, from its trades)" : ""}`,
    );
    notes.push(
      taxFree
        ? "no tax (IKE/IKZE)"
        : "tax 19% on coupons (the first in full: the accrued interest paid counts only as cost) and on the gain over the price paid",
    );
    if (h.type === "BOND_LISTED" && inst.terms?.couponType === "INDEXED")
      notes.push(`IZ indexation at CPI ${pct(a.cpi)}: the real yield is the steadier figure`);
    if (floating)
      notes.push(`coupons not set yet: WIBOR ${pct(a.wibor)} + margin; the margin over WIBOR is the steadier figure`);
    if (h.type === "BOND_CORPORATE")
      notes.push("a corporate bond's yield is what's promised; the spread is the pay for the issuer's risk");
    if (h.type === "BOND_IBKR") notes.push(`in ${h.currency}: the exchange rate's moves aren't counted`);
    rows.push({
      ...base,
      maturity: per.maturity,
      years: round(years, 2),
      price: {
        perBond: round(perBond, 4),
        accrued: round(accrued, 4),
        commission: round(c, 4),
        date: h.priceDate,
        currency: h.type === "BOND_IBKR" ? h.currency : "PLN",
      },
      flows: flows.map((f) => ({
        date: f.date,
        kind: f.kind,
        amount: round(f.gross),
        tax: round(f.gross - f.net),
        ...(f.projected ? { projected: true } : {}),
      })),
      grossYield,
      netYield,
      realYield: real(netYield),
      alternative,
      spread: alternative ? round(netYield - alternative.yield, 6) : null,
      duration: fixed
        ? round(
            modifiedDuration(
              cost,
              flows.map((f) => ({ t: f.t, amount: f.gross })),
              grossYield,
            ),
            2,
          )
        : null,
      notes,
    });
  }
  // The best after-tax yield first.
  return rows.sort((x, y) => y.netYield - x.netYield);
}

// --- buy, hold or sell: both halves together ---------------------------------------------------------------

/** One verdict per bond position: buy more, hold, sell, or (under three months left) none. */
export type Decision = "BUY" | "HOLD" | "SELL" | "MATURES";

/** Under this many days to maturity no yield is compared (a few weeks' yield, annualised, says nothing). */
export const MATURES_SOON_DAYS = 90;

/**
 * A bond position in "Buy, hold or sell" (docs/ui.md): kept to maturity against sold today (`held`, from what a sale
 * brings) and one more bought today (`bought`, from what a purchase costs), both against the same alternative.
 */
export interface ReviewRow {
  account: string;
  isin: string;
  code: string;
  name: string;
  type: InstrumentItem["type"];
  maturity: IsoDate;
  years: number;
  held: HoldSellRow;
  /** Listed, corporate and IBKR bonds: this bond; retail: the series of the same kind on offer (another bond). */
  bought: BuyMoreRow | null;
  /** `bought.netYield` − the alternative's yield (listed, corporate and IBKR bonds). */
  boughtSpread: number | null;
  decision: Decision;
}

/**
 * Hold or sell and buy more, one row per position: "sell" when keeping it yields clearly less than the alternative,
 * "buy more" when one more bought today yields clearly more (not for retail bonds: the series on offer is another
 * bond), "hold" in between (keeping pays, but not enough to buy more: selling and buying back costs two commissions),
 * "matures soon" under three months left. Within 0,2% a year of the alternative counts as neither side. Sells first,
 * then buys, then holds.
 */
export function buyHoldOrSell(input: HoldSellInput & { portfolioValue?: number }): {
  rows: ReviewRow[];
  skipped: HoldSellSkipped[];
} {
  const { rows: held, skipped } = holdOrSell(input);
  const bought = buyMore(input);
  const rows = held.map((h): ReviewRow => {
    const kind = h.type === "BOND_RETAIL" ? input.instruments.get(h.isin)?.retail?.kind : undefined;
    const b = kind
      ? (bought.find((r) => r.type === "BOND_RETAIL" && r.account === h.account && r.offerSeries?.startsWith(kind)) ??
        null)
      : (bought.find((r) => r.account === h.account && r.isin === h.isin) ?? null);
    const alt = h.alternative.yield;
    const boughtSpread = b && !kind ? round(b.netYield - alt, 6) : null;
    const days = daysBetween(input.today, h.maturity);
    const decision: Decision =
      days < MATURES_SOON_DAYS
        ? "MATURES"
        : h.yieldIfHeld < alt - EVEN_BAND
          ? "SELL"
          : boughtSpread !== null && boughtSpread > EVEN_BAND
            ? "BUY"
            : "HOLD";
    return {
      account: h.account,
      isin: h.isin,
      code: h.code,
      name: h.name,
      type: h.type,
      maturity: h.maturity,
      years: h.years,
      held: h,
      bought: b,
      boughtSpread,
      decision,
    };
  });
  return { rows: sortReview(rows), skipped };
}
