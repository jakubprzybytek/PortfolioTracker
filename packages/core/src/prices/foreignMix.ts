// The composite venue of foreign bonds (FOREIGN-MIX, docs/data-sources.md): no single free source covers them, so
// each source keeps its prices under its own venue and the composite series holds, day by day, the price of the best
// venue that has one. The instrument's venue is FOREIGN-MIX, so the valuation, charts and checks read that series.
// Pure: the jobs read the venues' rows, this decides what the composite holds.

import type { IsoDate } from "../dates.ts";
import type { PriceItem } from "../db/items.ts";

export const FOREIGN_MIX_VENUE = "FOREIGN-MIX";

/**
 * The venues a foreign bond's composite series is built from, best first: Börse Frankfurt (eod-bonds, from
 * 2026-12), Börse Stuttgart (onvista's closes, 2020 – 2026-12-03), IBKR's mark prices (Flex), calculated prices.
 */
export const FOREIGN_MIX_PRIORITY = ["XFRA", "XSTU", "IBKR", "CALC"] as const;

/** Two venues' final prices of the same day further apart than this (points of % of nominal) are reported. */
export const MIX_TOLERANCE = 0.05;

/** A market's final price, then a market's provisional quote, then a calculated price (a last resort, however final). */
const rank = (p: PriceItem) =>
  (p.venue === "CALC" ? 200 : p.status === "final" ? 0 : 100) +
  FOREIGN_MIX_PRIORITY.indexOf(p.venue as (typeof FOREIGN_MIX_PRIORITY)[number]);

/**
 * The composite series from the venues' rows (any order, any of FOREIGN_MIX_PRIORITY's venues): per day, a market's
 * final price before a provisional quote, then the better venue; a calculated price only when no market has one. Each row keeps its source and says which venue it came
 * from (`fromVenue`). `disagreements`: days on which another venue's final price is more than MIX_TOLERANCE off.
 */
export function foreignMixPrices(rows: PriceItem[]): { prices: PriceItem[]; disagreements: string[] } {
  const byDate = new Map<IsoDate, PriceItem[]>();
  for (const r of rows) {
    if (!FOREIGN_MIX_PRIORITY.includes(r.venue as (typeof FOREIGN_MIX_PRIORITY)[number])) continue;
    byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
  }
  const prices: PriceItem[] = [];
  const disagreements: string[] = [];
  for (const date of [...byDate.keys()].sort()) {
    const candidates = byDate.get(date)!.sort((a, b) => rank(a) - rank(b));
    const best = candidates[0]!;
    const { fromVenue: _drop, ...rest } = best;
    prices.push({
      ...rest,
      PK: `INST#${best.isin}`,
      SK: `PX#${FOREIGN_MIX_VENUE}#${date}`,
      venue: FOREIGN_MIX_VENUE,
      fromVenue: best.venue,
    });
    if (best.status !== "final") continue;
    for (const other of candidates.slice(1))
      if (other.status === "final" && other.venue !== "CALC" && Math.abs(other.close - best.close) > MIX_TOLERANCE)
        disagreements.push(`${date}: ${best.venue} ${best.close} vs ${other.venue} ${other.close}`);
  }
  return { prices, disagreements };
}

/** What the composite rows of a range must become: rows to write (new or changed), dates to delete (no venue has a price any more). */
export function foreignMixChanges(stored: PriceItem[], wanted: PriceItem[]): { put: PriceItem[]; remove: IsoDate[] } {
  const have = new Map(stored.map((p) => [p.date, p]));
  const same = (a: PriceItem, b: PriceItem) =>
    a.close === b.close &&
    a.status === b.status &&
    a.fromVenue === b.fromVenue &&
    a.source === b.source &&
    a.quoteTime === b.quoteTime &&
    a.currency === b.currency;
  const put = wanted.filter((w) => {
    const h = have.get(w.date);
    return !h || !same(h, w);
  });
  const keep = new Set(wanted.map((w) => w.date));
  return { put, remove: stored.filter((s) => !keep.has(s.date)).map((s) => s.date) };
}
