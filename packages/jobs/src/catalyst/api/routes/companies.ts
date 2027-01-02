// The companies behind the bonds: the list, one company, its bonds' prices, and what is set on it.

import { today } from "@portfolio/core";
import { AgentEntityInput, markedEvents, type PricedBond, reactionTo } from "@portfolio/core/catalyst/index";
import { INDUSTRIES } from "@portfolio/core/catalyst/issuers/index";
import { z } from "zod";
import { analysisInputs, analysisOf } from "../../analysis.ts";
import { catalystRepo, queueCatalyst } from "../../context.ts";
import {
  type Entity,
  entityView,
  judgementGapsOf,
  paymentEventView,
  SwitchInput,
  scheduleView,
  stripKeys,
  switchEntity,
  trackOf,
} from "../data.ts";
import { isAgent, json, parseBody, pathParam, type Routes, userOf } from "../http.ts";

/** The oldest daily file the archive holds (the backfill reaches 2017). */
const PRICES_FROM = "2017-01-01";

const RULE_SETS = ["general", "developer", "contractor", "consumer", "collector", "leasing", "investment"] as const;

const EntityInput = z
  .object({
    shortName: z.string().trim().min(1).max(60),
    industry: z.enum(INDUSTRIES),
    financeRuleSet: z.enum(["collector", "leasing", "investment"]).nullable(),
    ruleSetOverride: z
      .object({ ruleSet: z.enum(RULE_SETS), reason: z.string().trim().min(1).max(300) })
      .strict()
      .nullable(),
    businessSummary: z.string().trim().min(1).max(1500),
    website: z.string().trim().max(200),
    financialsEntityId: z.string().min(1).max(40).nullable(),
  })
  .partial()
  .strict();

export const companiesRoutes = {
  "GET /catalyst/entities": async () => {
    // The companies behind bonds, with their names and how many bonds each has (listed and in all).
    const [entities, names, links, bonds] = await Promise.all([
      catalystRepo.listEntities(),
      catalystRepo.listNames(),
      catalystRepo.listLinks(),
      catalystRepo.listBonds(),
    ]);
    const status = new Map(bonds.map((b) => [b.isin, b.status]));
    // The latest judgement's date: only companies whose AI analysis was ever on have judgements.
    const judged = new Map(
      await Promise.all(
        entities
          .filter((e) => e.aiAnalysis)
          .map(
            async (e) =>
              [
                e.entityId,
                (await catalystRepo.listAnalysisHeads(e.entityId))
                  .map((a) => a.at)
                  .sort()
                  .at(-1) ?? null,
              ] as const,
          ),
      ),
    );
    return json(200, {
      entities: entities.map((e) => {
        const own = links.filter((l) => l.entityId === e.entityId);
        return {
          ...entityView(e),
          names: names.filter((n) => n.entityId === e.entityId).map((n) => n.name),
          bonds: own.length,
          listed: own.filter((l) => status.get(l.isin) === "listed").length,
          judgedAt: judged.get(e.entityId) ?? null,
        };
      }),
    });
  },

  "GET /catalyst/entities/{id}": async (event) => {
    const id = pathParam(event, "id");
    // Every read at once; the whole-table lists (bonds, links, names, terms, schedules) once, through analysisInputs.
    const [entity, inputs, years, filings, analyses, collected, documents, payments, exitsNow] = await Promise.all([
      catalystRepo.getEntity(id),
      analysisInputs(today()),
      catalystRepo.listYears(id),
      catalystRepo.listFilings(id),
      catalystRepo.listAnalyses(id),
      catalystRepo.listCollectedFigures(id),
      catalystRepo.listDocuments(id),
      catalystRepo.listPaymentEvents(id),
      catalystRepo.getExitsNow(),
    ]);
    if (!entity) return json(404, { error: `No company ${id}` });
    const own = new Set(inputs.links.filter((l) => l.entityId === id).map((l) => l.isin));
    const theirs = inputs.bonds.filter((b) => own.has(b.isin));
    const [analysis, track] = await Promise.all([
      analysisOf(entity, inputs, years),
      trackOf(theirs, entity.legalName, id, { payments, exitsNow }),
    ]);
    return json(200, {
      company: entityView(entity),
      analysis,
      years: years.map(({ PK: _p, SK: _s, lines, ...y }) => ({ ...y, lines: lines.length })),
      filings: filings.map(({ PK: _p, SK: _s, ...f }) => f),
      // Newest first.
      analyses: analyses.map(({ PK: _p, SK: _s, ...a }) => a).sort((a, b) => b.at.localeCompare(a.at)),
      collected: collected.map(({ PK: _p, SK: _s, ...c }) => c).sort((a, b) => b.at.localeCompare(a.at)),
      documents: documents.map(({ PK: _p, SK: _s, key: _k, ...d }) => d).sort((a, b) => b.date.localeCompare(a.date)),
      names: inputs.names.filter((n) => n.entityId === id).map(stripKeys),
      bonds: theirs.map((b) => ({
        isin: b.isin,
        code: b.code,
        status: b.status,
        maturity: b.maturity,
        segment: b.segment,
        ...(inputs.schedules.has(b.isin) ? { schedule: scheduleView(inputs.schedules.get(b.isin)!) } : {}),
      })),
      track: { company: entity.shortName, prefix: null, ...track },
      // What its reports say about payments, the retracted ones too (the track record reads the rest).
      events: payments.map(paymentEventView).sort((a, b) => b.date.localeCompare(a.date)),
      // What a judgement written now would miss (refused without --provisional).
      judgementGaps: await judgementGapsOf(id, {
        links: inputs.links,
        bonds: inputs.bonds,
        schedules: [...inputs.schedules.values()],
        payments,
      }),
    });
  },

  "GET /catalyst/entities/{id}/prices": async (event) => {
    // The company's bonds' prices on every traded session since the archive starts, its events and GPW's measures on
    // the day the market could react, and how its bonds moved after each (core/catalyst/eventPrices.ts).
    const id = pathParam(event, "id");
    const [entity, links, bonds, payments] = await Promise.all([
      catalystRepo.getEntity(id),
      catalystRepo.listLinks(),
      catalystRepo.listBonds(),
      catalystRepo.listPaymentEvents(id),
    ]);
    if (!entity) return json(404, { error: `No company ${id}` });
    const own = new Set(links.filter((l) => l.entityId === id).map((l) => l.isin));
    const theirs = bonds
      .filter((b) => own.has(b.isin))
      .sort((a, b) => (a.maturity ?? "").localeCompare(b.maturity ?? "") || a.code.localeCompare(b.code));
    const to = today();
    const priced: PricedBond[] = await Promise.all(
      theirs.map(async (b) => {
        const sessions = await catalystRepo.listSessions(b.isin, PRICES_FROM, to);
        // One market per bond: its GPW row when it has one (as the screen).
        const market = sessions.some((x) => x.market.startsWith("GPW"))
          ? (m: string) => m.startsWith("GPW")
          : () => true;
        const points = sessions
          .filter((x) => market(x.market) && x.trades > 0 && x.close !== null)
          .map((x) => ({ date: x.date, close: x.close! }));
        return { isin: b.isin, code: b.code, maturity: b.maturity, status: b.status, points };
      }),
    );
    const measures = (await Promise.all(theirs.map((b) => catalystRepo.listEvents(b.isin)))).flat();
    const codeOf = new Map(theirs.map((b) => [b.isin, b.code]));
    const marked = markedEvents(payments.map(paymentEventView), measures, (isin) => codeOf.get(isin));
    return json(200, {
      company: entity.shortName,
      bonds: priced,
      events: marked.map((e) => ({
        ...e,
        reaction: reactionTo(
          e.day,
          priced.filter((b) => !e.codes.length || e.codes.includes(b.code)),
        ),
      })),
    });
  },

  "PUT /catalyst/entities/{id}": async (event) => {
    const id = pathParam(event, "id");
    const raw = parseBody(event);
    // The agent describes a company, a lender's kind included; an override and the AI analysis switch are yours.
    const body = (isAgent(event) ? AgentEntityInput : EntityInput).safeParse(raw);
    if (!body.success) {
      const refused =
        isAgent(event) && raw && typeof raw === "object" && ("ruleSetOverride" in raw || "aiAnalysis" in raw);
      return json(refused ? 403 : 400, {
        error: refused
          ? "An override and the AI analysis switch are set in the app"
          : `body: ${body.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      });
    }
    const entity = await catalystRepo.getEntity(id);
    if (!entity) return json(404, { error: `No company ${id}` });
    // null clears a kind or an override.
    const { financeRuleSet, ruleSetOverride, financialsEntityId, ...set } = body.data as z.infer<typeof EntityInput>;
    if (financialsEntityId && !(await catalystRepo.getEntity(financialsEntityId)))
      return json(400, { error: `No company ${financialsEntityId}` });
    const next: Entity = {
      ...stripKeys(entity),
      ...set,
      ...(body.data.shortName ? { shortNameSet: true } : {}),
      updatedAt: new Date().toISOString(),
    };
    if (financeRuleSet === null) delete next.financeRuleSet;
    else if (financeRuleSet) next.financeRuleSet = financeRuleSet;
    if (ruleSetOverride === null) delete next.ruleSetOverride;
    else if (ruleSetOverride) next.ruleSetOverride = ruleSetOverride;
    if (financialsEntityId === null) delete next.financialsEntityId;
    else if (financialsEntityId) next.financialsEntityId = financialsEntityId;
    await queueCatalyst({ kind: "metrics" });
    await catalystRepo.putEntities([next]);
    return json(200, entityView(next));
  },

  "PUT /catalyst/entities/{id}/ai": async (event) => {
    const id = pathParam(event, "id");
    const body = SwitchInput.safeParse(parseBody(event));
    if (!body.success) return json(400, { error: "body: { on: boolean }" });
    return switchEntity(id, { on: body.data.on, by: userOf(event), at: new Date().toISOString() });
  },
} satisfies Routes;
