// Instruments: the list, adding one, and what is set on one by hand.

import {
  ASSET_CLASSES,
  compactWeights,
  corporateInstrument,
  countryFromIsin,
  defaultAssetClass,
  defaultIssuer,
  etfInstrument,
  type FundRegions,
  InstrumentInput,
  ISSUERS,
  type Issuer,
  listedTreasuryInstrument,
  manualInstrument,
  NewInstrument,
  RETAIL_KINDS,
  RegionWeightsInput,
  retailInstrument,
  today,
} from "@portfolio/core";
import { importInstruments, mfTermsByCode, refreshRetailRates } from "../../handlers/import.ts";
import { queueValuation, repo } from "../../lib/context.ts";
import { bodyOf, ISIN, issuesOf, json, type Routes } from "../http.ts";

/** A retail series' code: its kind, then the month and year it matures (EDO1136). */
const RETAIL_CODE = new RegExp(`^(${RETAIL_KINDS.join("|")})(0[1-9]|1[0-2])\\d{2}$`);

/** A treasury series by code: retail (EDO1036 …) from the Ministry file, listed (DS1030 …) from the MF calculator terms. */
async function treasurySeries(code: string): Promise<InstrumentInput | undefined> {
  const retail = await repo.getRetailSeries(code);
  if (retail) return retailInstrument(retail);
  const listed = (await mfTermsByCode()).get(code);
  if (listed) return listedTreasuryInstrument(listed);
  // A retail series not stored yet (this month's, before the monthly job loaded the Ministry file, or after a run
  // that couldn't reach it): load the file now and look again. Only for codes shaped like one (EDO1136), so a typo
  // like "NOPE123" doesn't download it; a failed download is just "not found".
  if (!RETAIL_CODE.test(code)) return undefined;
  try {
    await refreshRetailRates();
  } catch (err) {
    console.warn(`${code}: Ministry retail file not loaded on demand: ${(err as Error).message}`);
    return undefined;
  }
  const fresh = await repo.getRetailSeries(code);
  return fresh ? retailInstrument(fresh) : undefined;
}

export const instrumentsRoutes = {
  "GET /instruments": async () => {
    const items = (await repo.listInstruments()).filter((i) => i.isin !== "MF-TERMS");
    const statuses = await repo.listBackfillStatuses(items.map((i) => i.isin));
    const withStatus = items.map((i) => ({ ...i, backfill: statuses.get(i.isin) }));
    return json(200, withStatus);
  },
  "GET /instruments/lookup": async ({ q }) => {
    // A code typed in the form: an instrument already tracked, or a treasury series to add.
    const code = (q["code"] ?? "").trim().toUpperCase();
    if (!code) return json(400, { error: "Needs ?code=" });
    const tracked = (await repo.listInstruments()).find((i) => i.code.toUpperCase() === code || i.isin === code);
    if (tracked) return json(200, { tracked: true, instrument: tracked });
    const found = await treasurySeries(code);
    return found
      ? json(200, { tracked: false, instrument: found })
      : json(404, { error: `${code}: no such treasury series in the Ministry data` });
  },
  "POST /instruments": async ({ event }) => {
    // Either a full instrument (as in an import file) or { kind, … } from the form, completed here.
    const body = bodyOf(event) as { kind?: string } | undefined;
    let input: InstrumentInput | undefined;
    if (body?.kind) {
      const n = NewInstrument.safeParse(body);
      if (!n.success) return json(400, { error: issuesOf(n.error) });
      const d = n.data;
      input =
        d.kind === "treasury"
          ? await treasurySeries(d.code.toUpperCase())
          : d.kind === "etf"
            ? etfInstrument(d)
            : d.kind === "corporate"
              ? corporateInstrument(d)
              : manualInstrument(d);
      if (!input)
        return json(400, {
          error:
            d.kind === "treasury"
              ? `${d.code}: no such treasury series in the Ministry data`
              : "Unknown exchange: use e.g. AMS:VWRL, FRA:EUNK, LON:CSPX",
        });
    } else {
      const parsed = InstrumentInput.safeParse(body);
      if (!parsed.success) return json(400, { error: issuesOf(parsed.error) });
      input = parsed.data;
    }
    if (await repo.getInstrument(input.isin))
      return json(409, { error: `${input.code} (${input.isin}) is already tracked` });
    await importInstruments(JSON.stringify([input])); // starts its price history backfill (and FX rates)
    return json(201, await repo.getInstrument(input.isin));
  },
  "PUT /instruments/{isin}/asset-class": async ({ event, isin }) => {
    // { assetClass }: the class set by hand; the rule's class (or null) clears it. The instrument's days are
    // revalued from its first transaction, so the allocation charts follow.
    if (!isin || !ISIN.test(isin)) return json(400, { error: "Invalid ISIN" });
    const inst = await repo.getInstrument(isin);
    if (!inst) return json(404, { error: "Unknown instrument" });
    const body = bodyOf(event) as { assetClass?: unknown } | undefined;
    const wanted = body?.assetClass ?? null;
    if (wanted !== null && !ASSET_CLASSES.includes(wanted as (typeof ASSET_CLASSES)[number]))
      return json(400, { error: `assetClass: one of ${ASSET_CLASSES.join(", ")} (or null: the rule)` });
    const rule = defaultAssetClass(inst);
    const assetClass = wanted === null || wanted === rule ? undefined : (wanted as (typeof ASSET_CLASSES)[number]);
    if (assetClass === inst.assetClass) return json(200, { isin, assetClass: assetClass ?? rule, set: !!assetClass });
    const { PK: _p, SK: _s, GSI1PK: _g, GSI1SK: _gs, updatedAt: _u, assetClass: _a, ...rest } = inst;
    await repo.putInstrument({ ...rest, ...(assetClass ? { assetClass } : {}) });
    await queueValuation({ reason: "asset class changed", isins: [isin] });
    return json(200, { isin, assetClass: assetClass ?? rule, set: !!assetClass });
  },
  "PUT /instruments/{isin}/country": async ({ event, isin }) => {
    // { country }: the issuer's country (ISO alpha-2) for tax; the ISIN's (or null) clears it. Nothing is revalued.
    if (!isin || !ISIN.test(isin)) return json(400, { error: "Invalid ISIN" });
    const inst = await repo.getInstrument(isin);
    if (!inst) return json(404, { error: "Unknown instrument" });
    const body = bodyOf(event) as { country?: unknown } | undefined;
    const wanted = body?.country ?? null;
    if (wanted !== null && !(typeof wanted === "string" && /^[A-Z]{2}$/.test(wanted)))
      return json(400, { error: "country: two capital letters (ISO 3166), or null: from the ISIN" });
    const rule = countryFromIsin(isin);
    const country = wanted === null || wanted === rule ? undefined : (wanted as string);
    const { PK: _p, SK: _s, GSI1PK: _g, GSI1SK: _gs, updatedAt: _u, country: _c, ...rest } = inst;
    if (country !== inst.country) await repo.putInstrument({ ...rest, ...(country ? { country } : {}) });
    return json(200, { isin, country: country ?? rule ?? null, set: !!country });
  },
  "PUT /instruments/{isin}/issuer": async ({ event, isin }) => {
    // { issuer }: a bond's or bond fund's issuer (GOVERNMENT, CORPORATE) for the allocation treemap; the rule's (or
    // null) clears it. Read at request time (GET /holdings `labels`), so nothing is revalued.
    if (!isin || !ISIN.test(isin)) return json(400, { error: "Invalid ISIN" });
    const inst = await repo.getInstrument(isin);
    if (!inst) return json(404, { error: "Unknown instrument" });
    const body = bodyOf(event) as { issuer?: unknown } | undefined;
    const wanted = body?.issuer ?? null;
    if (wanted !== null && !ISSUERS.includes(wanted as Issuer))
      return json(400, { error: `issuer: one of ${ISSUERS.join(", ")} (or null: the rule)` });
    const rule = defaultIssuer(inst);
    const issuer = wanted === null || wanted === rule ? undefined : (wanted as Issuer);
    const { PK: _p, SK: _s, GSI1PK: _g, GSI1SK: _gs, updatedAt: _u, issuer: _i, ...rest } = inst;
    if (issuer !== inst.issuer) await repo.putInstrument({ ...rest, ...(issuer ? { issuer } : {}) });
    return json(200, { isin, issuer: issuer ?? rule ?? null, set: !!issuer });
  },
  "PUT /instruments/{isin}/regions": async ({ event, isin }) => {
    // { regions }: the fund's split across world regions (% adding up to 100), typed from its factsheet, kept with
    // today's date; null removes it. Read at request time (GET /regions), so nothing is revalued.
    if (!isin || !ISIN.test(isin)) return json(400, { error: "Invalid ISIN" });
    const inst = await repo.getInstrument(isin);
    if (!inst) return json(404, { error: "Unknown instrument" });
    const body = bodyOf(event) as { regions?: unknown } | undefined;
    const { PK: _p, SK: _s, GSI1PK: _g, GSI1SK: _gs, updatedAt: _u, regions: _r, regionsAsOf: _ra, ...rest } = inst;
    if (body?.regions === null) {
      await repo.putInstrument(rest);
      return json(200, { isin, regions: null });
    }
    const parsed = RegionWeightsInput.safeParse(body?.regions);
    if (!parsed.success)
      return json(400, {
        error: `regions: ${parsed.error.issues.map((i) => `${i.path.join(".") || ""}${i.path.length ? ": " : ""}${i.message}`).join("; ")}`,
      });
    const kept: FundRegions = { regions: compactWeights(parsed.data), regionsAsOf: today() };
    await repo.putInstrument({ ...rest, ...kept });
    return json(200, { isin, ...kept });
  },
} satisfies Routes;
