// Buy, hold or sell, and the payments coming up (the same projection).

import {
  buyHoldOrSell,
  DEFAULT_ASSUMPTIONS,
  type HoldSellAssumptions,
  HoldSellAssumptionsInput,
  type HoldSellInput,
  nbpRateFromOffers,
  type RetailTerms,
  retailOffers,
  today,
  toReferenceIndex,
  upcomingPayments,
} from "@portfolio/core";
import { repo } from "../../lib/context.ts";
import { periodOf } from "../data.ts";
import { bodyOf, issuesOf, json, type Routes } from "../http.ts";

/** Where the hold-or-sell assumptions are kept (settings). */
const HOLD_SELL_SETTING = "holdSell";

/** The retail series on sale on `day` (core/holdsell, retailOffers), from the Ministry file's series in `market`. */
const retailOffersOn = (day: string): Promise<RetailTerms[]> =>
  retailOffers(day, async (code) => {
    const s = await repo.getRetailSeries(code);
    if (!s) return undefined;
    const { PK: _p, SK: _s, source: _src, updatedAt: _u, ...terms } = s;
    return terms;
  });

/** What Buy, hold or sell and "Coming up" start from: the latest holdings, their terms, the offers and the assumptions. */
async function holdSellInput() {
  const [snap, instruments, txs, refIndex, saved] = await Promise.all([
    repo.getSnapshot("LATEST"),
    repo.listInstruments(),
    repo.listTransactions(),
    repo.listReferenceIndex(),
    repo.getSetting<HoldSellAssumptions>(HOLD_SELL_SETTING),
  ]);
  if (!snap) return undefined;
  const offers = await retailOffersOn(snap.date);
  // The NBP reference rate by default: the ROR on offer pays it (+ its margin) from its second month.
  const nbpRate = nbpRateFromOffers(offers);
  const defaults: HoldSellAssumptions = { ...DEFAULT_ASSUMPTIONS, ...(nbpRate !== undefined ? { nbpRate } : {}) };
  const held = new Set(snap.holdings.map((h) => h.isin));
  const corporate = instruments.filter((i) => i.type === "BOND_CORPORATE" && held.has(i.isin));
  const periods = await Promise.all(corporate.map((i) => repo.listCouponPeriods(i.isin)));
  const input: HoldSellInput = {
    today: snap.date,
    holdings: snap.holdings,
    instruments: new Map(instruments.map((i) => [i.isin, i])),
    transactions: txs,
    couponPeriods: new Map(corporate.map((i, n) => [i.isin, periods[n]!.map(periodOf)])),
    referenceIndex: toReferenceIndex(refIndex),
    offers,
    assumptions: { ...defaults, ...saved },
  };
  return { snap, input, defaults, saved: !!saved };
}

export const holdSellRoutes = {
  "GET /hold-sell": async () => {
    // Every bond position: buy more, hold or sell (core/holdsell), with the assumptions and the offers used.
    const review = await holdSellInput();
    if (!review) return json(404, { error: "No valuation yet" });
    const { snap, input, defaults, saved } = review;
    // Buy, hold or sell: each position kept vs sold today, and one more bought today (core/holdsell); weights of positions + cash.
    const result = buyHoldOrSell({ ...input, portfolioValue: snap.totals.value + (snap.totals.cash ?? 0) });
    return json(200, {
      date: snap.date,
      assumptions: input.assumptions,
      defaults,
      saved,
      offers: input.offers.map((o) => ({
        series: o.series,
        kind: o.kind,
        termMonths: o.termMonths,
        firstRate: o.rates[0] ?? null,
        margin: o.margin ?? null,
        saleStart: o.saleStart,
        saleEnd: o.saleEnd,
      })),
      ...result,
    });
  },
  "PUT /hold-sell/assumptions": async ({ event }) => {
    // The assumptions to keep; { reset: true } goes back to the defaults.
    const body = bodyOf(event) as Record<string, unknown> | undefined;
    if (body?.["reset"] === true) {
      await repo.deleteSetting(HOLD_SELL_SETTING);
      return json(200, { reset: true });
    }
    const parsed = HoldSellAssumptionsInput.safeParse(body);
    if (!parsed.success) return json(400, { error: issuesOf(parsed.error) });
    await repo.putSetting(HOLD_SELL_SETTING, parsed.data);
    return json(200, parsed.data);
  },
  "GET /upcoming": async () => {
    // Coupons, interest and redemptions of the bonds held, this month and the next eleven (core/now/upcoming.ts).
    const [review, accounts] = await Promise.all([holdSellInput(), repo.listAccounts()]);
    if (!review) return json(404, { error: "No valuation yet" });
    return json(200, upcomingPayments({ ...review.input, today: today() }, accounts));
  },
} satisfies Routes;
