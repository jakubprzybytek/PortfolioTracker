// The portfolio over time: its days, and the returns by year.

import {
  addDays,
  BENCHMARKS,
  benchmarkInPln,
  cpiLevels,
  edoValues,
  type FxHistory,
  incomeByYear,
  MIX,
  mixSeries,
  netDepositsByDate,
  offerSeriesCode,
  shiftMonth,
  today,
  yearlyReturns,
} from "@portfolio/core";
import { repo } from "../../lib/context.ts";
import { fxHistoryOf } from "../data.ts";
import { json, type Routes } from "../http.ts";

/**
 * Each day in [from, to]: positions, cash, their sum (`total`) and the money put in so far (`netDeposits`, fully
 * tracked accounts, other currencies at NBP D-1), so a sale kept as cash doesn't show as a drop. `byClass`: shares,
 * bonds, cash, other (the allocation over time). Read from the days' chart points, not the snapshots (a snapshot is
 * ~60× bigger: years of them took seconds).
 */
async function portfolioHistory(from: string, to: string) {
  const [points, txs] = await Promise.all([repo.queryHistoryPoints(from, to), repo.listTransactions()]);
  const currencies = [
    ...new Set(txs.filter((t) => t.type === "DEPOSIT" || t.type === "WITHDRAWAL").map((t) => t.currency)),
  ].filter((c) => c && c !== "PLN");
  const first = txs.map((t) => t.date).sort()[0] ?? from;
  const fx: FxHistory = new Map(
    await Promise.all(
      currencies.map(
        async (c) =>
          [
            c,
            (await repo.queryFxRates(c, addDays(first, -14), to)).sort((a, b) => a.date.localeCompare(b.date)),
          ] as const,
      ),
    ),
  );
  const deposits = netDepositsByDate(
    txs,
    points.map((p) => p.date),
    fx,
  );
  return points.map((p) => ({
    date: p.date,
    totals: p.totals,
    byType: p.byType,
    byClass: p.byClass,
    total: Math.round((p.totals.value + (p.totals.cash ?? 0)) * 100) / 100,
    netDeposits: deposits.get(p.date) ?? 0,
  }));
}

/**
 * Each benchmark's daily value in PLN from a fortnight before `first` (the first day valued), for the growth of 100 zł
 * and the returns by year. Without a first day: none.
 */
async function benchmarkSeries(first: string | undefined) {
  if (!first) return [];
  const from = addDays(first, -14);
  const currencies = [...new Set(BENCHMARKS.map((b) => b.currency))].filter((c) => c !== "PLN");
  const fx: FxHistory = new Map(
    await Promise.all(
      currencies.map(
        async (c) =>
          [
            c,
            (await repo.queryFxRates(c, addDays(from, -14), today())).sort((a, b) => a.date.localeCompare(b.date)),
          ] as const,
      ),
    ),
  );
  const fetched = await Promise.all(
    BENCHMARKS.map(async (b) => ({
      id: b.id,
      label: b.label,
      short: b.short,
      note: b.note,
      points: benchmarkInPln(await repo.queryBenchmarkPrices(b.id, from, today()), b.currency, fx),
    })),
  );
  // 40/60: MSCI World and the EDO series on sale on `from`, bought then (none without that series' terms).
  const world = fetched.find((b) => b.id === "MSCI_WORLD")!;
  const edo = await repo.getRetailSeries(offerSeriesCode("EDO", 120, from.slice(0, 7)));
  const mix = edo
    ? mixSeries([
        { weight: MIX.world, points: world.points },
        {
          weight: MIX.edo,
          points: edoValues(
            edo,
            from,
            world.points.map((p) => p.date),
          ),
        },
      ])
    : [];
  return [...fetched, { id: MIX.id, label: MIX.label, short: MIX.short, note: MIX.note, points: mix }];
}

export const performanceRoutes = {
  "GET /portfolio/history": async ({ from, to }) => {
    return json(200, await portfolioHistory(from, to));
  },
  "GET /portfolio/years": async () => {
    // Per calendar year and over the whole history: start and end value, money put in, profit, time-weighted and
    // money-weighted return, inflation over the same days (CPI: GUS since December, else the monthly chain) and the
    // real return; plus the CPI levels from the first day on, for the growth of 100 zł chart (`growthOf100`).
    // Also the income per year (coupons, dividends, interest; PLN at NBP D-1) for "Income by year".
    const [points, ytd, mom, txs] = await Promise.all([
      portfolioHistory("2000-01-01", today()),
      repo.listGusCpi("CPI_YTD"),
      repo.listReferenceIndex(),
      repo.listTransactions(),
    ]);
    const levels = cpiLevels(ytd, mom);
    const start = points[0] ? shiftMonth(points[0].date.slice(0, 7), -1) : "9999-12";
    const [benchmarks, fx] = await Promise.all([benchmarkSeries(points[0]?.date), fxHistoryOf(txs, today())]);
    return json(200, {
      ...yearlyReturns(points, levels),
      cpi: levels.filter((l) => l.month >= start),
      benchmarks,
      income: incomeByYear(txs, fx),
    });
  },
} satisfies Routes;
