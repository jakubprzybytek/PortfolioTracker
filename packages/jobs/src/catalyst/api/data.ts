// What several topics' routes read or show.

import { addDays, today } from "@portfolio/core";
import {
  type AiSwitch,
  type CatalystBondItem,
  type CatalystEntityItem,
  type CatalystExitsNowItem,
  type CatalystLinkItem,
  type CatalystPaymentEventItem,
  type CatalystScheduleItem,
  issuerKey,
  judgementGaps,
  type PaymentEvent,
  reviewedTo,
  type TrackBond,
  trackRecord,
} from "@portfolio/core/catalyst/index";
import { financeRuleSetFor, isInFundamentalScope } from "@portfolio/core/catalyst/issuers/index";
import { z } from "zod";
import { catalystRepo } from "../context.ts";
import { json } from "./http.ts";

/** Whether a company is a lender of a known kind through CatalystViewer's name lists (scorecard.ts). */
export const lenderByNameOf = (names: { entityId: string | null; name: string }[]) => (id: string) =>
  names.some((n) => n.entityId === id && financeRuleSetFor(n.name));

/** Whether a company has no scorecard (banks, insurers, the State, municipalities, a lender of no known kind). */
export const outOfScope = (
  e: Pick<CatalystEntityItem, "entityId" | "industry" | "financeRuleSet" | "ruleSetOverride">,
  lenderByName: (id: string) => boolean,
) => !(e.financeRuleSet || e.ruleSetOverride || lenderByName(e.entityId)) && !isInFundamentalScope(e.industry);

/**
 * Who needs a half-year report (plan N8), and why: bonds due within 24 months, or debt service, liquidity or
 * refinancing yellow or red (the signals the metrics copied into its bonds' rows).
 */
export function interimNeeds(
  entities: { entityId: string }[],
  links: CatalystLinkItem[],
  bonds: CatalystBondItem[],
  screen: Awaited<ReturnType<typeof catalystRepo.listScreen>>,
): Map<string, string> {
  const in24 = addDays(today(), 730);
  const signalsOf = new Map(screen.flatMap((s) => (s.issuer ? [[s.isin, s.issuer] as const] : [])));
  const needsInterim = new Map<string, string>();
  for (const e of entities) {
    const own = new Set(links.filter((l) => l.entityId === e.entityId).map((l) => l.isin));
    const listed = bonds.filter((b) => own.has(b.isin) && b.status === "listed");
    const due = listed.filter((b) => b.maturity && b.maturity <= in24).map((b) => b.code);
    const signals = listed.map((b) => signalsOf.get(b.isin)).find(Boolean);
    const weak = (signals?.dimensions ?? [])
      .filter(
        (d) =>
          ["Debt Service", "Liquidity", "Refinancing"].includes(d.name) &&
          (d.signal === "yellow" || d.signal === "red"),
      )
      .map((d) => `${d.name.toLowerCase()} ${d.signal}`);
    const why = [...(due.length ? [`bonds due within 24 months: ${due.join(", ")}`] : []), ...weak];
    if (why.length) needsInterim.set(e.entityId, why.join("; "));
  }
  return needsInterim;
}

export const SwitchInput = z.object({ on: z.boolean() }).strict();

export const stripKeys = <T extends { PK: string; SK: string; GSI1PK: string; GSI1SK: string }>({
  PK: _p,
  SK: _s,
  GSI1PK: _g,
  GSI1SK: _gs,
  ...rest
}: T) => rest;

export type Entity = Omit<CatalystEntityItem, "PK" | "SK" | "GSI1PK" | "GSI1SK">;

/** The company as the views show it (AI analysis off unless switched on). */
export function entityView(e: Entity) {
  return {
    entityId: e.entityId,
    shortName: e.shortName,
    legalName: e.legalName,
    country: e.country,
    krs: e.krs,
    lei: e.lei,
    leiStatus: e.leiStatus,
    status: e.status,
    legalForm: e.legalForm,
    pkd: e.pkd ?? null,
    register: e.register ?? null,
    industry: e.industry ?? null,
    financeRuleSet: e.financeRuleSet ?? null,
    ruleSetOverride: e.ruleSetOverride ?? null,
    aiAnalysis: e.aiAnalysis ?? { on: false },
    businessSummary: e.businessSummary ?? null,
    website: e.website ?? null,
    financialsEntityId: e.financialsEntityId ?? null,
  };
}

/** A bond row's company fields. */
export function company(e: Entity | undefined, entityBy: Map<string, Entity>) {
  // A financing vehicle's group: the bond table lists the vehicle's bonds under it.
  const group = e?.financialsEntityId ? entityBy.get(e.financialsEntityId) : undefined;
  return e
    ? {
        entityId: e.entityId,
        issuerShort: e.shortName,
        issuerLegal: e.legalName,
        ...(group ? { groupId: group.entityId, groupShort: group.shortName } : {}),
        aiAnalysis: e.aiAnalysis?.on ?? false,
        ...(e.aiAnalysis && !e.aiAnalysis.on ? { aiOffSince: e.aiAnalysis.at.slice(0, 10) } : {}),
        ...(e.industry ? { industry: e.industry } : {}),
      }
    : {};
}

export async function switchEntity(entityId: string, ai: AiSwitch) {
  const entity = await catalystRepo.getEntity(entityId);
  if (!entity) return json(404, { error: `No company ${entityId}` });
  await catalystRepo.putEntities([{ ...stripKeys(entity), aiAnalysis: ai, updatedAt: ai.at }]);
  return json(200, { entityId, aiAnalysis: ai });
}

/** The track record of a set of bonds (core/catalyst/trackRecord.ts), each with its GPW measures and last close. */
/** `read`: what the caller has already read (the company's payment events, the measures in force). */
export async function trackOf(
  group: CatalystBondItem[],
  issuer: string | undefined,
  entityId?: string,
  read: { payments?: CatalystPaymentEventItem[]; exitsNow?: CatalystExitsNowItem | undefined } = {},
) {
  const [exitsNow, reported] = await Promise.all([
    "exitsNow" in read ? read.exitsNow : catalystRepo.getExitsNow(),
    read.payments ?? (entityId ? catalystRepo.listPaymentEvents(entityId) : Promise.resolve([])),
  ]);
  const bonds: TrackBond[] = await Promise.all(
    group.map(async (b) => {
      const [events, last] = await Promise.all([
        catalystRepo.listEvents(b.isin),
        b.status === "ended" ? catalystRepo.lastSession(b.isin) : Promise.resolve(undefined),
      ]);
      return {
        isin: b.isin,
        code: b.code,
        maturity: b.maturity,
        status: b.status,
        firstSeen: b.firstSeen,
        lastSeen: b.lastSeen,
        lastClose: last?.close ?? null,
        events: events.map((e) => ({ published: e.published, action: e.action, reason: e.reason, signal: e.signal })),
      };
    }),
  );
  const markings = issuer
    ? (exitsNow?.marked ?? []).filter((m) => issuerKey(m.issuer) === issuerKey(issuer)).map((m) => m.marking)
    : [];
  return trackRecord(bonds, today(), markings, reported.map(paymentEventView));
}

/** A stored payment event without its keys. */
/** A schedule as the API shows it. */
export const scheduleView = (s: {
  issuedNominal: number;
  instalments: { date: string; nominalAfter: number }[];
  source: string;
  documentSha: string;
  quote: string;
  by: string;
  at: string;
}) => ({
  issuedNominal: s.issuedNominal,
  instalments: s.instalments,
  source: s.source,
  documentSha: s.documentSha,
  quote: s.quote,
  by: s.by,
  at: s.at,
});

/** What a judgement of the company written now would miss (core/catalyst/agent.ts, judgementGaps). */
/** `read`: the lists the caller has already read. */
export async function judgementGapsOf(
  entityId: string,
  read?: {
    links: CatalystLinkItem[];
    bonds: CatalystBondItem[];
    schedules: CatalystScheduleItem[];
    payments: CatalystPaymentEventItem[];
  },
): Promise<string[]> {
  const [links, bonds, schedules, events] = read
    ? [read.links, read.bonds, read.schedules, read.payments]
    : await Promise.all([
        catalystRepo.listLinks(),
        catalystRepo.listBonds(),
        catalystRepo.listSchedules(),
        catalystRepo.listPaymentEvents(entityId),
      ]);
  const own = new Set(links.filter((l) => l.entityId === entityId).map((l) => l.isin));
  const listed = bonds
    .filter((b) => own.has(b.isin) && b.status === "listed")
    .map((b) => ({ isin: b.isin, code: b.code }));
  // The reports due, as `catalyst work` lists them: for a company with a scorecard of its own (not a financing vehicle).
  const [entity, names, screen] = await Promise.all([
    catalystRepo.getEntity(entityId),
    catalystRepo.listNames(),
    catalystRepo.listScreen(),
  ]);
  const scored = entity && !entity.financialsEntityId && !outOfScope(entity, lenderByNameOf(names));
  const years = scored
    ? (await catalystRepo.listYearHeads(entityId)).map((y) => ({ periodEnd: y.periodEnd, months: y.months }))
    : undefined;
  const needsInterim = scored ? interimNeeds([entity], links, bonds, screen).get(entityId) : undefined;
  return judgementGaps({
    listed,
    schedules: new Set(schedules.map((s) => s.isin)),
    reviewedTo: reviewedTo(events),
    today: today(),
    ...(years ? { years } : {}),
    ...(needsInterim ? { needsInterim } : {}),
  });
}

export function paymentEventView<T extends PaymentEvent & { PK: string; SK: string }>({
  PK: _p,
  SK: _s,
  ...e
}: T): Omit<T, "PK" | "SK"> {
  return e;
}
