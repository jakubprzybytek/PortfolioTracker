// The analysis work: what needs doing, judgements, figures, payment events, and reports to download by hand.

import { randomUUID } from "node:crypto";
import { today } from "@portfolio/core";
import {
  AnalysisInput,
  ChecklistInput,
  CollectedFiguresInput,
  KnownInput,
  latestPeriod,
  PaymentEventInput,
  RetractInput,
  reviewedTo,
  workItems,
} from "@portfolio/core/catalyst/index";
import { catalystRepo } from "../../context.ts";
import { interimNeeds, judgementGapsOf, lenderByNameOf, outOfScope, paymentEventView, stripKeys } from "../data.ts";
import { isAgent, json, parseBody, pathParam, type Routes, userOf } from "../http.ts";

/** What needs doing (core/catalyst/agent.ts): the companies with AI analysis on, their years, judgements and measures. */
async function work() {
  const [entities, names, checklist, links, bonds, screen] = await Promise.all([
    catalystRepo.listEntities(),
    catalystRepo.listNames(),
    catalystRepo.listChecklist(),
    catalystRepo.listLinks(),
    catalystRepo.listBonds(),
    catalystRepo.listScreen(),
  ]);
  const on = entities.filter((e) => e.aiAnalysis?.on);
  const ids = [...new Set(on.flatMap((e) => [e.entityId, ...(e.financialsEntityId ? [e.financialsEntityId] : [])]))];
  // Only the fields used: a year's statement lines and a judgement's text are most of their items.
  const [years, judged, collected, measures, reviewed] = await Promise.all([
    Promise.all(
      ids.map(
        async (id) =>
          [
            id,
            (await catalystRepo.listYearHeads(id)).map((y) => ({
              periodEnd: y.periodEnd,
              scope: y.scope,
              months: y.months,
              importedAt: y.importedAt,
            })),
          ] as const,
      ),
    ),
    Promise.all(
      on.map(
        async (e) =>
          [
            e.entityId,
            (await catalystRepo.listAnalysisHeads(e.entityId))
              .sort((a, b) => a.at.localeCompare(b.at))
              .map((a) => ({ at: a.at, basedOn: a.basedOn }))
              .at(-1),
          ] as const,
      ),
    ),
    Promise.all(
      on.map(async (e) => [e.entityId, (await catalystRepo.listCollectedDates(e.entityId)).sort().at(-1)] as const),
    ),
    Promise.all(
      on.map(async (e) => {
        const own = links.filter((l) => l.entityId === e.entityId);
        const events = (await Promise.all(own.map((l) => catalystRepo.listEvents(l.isin)))).flat();
        return [e.entityId, events.filter((x) => x.signal === "distress" || x.signal === "attention")] as const;
      }),
    ),
    // The payment check: the date each company's current reports were read to.
    Promise.all(
      on.map(
        async (e) => [e.entityId, reviewedTo(await catalystRepo.listPaymentEvents(e.entityId)) ?? undefined] as const,
      ),
    ),
  ]);
  // Its bonds that have ended.
  const ended = new Map(
    on.map((e) => {
      const own = new Set(links.filter((l) => l.entityId === e.entityId).map((l) => l.isin));
      return [
        e.entityId,
        bonds
          .filter((b) => own.has(b.isin) && b.status === "ended")
          .map((b) => ({ code: b.code, lastSeen: b.lastSeen })),
      ] as const;
    }),
  );
  const needsInterim = interimNeeds(on, links, bonds, screen);
  const lenderByName = lenderByNameOf(names);
  const defined = <V>(pairs: readonly (readonly [string, V | undefined])[]) =>
    new Map(pairs.filter((p): p is readonly [string, V] => p[1] !== undefined));
  return workItems({
    today: today(),
    entities: on.map(stripKeys),
    names: names.map(stripKeys),
    years: new Map(years),
    judged: defined(judged),
    collected: defined(collected),
    checklist: checklist.map(stripKeys),
    measures: new Map(measures),
    reviewedTo: defined(reviewed),
    ended,
    lenderByName,
    needsInterim,
    outOfScope: (e) => outOfScope(e, lenderByName),
  });
}

export const judgementsRoutes = {
  "GET /catalyst/work": async () => json(200, { items: await work() }),

  "POST /catalyst/entities/{id}/analyses": async (event) => {
    // A judgement, append-only (the latest is shown); a dry run returns it without storing.
    const id = pathParam(event, "id");
    const body = AnalysisInput.safeParse(parseBody(event));
    if (!body.success)
      return json(400, {
        error: `body: ${body.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      });
    const entity = await catalystRepo.getEntity(id);
    if (!entity) return json(404, { error: `No company ${id}` });
    const { markdown, meta, dryRun, provisional } = body.data;
    // What it rests on: the latest full year stored now (a later one makes it stale in `catalyst work`).
    const basedOn = latestPeriod(await catalystRepo.listYears(entity.financialsEntityId ?? id));
    // What it would miss: the bonds' terms, the recent current reports. Refused, unless stored as provisional.
    const gaps = await judgementGapsOf(id);
    if (gaps.length && !provisional)
      return json(422, {
        error: `The judgement would miss: ${gaps.join("; ")}. Do that first, or store it as provisional (--provisional).`,
        gaps,
      });
    const item = {
      entityId: id,
      at: new Date().toISOString(),
      ...(basedOn ? { basedOn } : {}),
      markdown,
      by: isAgent(event) ? meta.model : userOf(event),
      source: isAgent(event) ? ("agent" as const) : ("you" as const),
      sources: meta.sources,
      redFlags: meta.redFlags,
      ...(meta.scorecard !== undefined ? { scorecard: meta.scorecard } : {}),
      ...(gaps.length ? { provisional: gaps } : {}),
    };
    if (!dryRun) await catalystRepo.putAnalyses([item]);
    return json(dryRun ? 200 : 201, { ...item, stored: !dryRun });
  },

  "POST /catalyst/entities/{id}/figures": async (event) => {
    // Figures collected from the web when there's no report (operating companies only, §9).
    const id = pathParam(event, "id");
    const body = CollectedFiguresInput.safeParse(parseBody(event));
    if (!body.success)
      return json(400, {
        error: `body: ${body.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      });
    const entity = await catalystRepo.getEntity(id);
    if (!entity) return json(404, { error: `No company ${id}` });
    if (entity.industry === "Finance" || entity.industry === "Municipal")
      return json(422, { error: "Collected figures are for operating companies only (§9)" });
    const { dryRun, ...data } = body.data;
    const item = { entityId: id, at: new Date().toISOString(), ...data, by: userOf(event), source: "agent" as const };
    if (!dryRun) await catalystRepo.putCollectedFigures([item]);
    return json(dryRun ? 200 : 201, { ...item, stored: !dryRun });
  },

  "POST /catalyst/entities/{id}/known": async (event) => {
    // Figures read by hand from a printed report, which `filings check` compares the stored years with.
    const id = pathParam(event, "id");
    const body = KnownInput.safeParse(parseBody(event));
    if (!body.success)
      return json(400, {
        error: `body: ${body.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      });
    if (!(await catalystRepo.getEntity(id))) return json(404, { error: `No company ${id}` });
    const item = { entityId: id, ...body.data, source: `${body.data.source} (${userOf(event)})` };
    await catalystRepo.putKnown([item]);
    return json(201, item);
  },

  "POST /catalyst/entities/{id}/events": async (event) => {
    // What a report says about the company: its bonds must be the company's, its document stored; one already
    // recorded (same kind, date and bonds; for a free `other` event, also the same text) isn't stored again. A dry run
    // returns it without storing.
    const id = pathParam(event, "id");
    const body = PaymentEventInput.safeParse(parseBody(event));
    if (!body.success)
      return json(400, {
        error: `body: ${body.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      });
    if (!(await catalystRepo.getEntity(id))) return json(404, { error: `No company ${id}` });
    const { dryRun, ...b } = body.data;
    if (b.date > today()) return json(422, { error: `date: ${b.date} is in the future` });
    if (b.published && b.published > today()) return json(422, { error: `published: ${b.published} is in the future` });
    const [links, documents, held] = await Promise.all([
      catalystRepo.listLinks(),
      catalystRepo.listDocuments(id),
      catalystRepo.listPaymentEvents(id),
    ]);
    const own = new Set(links.filter((l) => l.entityId === id).map((l) => l.isin));
    const foreign = b.isins.filter((i) => !own.has(i));
    if (foreign.length) return json(422, { error: `isins: not this company's bonds: ${foreign.join(", ")}` });
    if (b.documentSha && !documents.some((d) => d.sha256 === b.documentSha))
      return json(422, {
        error: `documentSha: no stored document ${b.documentSha.slice(0, 12)}… of ${id} (catalyst documents put first)`,
      });
    const isins = [...new Set(b.isins)].sort();
    const same = held.find(
      (e) =>
        !e.retracted &&
        e.kind === b.kind &&
        e.date === b.date &&
        e.isins.join() === isins.join() &&
        (b.kind !== "other" || e.text === b.text),
    );
    if (same) return json(200, { ...paymentEventView(same), stored: false, duplicate: true });
    const item = {
      entityId: id,
      id: randomUUID().slice(0, 8),
      ...b,
      isins,
      by: userOf(event),
      at: new Date().toISOString(),
    };
    if (!dryRun) await catalystRepo.putPaymentEvents([item]);
    return json(dryRun ? 200 : 201, { ...item, stored: !dryRun, duplicate: false });
  },

  "POST /catalyst/entities/{id}/events/{eventId}/retract": async (event) => {
    const id = pathParam(event, "id");
    const eventId = pathParam(event, "eventId");
    const body = RetractInput.safeParse(parseBody(event));
    if (!body.success)
      return json(400, {
        error: `body: ${body.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      });
    const held = (await catalystRepo.listPaymentEvents(id)).find((e) => e.id === eventId);
    if (!held) return json(404, { error: `No event ${eventId} of ${id}` });
    if (held.retracted) return json(200, { ...paymentEventView(held), stored: false });
    const { PK: _p, SK: _s, ...rest } = held;
    const item = { ...rest, retracted: { at: new Date().toISOString(), by: userOf(event), reason: body.data.reason } };
    if (!body.data.dryRun) await catalystRepo.putPaymentEvents([item]);
    return json(200, { ...item, stored: !body.data.dryRun });
  },

  "GET /catalyst/checklist": async () =>
    json(200, {
      checklist: (await catalystRepo.listChecklist())
        .map(stripKeys)
        .sort((a, b) => a.status.localeCompare(b.status) || a.entityId.localeCompare(b.entityId) || b.year - a.year),
    }),

  "PUT /catalyst/checklist/{id}/{year}/{scope}": async (event) => {
    // A report to download by hand from the KRS repository (the agent adds it), or its new state (you, as you go).
    const id = pathParam(event, "id");
    const year = Number(pathParam(event, "year"));
    const scope = pathParam(event, "scope");
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return json(400, { error: "year: four digits" });
    if (scope !== "group" && scope !== "single" && scope !== "any")
      return json(400, { error: "scope: group, single or any" });
    const body = ChecklistInput.safeParse(parseBody(event));
    if (!body.success)
      return json(400, {
        error: `body: ${body.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      });
    const entity = await catalystRepo.getEntity(id);
    if (!entity) return json(404, { error: `No company ${id}` });
    const before = (await catalystRepo.listChecklist()).find(
      (c) => c.entityId === id && c.year === year && c.scope === scope,
    );
    const where = body.data.where ?? before?.where ?? (entity.krs ? `KRS repository, KRS ${entity.krs}` : undefined);
    if (!where) return json(400, { error: "where: where the report can be found" });
    const item = {
      entityId: id,
      krs: entity.krs,
      year,
      scope: scope as "group" | "single" | "any",
      where,
      status: body.data.status ?? before?.status ?? ("missing" as const),
      ...(body.data.note ? { note: body.data.note } : before?.note ? { note: before.note } : {}),
      by: userOf(event),
      at: new Date().toISOString(),
    };
    await catalystRepo.putChecklist([item]);
    return json(200, item);
  },
} satisfies Routes;
