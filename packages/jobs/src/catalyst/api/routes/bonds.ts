// Listed bonds: the screen, one bond, the signals of the bonds held, and a repayment schedule.

import { addDays, type IssuerRisk, settlementDate, today, yearsBetween } from "@portfolio/core";
import {
  type CatalystBondItem,
  type CatalystEntityItem,
  type CatalystLinkItem,
  codePrefix,
  curveAt,
  premiumMoves,
  premiumSeries,
  ScheduleInput,
} from "@portfolio/core/catalyst/index";
import { catalystRepo } from "../../context.ts";
import { company, entityView, scheduleView, trackOf } from "../data.ts";
import { ISIN, json, parseBody, pathParam, type Routes, userOf } from "../http.ts";

/**
 * A bond's premium over the span (docs/stories/3-catalyst-premium-history-plan.md): its own on each traded session, its
 * issuer's other bonds' median, its industry's and the market's index; what moved it; for a fixed coupon, its yield
 * and the State's at the same years. Null when the market index has nothing in the span.
 */
async function premiumView(
  bond: CatalystBondItem,
  entityId: string | undefined,
  industry: string | undefined,
  from: string,
  to: string,
) {
  const [own, index, links, curves] = await Promise.all([
    catalystRepo.getPremiums(bond.isin),
    catalystRepo.listPremiumIndex(from, to),
    entityId ? catalystRepo.listLinks() : Promise.resolve([]),
    catalystRepo.listCurves(from, to),
  ]);
  if (index.length === 0) return null;
  const others = await Promise.all(
    links.filter((l) => l.entityId === entityId && l.isin !== bond.isin).map((l) => catalystRepo.getPremiums(l.isin)),
  );
  const sessions = index.map((x) => x.date);
  const series = premiumSeries(
    sessions,
    own,
    others.filter((o): o is NonNullable<typeof o> => !!o),
    index,
    industry,
  );
  // A fixed coupon: its yield = premium + the State's curve at its years that session.
  const curveBy = new Map(curves.map((c) => [c.date, c.fixed]));
  const yields =
    own?.basis === "fixed-curve" && bond.maturity
      ? series.flatMap((p) => {
          const gov =
            p.bond !== null
              ? curveAt(curveBy.get(p.date) ?? [], yearsBetween(settlementDate(p.date), bond.maturity!))
              : null;
          return p.bond !== null && gov !== null
            ? [{ date: p.date, yield: Math.round((p.bond + gov) * 1e6) / 1e6, gov }]
            : [];
        })
      : undefined;
  return {
    basis: own?.basis ?? null,
    industry: industry ?? null,
    issuerBonds: others.filter(Boolean).length,
    series,
    moves: premiumMoves(series),
    ...(yields ? { yields } : {}),
  };
}

/**
 * The repayment track record of a bond's issuer: its company's bonds once the bond is linked, else the bonds sharing
 * its code's prefix ("KRU0228", "KRU0829").
 */
async function issuerTrack(
  bond: CatalystBondItem,
  issuer: string | undefined,
  read: { link: CatalystLinkItem | undefined; entity: CatalystEntityItem | undefined },
) {
  const { link } = read;
  if (link?.entityId) {
    const [links, bonds] = await Promise.all([catalystRepo.listLinks(), catalystRepo.listBonds()]);
    const entity = read.entity;
    const own = new Set(links.filter((l) => l.entityId === link.entityId).map((l) => l.isin));
    return {
      prefix: null,
      company: entity?.shortName ?? link.entityId,
      ...(await trackOf(
        bonds.filter((b) => own.has(b.isin)),
        issuer ?? entity?.legalName,
        link.entityId,
      )),
    };
  }
  const prefix = codePrefix(bond.code);
  const group = (await catalystRepo.listBondsByPrefix(prefix)).filter((b) => codePrefix(b.code) === prefix);
  return { prefix, company: null, ...(await trackOf(group, issuer)) };
}

export const bondsRoutes = {
  "GET /catalyst/bonds": async () => {
    // Listed bonds with a screen row, their terms in short, and the curves the premiums were measured against.
    const [bonds, screen, terms, curve, links, entities] = await Promise.all([
      catalystRepo.listBonds(),
      catalystRepo.listScreen(),
      catalystRepo.listTerms(),
      catalystRepo.latestCurve(),
      catalystRepo.listLinks(),
      catalystRepo.listEntities(),
    ]);
    const termsBy = new Map(terms.map((t) => [t.isin, t]));
    const entityBy = new Map(entities.map((e) => [e.entityId, e]));
    const companyOf = new Map(
      links.filter((l) => l.entityId && entityBy.has(l.entityId)).map((l) => [l.isin, entityBy.get(l.entityId!)!]),
    );
    const screenBy = new Map(screen.map((s) => [s.isin, s]));
    const rows = bonds
      .filter((b) => b.status === "listed" && screenBy.has(b.isin))
      .map((b) => {
        // The company's signals go out as `scorecard`: under `issuer` they'd hide the listed name.
        const {
          PK: _p,
          SK: _s,
          GSI1PK: _g,
          GSI1SK: _gs,
          computedAt: _c,
          isin: _i,
          code: _code,
          maturity: _m,
          nominal: _n,
          issuer: signals,
          ...row
        } = screenBy.get(b.isin)!;
        const t = termsBy.get(b.isin);
        return {
          isin: b.isin,
          code: b.code,
          segment: b.segment,
          currency: b.currency,
          markets: b.markets,
          maturity: b.maturity,
          nominal: b.nominal,
          ...company(companyOf.get(b.isin), entityBy),
          ...(t && !t.notFound
            ? {
                issuer: t.issuer ?? null,
                coupon: t.coupon,
                couponText: t.couponText ?? null,
                secured: t.secured ?? null,
                issueAmount: t.issueValue
                  ? (t.issueValue.amount * (b.nominal ?? t.issueValue.nominal)) / t.issueValue.nominal
                  : null,
              }
            : {}),
          ...row,
          ...(signals ? { scorecard: signals } : {}),
        };
      });
    const computedAt =
      screen
        .map((s) => s.computedAt)
        .sort()
        .at(-1) ?? null;
    return json(200, {
      date: curve?.date ?? null,
      computedAt,
      curve: curve ? { fixed: curve.fixed, wz: curve.wz } : null,
      rows,
    });
  },

  "GET /catalyst/signals": async (event) => {
    // The issuers of the bonds asked for (`?isins=`, up to 60: the ones you hold), for Buy, hold or sell's risk rules
    // (core/holdsell/risk.ts): who it is and its scorecard's colours. A bond Catalyst doesn't know is left out.
    const isins = [...new Set((event.queryStringParameters?.["isins"] ?? "").split(",").filter(Boolean))];
    if (isins.length === 0 || isins.length > 60 || !isins.every((i) => ISIN.test(i)))
      return json(400, { error: "isins: 1 to 60 ISINs, comma-separated" });
    const signals = await Promise.all(
      isins.map(async (isin): Promise<IssuerRisk | null> => {
        const [bond, screen, link] = await Promise.all([
          catalystRepo.getBond(isin),
          catalystRepo.getScreen(isin),
          catalystRepo.getLink(isin),
        ]);
        if (!bond) return null;
        const entity = link?.entityId ? await catalystRepo.getEntity(link.entityId) : undefined;
        const group = entity?.financialsEntityId ? await catalystRepo.getEntity(entity.financialsEntityId) : undefined;
        const issuer = group ?? entity;
        return {
          isin,
          issuerId: issuer?.entityId ?? null,
          issuer: issuer?.shortName ?? null,
          dimensions:
            screen?.issuer?.state === "scored"
              ? screen.issuer.dimensions.map(({ name, signal }) => ({ name, signal }))
              : null,
        };
      }),
    );
    return json(200, { signals: signals.filter((s) => s !== null) });
  },

  "GET /catalyst/bonds/{isin}": async (event) => {
    const isin = event.pathParameters?.["isin"] ?? "";
    if (!ISIN.test(isin)) return json(400, { error: "Invalid ISIN" });
    const fromParam = event.queryStringParameters?.["from"];
    if (fromParam !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(fromParam))
      return json(400, { error: "from: YYYY-MM-DD" });
    // Everything at once: the bond, its link and company, then its sessions and the issuer's track record.
    const [bond, latest, link] = await Promise.all([
      catalystRepo.getBond(isin),
      catalystRepo.latestDay(),
      catalystRepo.getLink(isin),
    ]);
    if (!bond) return json(404, { error: `No bond ${isin}` });
    const to = latest?.date ?? today();
    const from = fromParam ?? addDays(to, -365);
    const market = bond.markets.find((m) => m.startsWith("GPW")) ?? bond.markets[0] ?? "";
    const termsRead = catalystRepo.getTerms(isin).then((t) => t ?? null);
    const entityRead = link?.entityId ? catalystRepo.getEntity(link.entityId) : Promise.resolve(undefined);
    const [terms, coupons, sessions, quotes, events, entity, track, premium] = await Promise.all([
      termsRead,
      catalystRepo.listCoupons(isin),
      catalystRepo.listSessions(isin, from, to),
      catalystRepo.listQuotes(isin, from, to),
      catalystRepo.listEvents(isin),
      entityRead,
      Promise.all([termsRead, entityRead]).then(([t, e]) => issuerTrack(bond, t?.issuer, { link, entity: e })),
      entityRead.then((e) => premiumView(bond, link?.entityId ?? undefined, e?.industry, from, to)),
    ]);
    const strip = <T extends { PK: string; SK: string }>({ PK: _p, SK: _s, ...rest }: T) => rest;
    return json(200, {
      bond: strip(bond),
      terms: terms ? strip(terms) : null,
      coupons,
      market,
      sessions: sessions
        .filter((s) => s.market === market)
        .map(({ PK: _p, SK: _s, isin: _i, market: _m, source: _src, fetchedAt: _f, ...s }) => s),
      quotes: quotes
        .filter((q) => q.market === market)
        .map(({ PK: _p, SK: _s, isin: _i, market: _m, source: _src, fetchedAt: _f, ...q }) => q),
      events: events.map(({ PK: _p, SK: _s, isin: _i, source: _src, fetchedAt: _f, ...e }) => e),
      track,
      company: entity ? entityView(entity) : null,
      premium,
    });
  },

  "PUT /catalyst/bonds/{isin}/schedule": async (event) => {
    // A bond's amortization schedule from its terms: the bond listed and linked to a company, the terms stored as
    // that company's document, the dates before maturity. Replaces the one held; a dry run returns it without storing.
    const isin = pathParam(event, "isin");
    const body = ScheduleInput.safeParse(parseBody(event));
    if (!body.success)
      return json(400, {
        error: `body: ${body.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      });
    const [bond, link] = await Promise.all([catalystRepo.getBond(isin), catalystRepo.getLink(isin)]);
    if (!bond) return json(404, { error: `No bond ${isin}` });
    if (!link?.entityId) return json(422, { error: `${bond.code} isn't linked to a company yet` });
    const { dryRun, ...b } = body.data;
    const documents = await catalystRepo.listDocuments(link.entityId);
    if (!documents.some((d) => d.sha256 === b.documentSha))
      return json(422, {
        error: `documentSha: no stored document ${b.documentSha.slice(0, 12)}… of ${link.entityId} (catalyst documents put first)`,
      });
    const late = b.instalments.filter((i) => bond.maturity && i.date >= bond.maturity);
    if (late.length)
      return json(422, {
        error: `instalments: ${late.map((i) => i.date).join(", ")} not before maturity (${bond.maturity}); the final repayment isn't an instalment`,
      });
    const item = { isin, entityId: link.entityId, ...b, by: userOf(event), at: new Date().toISOString() };
    if (!dryRun) await catalystRepo.putSchedule(item);
    return json(dryRun ? 200 : 201, { ...scheduleView(item), code: bond.code, stored: !dryRun });
  },
} satisfies Routes;
