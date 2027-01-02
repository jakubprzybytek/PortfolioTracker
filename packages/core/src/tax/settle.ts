// The settlement day of a trade: tax counts a purchase or sale from the day it settles, not the trade date (art. 17
// ust. 1ab pkt 1; KIS 0114-KDIP3-1.4011.1149.2023.1.AK), so its NBP rate is the one of the day before settlement.
// Used when the broker didn't report the day (TransactionItem.settleDate): USD bonds settle T+1 on the US bond market's
// (SIFMA) calendar, EUR ones T+2 on TARGET2's, PLN ones T+2 at KDPW, other currencies T+2 on weekdays.

import { addDays, type IsoDate, isWeekend } from "../dates.ts";
import type { TransactionItem } from "../db/items.ts";
import { easterSunday, settlementDate as kdpwSettlement } from "../settlement.ts";

const pad = (n: number) => String(n).padStart(2, "0");
/** The `nth` (1-based; -1 = last) `weekday` (0 = Sunday) of `month` (1–12). */
function nthWeekday(year: number, month: number, weekday: number, nth: number): IsoDate {
  if (nth > 0) {
    const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    return `${year}-${pad(month)}-${pad(1 + ((weekday - first + 7) % 7) + (nth - 1) * 7)}`;
  }
  const lastDay = new Date(Date.UTC(year, month, 0));
  const back = (lastDay.getUTCDay() - weekday + 7) % 7;
  return `${year}-${pad(month)}-${pad(lastDay.getUTCDate() - back)}`;
}

/** A fixed-date holiday on a Sunday closes the bond market on Monday, on a Saturday on Friday (SIFMA). */
const observed = (d: IsoDate): IsoDate => {
  const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
  return wd === 0 ? addDays(d, 1) : wd === 6 ? addDays(d, -1) : d;
};

const cache = new Map<string, Set<IsoDate>>();
function memo(key: string, make: () => IsoDate[]): Set<IsoDate> {
  const known = cache.get(key);
  if (known) return known;
  const s = new Set(make());
  cache.set(key, s);
  return s;
}

/** US bond market holidays of `year` (SIFMA's full closes, the federal holidays): the days US Treasuries don't settle. */
export function usHolidays(year: number): Set<IsoDate> {
  return memo(`US${year}`, () => [
    `${year}-01-01`, // New Year: on a Sunday the Monday after; on a Saturday 31 December stays open
    ...(new Date(`${year}-01-01T00:00:00Z`).getUTCDay() === 0 ? [`${year}-01-02`] : []),
    nthWeekday(year, 1, 1, 3), // Martin Luther King Jr. Day
    nthWeekday(year, 2, 1, 3), // Washington's Birthday
    nthWeekday(year, 5, 1, -1), // Memorial Day
    ...(year >= 2022 ? [observed(`${year}-06-19`)] : []), // Juneteenth
    observed(`${year}-07-04`),
    nthWeekday(year, 9, 1, 1), // Labor Day
    nthWeekday(year, 10, 1, 2), // Columbus Day
    observed(`${year}-11-11`),
    nthWeekday(year, 11, 4, 4), // Thanksgiving
    observed(`${year}-12-25`),
  ]);
}

/** TARGET2 closing days of `year`: euro payments, and so euro bonds, don't settle. */
export function targetHolidays(year: number): Set<IsoDate> {
  const easter = easterSunday(year);
  return memo(`EU${year}`, () => [
    `${year}-01-01`,
    addDays(easter, -2),
    addDays(easter, 1),
    `${year}-05-01`,
    `${year}-12-25`,
    `${year}-12-26`,
  ]);
}

function addBusinessDays(date: IsoDate, n: number, holidays: (year: number) => Set<IsoDate>): IsoDate {
  let d = date;
  while (n > 0) {
    d = addDays(d, 1);
    if (!isWeekend(d) && !holidays(Number(d.slice(0, 4))).has(d)) n--;
  }
  return d;
}

/** Settlement of a trade on `date` in an instrument of `currency`, by the market's usual cycle. */
export function usualSettlement(date: IsoDate, currency: string): IsoDate {
  if (currency === "USD") return addBusinessDays(date, 1, usHolidays);
  if (currency === "EUR") return addBusinessDays(date, 2, targetHolidays);
  if (currency === "PLN") return kdpwSettlement(date);
  return addBusinessDays(date, 2, () => new Set());
}

/**
 * The day a transaction counts from for tax: a BUY or SELL its settlement day (reported, else the usual cycle of the
 * instrument's currency); anything else its own date.
 */
export function settleDateOf(
  t: Pick<TransactionItem, "type" | "date" | "settleDate">,
  instrumentCurrency: string,
): IsoDate {
  if (t.type !== "BUY" && t.type !== "SELL") return t.date;
  return t.settleDate ?? usualSettlement(t.date, instrumentCurrency);
}
