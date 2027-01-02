// Inflation and exchange rates.

import {
  CPI_INDICATORS,
  cpiIndicators,
  fxCurrencyOf,
  fxIndicator,
  type IndicatorSummary,
  summarize,
  today,
  yearBefore,
} from "@portfolio/core";
import { FX_CURRENCIES } from "../../handlers/fx.ts";
import { repo } from "../../lib/context.ts";
import { json, type Routes } from "../http.ts";

/** The Inflation group of the Indicators view, from the stored CPI (`cpiIndicators`). */
async function inflationIndicators() {
  const [months, yoy, ytd] = await Promise.all([
    repo.listReferenceIndex(),
    repo.listGusCpi("CPI_YOY"),
    repo.listGusCpi("CPI_YTD"),
  ]);
  return cpiIndicators(months, { yoy, ytd });
}

export const indicatorsRoutes = {
  "GET /indicators": async () => {
    // One row per indicator: latest value and the one a year earlier (series via /indicators/{id}).
    const cpi = (await inflationIndicators()).map((i) => summarize(i, i.points));
    const fx = await Promise.all(
      FX_CURRENCIES.map(async (c): Promise<IndicatorSummary> => {
        const last = await repo.latestFxRate(c, today());
        const before = last && (await repo.latestFxRate(c, yearBefore(last.date)));
        return {
          ...fxIndicator(c),
          latest: last ? { date: last.date, value: last.mid } : null,
          yearAgo: before ? { date: before.date, value: before.mid } : null,
        };
      }),
    );
    return json(200, [...cpi, ...fx]);
  },
  "GET /indicators/{id}": async ({ event, from, to }) => {
    // Points in [from, to] (monthly indicators compare by month), oldest first.
    const id = event.pathParameters?.["id"] ?? "";
    const currency = fxCurrencyOf(id);
    if (currency) {
      if (!FX_CURRENCIES.includes(currency)) return json(404, { error: `No indicator ${id}` });
      const rates = await repo.queryFxRates(currency, from, to);
      return json(
        200,
        rates.map((r) => ({ date: r.date, value: r.mid })),
      );
    }
    if (!CPI_INDICATORS.some((i) => i.id === id)) return json(404, { error: `No indicator ${id}` });
    const series = (await inflationIndicators()).find((i) => i.id === id)!;
    // Compared by month (by year for a yearly one).
    const n = series.frequency === "yearly" ? 4 : 7;
    return json(
      200,
      series.points.filter((p) => p.date >= from.slice(0, n) && p.date <= to.slice(0, n)),
    );
  },
} satisfies Routes;
