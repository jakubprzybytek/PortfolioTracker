// "Coming up" (docs/ui.md, Cash flows and the Dashboard): what the bonds held today still pay this month and in the
// next eleven, per account and bond: coupons, interest and redemptions, before tax and as they reach the account.
// Dividends aren't predicted: a fund announces them.

import { INTEREST_TAX, quantityHeld } from "../bonds/couponPeriods.ts";
import { addDays, type IsoDate, shiftMonth } from "../dates.ts";
import type { AccountItem } from "../db/items.ts";
import { BOND_TYPES, type HoldSellInput, type HoldSellSkipped, heldBondFlows } from "../holdsell/holdSell.ts";
import { taxModeOf } from "../tax/taxMode.ts";
import { retailLotsAt } from "../valuation/retailLots.ts";

export interface UpcomingPayment {
  date: IsoDate;
  kind: "coupon" | "interest" | "redemption";
  account: string;
  isin: string;
  code: string;
  name: string;
  /** In PLN, another currency at the latest valuation's rate. */
  gross: number;
  /** Withheld by the Polish broker or the Ministry; 0 in IKE/IKZE and where you declare it yourself. */
  tax: number;
  net: number;
  /** A rate or an index not published yet is assumed (Buy, hold or sell's assumptions). */
  projected?: true;
}

export interface UpcomingMonth {
  /** "YYYY-MM". */
  month: string;
  /** Coupons and interest, after tax. */
  income: number;
  /** Redemptions, after tax: money to invest again. */
  back: number;
}

export interface Upcoming {
  from: IsoDate;
  months: UpcomingMonth[];
  payments: UpcomingPayment[];
  /** Bonds whose payments can't be projected, and why. */
  unknown: HoldSellSkipped[];
}

export const UPCOMING_MONTHS = 12;
/** A payment booked up to this many days before its day is this one (a broker may pay early). */
const BOOKED_EARLY_DAYS = 3;
const round2 = (x: number) => Math.round(x * 100) / 100;

export function upcomingPayments(input: HoldSellInput, accounts: Pick<AccountItem, "account" | "taxMode">[]): Upcoming {
  const { today } = input;
  const first = today.slice(0, 7);
  const months = Array.from(
    { length: UPCOMING_MONTHS },
    (_, i): UpcomingMonth => ({ month: shiftMonth(first, i), income: 0, back: 0 }),
  );
  const payments: UpcomingPayment[] = [];
  const unknown: HoldSellSkipped[] = [];

  for (const h of input.holdings) {
    if (!BOND_TYPES.has(h.type) || h.quantity <= 0) continue;
    const inst = input.instruments.get(h.isin);
    const own = input.transactions.filter((t) => t.account === h.account && t.isin === h.isin);
    const lots = h.type === "BOND_RETAIL" ? retailLotsAt(own, today) : [{ quantity: h.quantity, valueDate: today }];
    const taxRate = taxModeOf(h.account, accounts) === "BROKER" ? INTEREST_TAX : 0;
    const fx = h.type === "BOND_IBKR" ? (h.fx?.rate ?? 1) : 1;
    const byDay = new Map<string, UpcomingPayment>();
    let reason: string | undefined;
    for (const lot of lots) {
      const flows = inst ? heldBondFlows(inst, input, lot.valueDate) : "unknown instrument";
      if (typeof flows === "string") {
        reason = flows;
        break;
      }
      for (const f of flows) {
        if (f.date.slice(0, 7) > months.at(-1)!.month) continue;
        if (
          own.some(
            (t) =>
              (t.type === "COUPON" || t.type === "INTEREST" || t.type === "REDEMPTION") &&
              t.date >= addDays(f.date, -BOOKED_EARLY_DAYS),
          )
        )
          continue;
        // Bonds bought after a coupon's record day don't get it.
        const record =
          f.kind === "coupon"
            ? input.couponPeriods.get(h.isin)?.find((p) => p.paymentDate === f.date)?.recordDate
            : undefined;
        const quantity =
          record && record <= today
            ? Math.min(h.quantity, quantityHeld(input.transactions, h.account, h.isin, record))
            : lot.quantity;
        if (quantity <= 0) continue;
        const gross = f.perBond * quantity * fx;
        // Listed bonds: the gain over cost is taxed at redemption; retail ones carry their taxed part.
        const taxed = f.kind === "redemption" && h.type !== "BOND_RETAIL" ? gross - h.cost : f.taxBase * quantity * fx;
        const key = `${f.date}#${f.kind}`;
        const p = byDay.get(key) ?? {
          date: f.date,
          kind: f.kind,
          account: h.account,
          isin: h.isin,
          code: h.code,
          name: h.name,
          gross: 0,
          tax: 0,
          net: 0,
        };
        p.gross += gross;
        p.tax += Math.max(0, taxed) * taxRate;
        if (f.projected) p.projected = true;
        byDay.set(key, p);
      }
    }
    if (reason) unknown.push({ account: h.account, isin: h.isin, code: h.code, reason });
    else
      for (const p of byDay.values())
        payments.push({
          ...p,
          gross: round2(p.gross),
          tax: round2(p.tax),
          net: round2(round2(p.gross) - round2(p.tax)),
        });
  }

  payments.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.code.localeCompare(b.code) ||
      a.account.localeCompare(b.account) ||
      a.kind.localeCompare(b.kind),
  );
  for (const p of payments) {
    const m = months.find((x) => x.month === p.date.slice(0, 7))!;
    if (p.kind === "redemption") m.back = round2(m.back + p.net);
    else m.income = round2(m.income + p.net);
  }
  return { from: today, months, payments, unknown };
}

/** One bond's payment of one kind on one day, its accounts together ("broker, ike"). */
function merged(payments: UpcomingPayment[]): UpcomingPayment[] {
  const by = new Map<string, UpcomingPayment>();
  for (const p of payments) {
    const key = `${p.date}#${p.isin}#${p.kind}`;
    const m = by.get(key);
    by.set(
      key,
      m
        ? {
            ...m,
            account: `${m.account}, ${p.account}`,
            gross: m.gross + p.gross,
            tax: m.tax + p.tax,
            net: m.net + p.net,
            ...(m.projected || p.projected ? { projected: true } : {}),
          }
        : p,
    );
  }
  return [...by.values()];
}

/** The payments that matter most, `n` at most and by date: money back first (it needs a decision), then the next coupons. */
export function mainPayments(payments: UpcomingPayment[], n: number): UpcomingPayment[] {
  const all = merged(payments);
  const back = all.filter((p) => p.kind === "redemption").slice(0, n);
  const rest = all.filter((p) => p.kind !== "redemption").slice(0, n - back.length);
  return [...back, ...rest].sort((a, b) => a.date.localeCompare(b.date));
}

/** The next day money comes back to reinvest: the bonds repaid then and how much. */
export function nextBack(payments: UpcomingPayment[]): { date: IsoDate; codes: string[]; net: number } | undefined {
  const date = payments.find((p) => p.kind === "redemption")?.date;
  if (!date) return undefined;
  const day = payments.filter((p) => p.kind === "redemption" && p.date === date);
  return { date, codes: [...new Set(day.map((p) => p.code))], net: day.reduce((s, p) => s + p.net, 0) };
}
