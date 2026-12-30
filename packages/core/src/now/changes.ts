// What changed lately (the top of the Dashboard): the portfolio's value now against 1, 7 and 30 days earlier, the money
// put in or taken out left out, and the instruments that moved it most (price, exchange rate and income together).

import type { SnapshotItem, TransactionItem } from "../db/items.ts";
import { addDays, type IsoDate } from "../dates.ts";
import { cashEffects } from "../valuation/cash.ts";
import { toPlnD1, type FxHistory } from "../valuation/fx.ts";

export const CHANGE_DAYS = [1, 7, 30] as const;
const MOVERS = 3;
/** Smaller moves aren't worth a line. */
const MIN_MOVE = 1;

export interface Mover {
  isin: string;
  code: string;
  name: string;
  /** PLN gained or lost over the period, all accounts together. */
  gain: number;
}
export interface PortfolioChange {
  days: number;
  from: IsoDate;
  /** Value now − then − the money put in between. */
  gain: number;
  /** `gain` in % of the value then (null when it was 0). */
  pct: number | null;
  /** Deposits − withdrawals between. */
  deposits: number;
  /** The instruments that moved most, largest first. */
  movers: Mover[];
}

type Snap = Pick<SnapshotItem, "date" | "holdings" | "totals">;
const round2 = (x: number) => Math.round(x * 100) / 100;
const totalOf = (s: Snap) => s.totals.value + (s.totals.cash ?? 0);

/** One entry per period with a valuation on its first day; none for a portfolio younger than it. */
export function portfolioChanges(now: Snap, earlier: Snap[], transactions: TransactionItem[], fx?: FxHistory): PortfolioChange[] {
  const plnOf = (t: TransactionItem) => cashEffects(t).reduce((s, [c, v]) => s + (v === 0 ? 0 : toPlnD1(v, c, t.date, fx)), 0);
  return CHANGE_DAYS.flatMap((days) => {
    const then = earlier.find((s) => s.date === addDays(now.date, -days));
    if (!then) return [];
    const between = transactions.filter((t) => t.date > then.date && t.date <= now.date);
    const deposits = between.filter((t) => t.type === "DEPOSIT" || t.type === "WITHDRAWAL").reduce((s, t) => s + plnOf(t), 0);
    const gain = totalOf(now) - totalOf(then) - deposits;

    // An instrument's gain: its value now − then, plus the cash its transactions brought (a buy takes some out).
    const byIsin = new Map<string, Mover>();
    const unpriced = new Set<string>();
    const add = (h: { isin: string; code: string; name: string }, v: number) => {
      const m = byIsin.get(h.isin) ?? { isin: h.isin, code: h.code, name: h.name, gain: 0 };
      m.gain += v;
      byIsin.set(h.isin, m);
    };
    for (const [s, sign] of [[now, 1], [then, -1]] as const)
      for (const h of s.holdings) {
        if (h.value === null) unpriced.add(h.isin); // a price that came or went isn't a gain
        else add(h, sign * h.value);
      }
    for (const t of between) {
      const m = t.isin ? byIsin.get(t.isin) : undefined;
      if (m) m.gain += plnOf(t);
    }
    const movers = [...byIsin.values()]
      .filter((m) => !unpriced.has(m.isin) && Math.abs(m.gain) >= MIN_MOVE)
      .sort((a, b) => Math.abs(b.gain) - Math.abs(a.gain))
      .slice(0, MOVERS)
      .map((m) => ({ ...m, gain: round2(m.gain) }));
    const before = totalOf(then);
    return [{ days, from: then.date, gain: round2(gain), pct: before > 0 ? (gain / before) * 100 : null, deposits: round2(deposits), movers }];
  });
}
