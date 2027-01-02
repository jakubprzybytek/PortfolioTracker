// The Catalyst metrics (docs/catalyst.md, "Market metrics"): for the latest session loaded, the State's curves, then
// a screen row per listed bond (core/catalyst/screen.ts) from its last 90 sessions, 30 quotes, terms and interest
// periods. Run by the worker when the daily job, a backfill or a change of assumptions asks for it.

import { addDays, Repository, type RetailTerms, retailOffers } from "@portfolio/core";
import type { IssuerSignals } from "@portfolio/core/catalyst/index";
import {
  type CatalystAssumptions,
  type CatalystSessionItem,
  catalystAssumptions,
  fixedCurve,
  issuerKey,
  recentSessions,
  screenRow,
  type TreasuryQuote,
  wzCurve,
} from "@portfolio/core/catalyst/index";
import { analysisInputs, analysisOf } from "./analysis.ts";
import { catalystRepo } from "./context.ts";
import { buildIndex } from "./premiums.ts";

/** Bonds read at once (each two or three queries). */
const AT_ONCE = 16;
/** Where the assumptions are kept (the module's settings). */
export const ASSUMPTIONS_SETTING = "assumptions";
/** Where the saved views of the screen are kept. */
export const VIEWS_SETTING = "views";

// PT's market table, read-only and only its retail-bond series (infra/catalyst.ts): the alternatives on offer.
const market = new Repository({ market: process.env["MARKET_TABLE"] ?? "", transactions: "", holdings: "" });

/** The retail series on sale on `date` (the alternatives), from PT's market table. */
export function offersOn(date: string): Promise<RetailTerms[]> {
  return retailOffers(date, async (code) => {
    const s = await market.getRetailSeries(code);
    if (!s) return undefined;
    const { PK: _p, SK: _s, source: _src, updatedAt: _u, ...rest } = s;
    return rest;
  });
}

async function inBatches<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

export async function computeMetrics(): Promise<{ itemsWritten: number; note: string; idle?: boolean }> {
  const day = await catalystRepo.latestDay();
  if (!day) return { itemsWritten: 0, idle: true, note: "no session loaded yet" };
  const date = day.date;
  const window = recentSessions(date, 90);
  const from = window.at(-1)!;
  const quotesFrom = window[Math.min(29, window.length - 1)]!;

  const [bonds, terms, saved, exitsNow] = await Promise.all([
    catalystRepo.listBonds(),
    catalystRepo.listTerms(),
    catalystRepo.getSetting<Partial<CatalystAssumptions>>(ASSUMPTIONS_SETTING),
    catalystRepo.getExitsNow(),
  ]);
  const offers = await offersOn(date);
  const { assumptions } = catalystAssumptions(saved, offers);
  const termsBy = new Map(terms.map((t) => [t.isin, t]));
  const listed = bonds.filter((b) => b.status === "listed");

  // Every listed bond's sessions, quotes and interest periods.
  const data = await inBatches(listed, AT_ONCE, async (bond) => {
    const [sessions, quotes, coupons] = await Promise.all([
      catalystRepo.listSessions(bond.isin, from, date),
      catalystRepo.listQuotes(bond.isin, quotesFrom, date),
      termsBy.has(bond.isin) ? catalystRepo.listCoupons(bond.isin) : Promise.resolve([]),
    ]);
    return { bond, sessions, quotes, coupons };
  });

  // The State's curves from the treasury bonds' GPW rows of the session.
  const treasury: TreasuryQuote[] = data.flatMap(({ bond, sessions }) => {
    if (bond.segment !== "treasury" || bond.currency !== "PLN" || !bond.maturity) return [];
    const s = sessions.find((x: CatalystSessionItem) => x.date === date && x.market.startsWith("GPW"));
    return s && s.close !== null && s.nominal
      ? [
          {
            code: bond.code,
            maturity: bond.maturity,
            close: s.close,
            rate: s.rate,
            accruedInterest: s.accruedInterest ?? 0,
            nominal: s.nominal,
          },
        ]
      : [];
  });
  const fixed = fixedCurve(treasury, date);
  const wz = wzCurve(treasury, date);
  await catalystRepo.putCurve({ date, fixed, wz, computedAt: new Date().toISOString() });

  const rows = data.map(({ bond, sessions, quotes, coupons }) =>
    screenRow({
      bond,
      terms: termsBy.get(bond.isin),
      coupons,
      sessions,
      quotes,
      fixedCurve: fixed,
      wzCurve: wz,
      offers,
      assumptions,
    }),
  );
  // GPW's measures in force (the exits job): a suspended bond, an issuer marked (bankruptcy, restructuring …).
  const marked = new Set((exitsNow?.marked ?? []).map((m) => issuerKey(m.issuer)));
  for (const row of rows) {
    if (exitsNow?.suspended[row.isin]) row.flags.push("suspended");
    const issuer = termsBy.get(row.isin)?.issuer;
    if (issuer && marked.has(issuerKey(issuer))) row.flags.push("marked");
  }
  // The issuers' signals: each company with a listed bond, its analysis in short (phase 2).
  const inputs = await analysisInputs(date);
  const entities = await catalystRepo.listEntities();
  const companyOf = new Map(inputs.links.filter((l) => l.entityId).map((l) => [l.isin, l.entityId!]));
  const withListed = new Set(rows.map((r) => companyOf.get(r.isin)).filter(Boolean));
  const signals = new Map<string, IssuerSignals>();
  for (const e of entities.filter((x) => withListed.has(x.entityId))) {
    const a = await analysisOf(e, inputs);
    signals.set(e.entityId, {
      state: a.state,
      ruleSet: a.ruleSet,
      dimensions: (a.scorecard?.dimensions ?? []).map((d) => ({
        name: d.name,
        signal: d.signal,
        ...(d.trend ? { arrow: d.trend.arrow } : {}),
      })),
      ...(a.scorecard?.confidence ? { confidence: a.scorecard.confidence.level } : {}),
      ...(a.source ? { latestPeriodEnd: a.source.latestPeriodEnd } : {}),
      ...(a.source?.interim
        ? { interim: { label: a.source.interim.label, ttm: a.source.interim.ttm.length > 0 } }
        : {}),
    });
  }
  for (const row of rows) {
    const s = signals.get(companyOf.get(row.isin) ?? "");
    if (s) row.issuer = s;
  }
  const written = await catalystRepo.putScreen(rows);
  const withYield = rows.filter((r) => r.yieldNet !== null).length;
  const withPremium = rows.filter((r) => r.premium !== null).length;

  // The premium history (docs/stories/3-catalyst-premium-history-plan.md, step D): the day's premium of each bond traded that
  // day (the screen's is the history's own), then the day's market index. Not for the State's bonds (their premium is
  // the curve).
  const bondBy = new Map(listed.map((b) => [b.isin, b]));
  const traded = rows.filter(
    (r) =>
      r.premium !== null &&
      r.premiumBasis !== null &&
      r.lastTraded === date &&
      bondBy.get(r.isin)?.segment !== "treasury",
  );
  for (let i = 0; i < traded.length; i += AT_ONCE)
    await Promise.all(
      traded.slice(i, i + AT_ONCE).map((r) => catalystRepo.addPremium(r.isin, r.premiumBasis!, date, r.premium!)),
    );
  const index = await buildIndex(
    bonds,
    (await catalystRepo.listDays(addDays(date, -30), date)).map((d) => d.date),
  );
  return {
    itemsWritten: written + 1 + traded.length + index.written,
    note: `${date}: ${rows.length} bonds, ${withYield} with a yield, ${withPremium} with a premium (${traded.length} traded today, added to their histories); curve of ${fixed.length} fixed and ${wz.length} WZ series; ${offers.length} retail offers; ${index.note}`,
  };
}
