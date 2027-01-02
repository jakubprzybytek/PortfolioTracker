// Access to the Catalyst module's table (docs/catalyst.md, "Storage"). Separate from PT's Repository: the module's
// functions link only this table.

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  BatchWriteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  type QueryCommandInput,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { InterestPeriod } from "../bonds/couponPeriods.ts";
import type { IsoDate } from "../dates.ts";
import { JobRunStore } from "../db/jobRuns.ts";
import type { FinancialYear } from "./financials.ts";
import {
  type CatalystAnalysisItem,
  type CatalystBondItem,
  type CatalystChecklistItem,
  type CatalystCollectedFiguresItem,
  type CatalystCouponItem,
  type CatalystCurveItem,
  type CatalystDayItem,
  type CatalystDocumentItem,
  type CatalystEntityItem,
  type CatalystEventItem,
  type CatalystExitsNowItem,
  type CatalystFilingItem,
  type CatalystKnownItem,
  type CatalystLinkItem,
  type CatalystMarkingItem,
  type CatalystNameItem,
  type CatalystPaymentEventItem,
  type CatalystPremiumIndexItem,
  type CatalystPremiumsItem,
  type CatalystQuoteDayItem,
  type CatalystQuoteItem,
  type CatalystScheduleItem,
  type CatalystScreenItem,
  type CatalystSessionItem,
  type CatalystTermsItem,
  type CatalystYearItem,
  catalystKeys,
} from "./items.ts";
import type { BondPremiums, PremiumIndex } from "./premiums.ts";
import type { ScreenRow } from "./screen.ts";
import { correctedTerms } from "./terms.ts";

/** Reads only these attributes (names escaped: some, like `scope`, are reserved words). */
function projection(fields: string[]): Pick<QueryCommandInput, "ProjectionExpression" | "ExpressionAttributeNames"> {
  return {
    ProjectionExpression: fields.map((_, i) => `#p${i}`).join(", "),
    ExpressionAttributeNames: Object.fromEntries(fields.map((f, i) => [`#p${i}`, f])),
  };
}

/** Batches of 25 written at once, at most. */
const BATCH_WRITES_AT_ONCE = 4;

export class CatalystRepository {
  private readonly doc: DynamoDBDocumentClient;
  private readonly table: () => string;
  /** The Catalyst jobs' runs (JOB#/RUN# items in this table). */
  readonly jobRuns: JobRunStore;

  /** `table`: the table's name, read on every call. */
  constructor(table: () => string, client: DynamoDBClient = new DynamoDBClient({})) {
    this.table = table;
    this.doc = DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });
    this.jobRuns = new JobRunStore(this.doc, table);
  }

  getBond(isin: string): Promise<CatalystBondItem | undefined> {
    return this.doc
      .send(new GetCommand({ TableName: this.table(), Key: catalystKeys.bond(isin) }))
      .then((r) => r.Item as CatalystBondItem | undefined);
  }

  /** Every bond ever seen (listed, suspended and ended). */
  listBonds(): Promise<CatalystBondItem[]> {
    return this.queryAll<CatalystBondItem>({
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :t",
      ExpressionAttributeValues: { ":t": "BOND" },
    });
  }

  /** How many bonds the table holds (counted on the index, no items read back). */
  async countBonds(): Promise<number> {
    let count = 0;
    let ExclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const res = await this.doc.send(
        new QueryCommand({
          TableName: this.table(),
          IndexName: "GSI1",
          KeyConditionExpression: "GSI1PK = :t",
          ExpressionAttributeValues: { ":t": "BOND" },
          Select: "COUNT",
          ExclusiveStartKey,
        }),
      );
      count += res.Count ?? 0;
      ExclusiveStartKey = res.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return count;
  }

  putBonds(items: Omit<CatalystBondItem, "PK" | "SK" | "GSI1PK" | "GSI1SK" | "updatedAt">[]): Promise<number> {
    const updatedAt = new Date().toISOString();
    return this.batchPut(
      items.map((b) => ({ ...catalystKeys.bond(b.isin), GSI1PK: "BOND", GSI1SK: b.code, ...b, updatedAt })),
    );
  }

  putSessions(items: Omit<CatalystSessionItem, "PK" | "SK">[]): Promise<number> {
    return this.batchPut(items.map((s) => ({ ...catalystKeys.session(s.isin, s.date, s.market), ...s })));
  }

  /** A bond's sessions from `from` to `to` (inclusive), every market, oldest first. */
  listSessions(isin: string, from: IsoDate, to: IsoDate): Promise<CatalystSessionItem[]> {
    return this.queryAll<CatalystSessionItem>({
      KeyConditionExpression: "PK = :pk AND SK BETWEEN :from AND :to",
      ExpressionAttributeValues: { ":pk": `BOND#${isin}`, ":from": `D#${from}`, ":to": `D#${to}#~` },
    });
  }

  putQuotes(items: Omit<CatalystQuoteItem, "PK" | "SK">[]): Promise<number> {
    return this.batchPut(items.map((q) => ({ ...catalystKeys.quote(q.isin, q.date, q.market), ...q })));
  }

  /** Bonds whose code starts with `prefix` (one query on the index): an issuer's bonds until companies are known. */
  listBondsByPrefix(prefix: string): Promise<CatalystBondItem[]> {
    return this.queryAll<CatalystBondItem>({
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :t AND begins_with(GSI1SK, :p)",
      ExpressionAttributeValues: { ":t": "BOND", ":p": prefix },
    });
  }

  /** A bond's last session (any market), or undefined. */
  async lastSession(isin: string): Promise<CatalystSessionItem | undefined> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.table(),
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :d)",
        ExpressionAttributeValues: { ":pk": `BOND#${isin}`, ":d": "D#" },
        ScanIndexForward: false,
        Limit: 1,
      }),
    );
    return res.Items?.[0] as CatalystSessionItem | undefined;
  }

  putEvents(items: Omit<CatalystEventItem, "PK" | "SK">[]): Promise<number> {
    return this.batchPut(items.map((e) => ({ ...catalystKeys.event(e.isin, e.published, e.action), ...e })));
  }

  /** A bond's GPW measures, oldest first. */
  listEvents(isin: string): Promise<CatalystEventItem[]> {
    return this.queryAll<CatalystEventItem>({
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :e)",
      ExpressionAttributeValues: { ":pk": `BOND#${isin}`, ":e": "EVENT#" },
    });
  }

  listMarkings(): Promise<CatalystMarkingItem[]> {
    return this.queryAll<CatalystMarkingItem>({
      KeyConditionExpression: "PK = :pk",
      ExpressionAttributeValues: { ":pk": "MARKS" },
    });
  }

  putMarkings(items: Omit<CatalystMarkingItem, "PK" | "SK">[]): Promise<number> {
    return this.batchPut(items.map((m) => ({ ...catalystKeys.marking(m.issuer, m.marking), ...m })));
  }

  getExitsNow(): Promise<CatalystExitsNowItem | undefined> {
    return this.doc
      .send(new GetCommand({ TableName: this.table(), Key: catalystKeys.exitsNow() }))
      .then((r) => r.Item as CatalystExitsNowItem | undefined);
  }

  async putExitsNow(item: Omit<CatalystExitsNowItem, "PK" | "SK">): Promise<void> {
    await this.doc.send(new PutCommand({ TableName: this.table(), Item: { ...catalystKeys.exitsNow(), ...item } }));
  }

  /** Every bond's issuer link (one query on the index). */
  listLinks(): Promise<CatalystLinkItem[]> {
    return this.queryAll<CatalystLinkItem>({
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :t",
      ExpressionAttributeValues: { ":t": "LINK" },
    });
  }

  getLink(isin: string): Promise<CatalystLinkItem | undefined> {
    return this.doc
      .send(new GetCommand({ TableName: this.table(), Key: catalystKeys.link(isin) }))
      .then((r) => r.Item as CatalystLinkItem | undefined);
  }

  putLinks(items: Omit<CatalystLinkItem, "PK" | "SK" | "GSI1PK" | "GSI1SK">[]): Promise<number> {
    return this.batchPut(items.map((l) => ({ ...catalystKeys.link(l.isin), GSI1PK: "LINK", GSI1SK: l.isin, ...l })));
  }

  listNames(): Promise<CatalystNameItem[]> {
    return this.queryAll<CatalystNameItem>({
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :t",
      ExpressionAttributeValues: { ":t": "NAME" },
    });
  }

  getName(name: string): Promise<CatalystNameItem | undefined> {
    return this.doc
      .send(new GetCommand({ TableName: this.table(), Key: catalystKeys.name(name) }))
      .then((r) => r.Item as CatalystNameItem | undefined);
  }

  putNames(items: Omit<CatalystNameItem, "PK" | "SK" | "GSI1PK" | "GSI1SK">[]): Promise<number> {
    return this.batchPut(items.map((n) => ({ ...catalystKeys.name(n.name), GSI1PK: "NAME", GSI1SK: n.name, ...n })));
  }

  listEntities(): Promise<CatalystEntityItem[]> {
    return this.queryAll<CatalystEntityItem>({
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :t",
      ExpressionAttributeValues: { ":t": "ENTITY" },
    });
  }

  getEntity(entityId: string): Promise<CatalystEntityItem | undefined> {
    return this.doc
      .send(new GetCommand({ TableName: this.table(), Key: catalystKeys.entity(entityId) }))
      .then((r) => r.Item as CatalystEntityItem | undefined);
  }

  putEntities(items: Omit<CatalystEntityItem, "PK" | "SK" | "GSI1PK" | "GSI1SK">[]): Promise<number> {
    return this.batchPut(
      items.map((e) => ({ ...catalystKeys.entity(e.entityId), GSI1PK: "ENTITY", GSI1SK: e.shortName, ...e })),
    );
  }

  /** A company's financial years (current versions), oldest first. */
  listYears(entityId: string): Promise<CatalystYearItem[]> {
    return this.queryAll<CatalystYearItem>({
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :f)",
      ExpressionAttributeValues: { ":pk": `ENTITY#${entityId}`, ":f": "FIN#" },
    });
  }

  /** Stores years; `replaced` rows are kept under FINOLD#. */
  /** A company's financial years without their statement lines: what's stored, not the figures (`catalyst work`). */
  listYearHeads(entityId: string): Promise<Pick<CatalystYearItem, "periodEnd" | "scope" | "months" | "importedAt">[]> {
    return this.queryAll({
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :f)",
      ExpressionAttributeValues: { ":pk": `ENTITY#${entityId}`, ":f": "FIN#" },
      ...projection(["periodEnd", "scope", "months", "importedAt"]),
    });
  }

  async putYears(rows: FinancialYear[], replaced: FinancialYear[] = []): Promise<number> {
    const items = [
      ...replaced.map((r) => ({ ...r, ...catalystKeys.replacedYear(r.entityId, r.period, r.importedAt) })),
      ...rows.map((r) => ({ ...r, ...catalystKeys.year(r.entityId, r.period) })),
    ];
    return this.batchPut(items);
  }

  listFilings(entityId: string): Promise<CatalystFilingItem[]> {
    return this.queryAll<CatalystFilingItem>({
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :f)",
      ExpressionAttributeValues: { ":pk": `ENTITY#${entityId}`, ":f": "FILING#" },
    });
  }

  async putFiling(item: Omit<CatalystFilingItem, "PK" | "SK">): Promise<void> {
    await this.doc.send(
      new PutCommand({
        TableName: this.table(),
        Item: { ...catalystKeys.filing(item.entityId, item.sha256), ...item },
      }),
    );
  }

  /** A company's judgements, oldest first (the last is the latest). */
  listAnalyses(entityId: string): Promise<CatalystAnalysisItem[]> {
    return this.queryAll<CatalystAnalysisItem>({
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :a)",
      ExpressionAttributeValues: { ":pk": `ENTITY#${entityId}`, ":a": "ANALYSIS#" },
    });
  }

  /** A company's judgements without their text, oldest first. */
  listAnalysisHeads(entityId: string): Promise<Pick<CatalystAnalysisItem, "at" | "basedOn">[]> {
    return this.queryAll({
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :a)",
      ExpressionAttributeValues: { ":pk": `ENTITY#${entityId}`, ":a": "ANALYSIS#" },
      ...projection(["at", "basedOn"]),
    });
  }

  putAnalyses(items: Omit<CatalystAnalysisItem, "PK" | "SK">[]): Promise<number> {
    return this.batchPut(items.map((a) => ({ ...catalystKeys.analysis(a.entityId, a.at), ...a })));
  }

  listCollectedFigures(entityId: string): Promise<CatalystCollectedFiguresItem[]> {
    return this.queryAll<CatalystCollectedFiguresItem>({
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :a)",
      ExpressionAttributeValues: { ":pk": `ENTITY#${entityId}`, ":a": "AIFIG#" },
    });
  }

  /** When figures were collected for a company, oldest first. */
  async listCollectedDates(entityId: string): Promise<string[]> {
    const items = await this.queryAll<{ at: string }>({
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :a)",
      ExpressionAttributeValues: { ":pk": `ENTITY#${entityId}`, ":a": "AIFIG#" },
      ...projection(["at"]),
    });
    return items.map((i) => i.at);
  }

  putCollectedFigures(items: Omit<CatalystCollectedFiguresItem, "PK" | "SK">[]): Promise<number> {
    return this.batchPut(items.map((a) => ({ ...catalystKeys.collected(a.entityId, a.at), ...a })));
  }

  listDocuments(entityId: string): Promise<CatalystDocumentItem[]> {
    return this.queryAll<CatalystDocumentItem>({
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :d)",
      ExpressionAttributeValues: { ":pk": `ENTITY#${entityId}`, ":d": "DOC#" },
    });
  }

  /** A company's payment events, the retracted ones included, oldest first. */
  listPaymentEvents(entityId: string): Promise<CatalystPaymentEventItem[]> {
    return this.queryAll<CatalystPaymentEventItem>({
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :d)",
      ExpressionAttributeValues: { ":pk": `ENTITY#${entityId}`, ":d": "PAY#" },
    });
  }

  putPaymentEvents(items: Omit<CatalystPaymentEventItem, "PK" | "SK">[]): Promise<number> {
    return this.batchPut(items.map((e) => ({ ...catalystKeys.paymentEvent(e.entityId, e.date, e.id), ...e })));
  }

  putDocuments(items: Omit<CatalystDocumentItem, "PK" | "SK">[]): Promise<number> {
    return this.batchPut(items.map((d) => ({ ...catalystKeys.document(d.entityId, d.sha256), ...d })));
  }

  listChecklist(): Promise<CatalystChecklistItem[]> {
    return this.queryAll<CatalystChecklistItem>({
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :t",
      ExpressionAttributeValues: { ":t": "CHECK" },
    });
  }

  putChecklist(items: Omit<CatalystChecklistItem, "PK" | "SK" | "GSI1PK" | "GSI1SK">[]): Promise<number> {
    return this.batchPut(
      items.map((c) => ({
        ...catalystKeys.check(c.entityId, c.year, c.scope),
        GSI1PK: "CHECK",
        GSI1SK: `${c.status}#${c.entityId}#${c.year}`,
        ...c,
      })),
    );
  }

  listKnown(): Promise<CatalystKnownItem[]> {
    return this.queryAll<CatalystKnownItem>({
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :t",
      ExpressionAttributeValues: { ":t": "KNOWN" },
    });
  }

  putKnown(items: Omit<CatalystKnownItem, "PK" | "SK" | "GSI1PK" | "GSI1SK">[]): Promise<number> {
    return this.batchPut(
      items.map((k) => ({
        ...catalystKeys.known(k.entityId, k.period),
        GSI1PK: "KNOWN",
        GSI1SK: `${k.entityId}#${k.period}`,
        ...k,
      })),
    );
  }

  /** Every bond's terms (one query on the index). */
  listTerms(): Promise<CatalystTermsItem[]> {
    return this.queryAll<CatalystTermsItem>({
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :t",
      ExpressionAttributeValues: { ":t": "TERMS" },
    }).then((ts) => ts.map(correctedTerms));
  }

  getTerms(isin: string): Promise<CatalystTermsItem | undefined> {
    return this.doc
      .send(new GetCommand({ TableName: this.table(), Key: catalystKeys.terms(isin) }))
      .then((r) => (r.Item ? correctedTerms(r.Item as CatalystTermsItem) : undefined));
  }

  async putTerms(item: Omit<CatalystTermsItem, "PK" | "SK" | "GSI1PK" | "GSI1SK">): Promise<void> {
    await this.doc.send(
      new PutCommand({
        TableName: this.table(),
        Item: { ...catalystKeys.terms(item.isin), GSI1PK: "TERMS", GSI1SK: item.isin, ...item },
      }),
    );
  }

  /** Every bond's amortization schedule (one query on the index). */
  listSchedules(): Promise<CatalystScheduleItem[]> {
    return this.queryAll<CatalystScheduleItem>({
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :t",
      ExpressionAttributeValues: { ":t": "SCHEDULE" },
    });
  }

  async putSchedule(item: Omit<CatalystScheduleItem, "PK" | "SK" | "GSI1PK" | "GSI1SK">): Promise<void> {
    await this.doc.send(
      new PutCommand({
        TableName: this.table(),
        Item: { ...catalystKeys.schedule(item.isin), GSI1PK: "SCHEDULE", GSI1SK: item.isin, ...item },
      }),
    );
  }

  /** A bond's interest periods, oldest first. */
  async listCoupons(isin: string): Promise<InterestPeriod[]> {
    const items = await this.queryAll<CatalystCouponItem>({
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :c)",
      ExpressionAttributeValues: { ":pk": `BOND#${isin}`, ":c": "COUPON#" },
    });
    return items.map(({ PK: _p, SK: _s, updatedAt: _u, ...p }) => p);
  }

  putCoupons(periods: InterestPeriod[]): Promise<number> {
    const updatedAt = new Date().toISOString();
    return this.batchPut(periods.map((p) => ({ ...catalystKeys.coupon(p.isin, p.start), ...p, updatedAt })));
  }

  /** Every screen row (one query on the index; ended bonds' last rows too: the bond's status decides). */
  listScreen(): Promise<CatalystScreenItem[]> {
    return this.queryAll<CatalystScreenItem>({
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :t",
      ExpressionAttributeValues: { ":t": "SCREEN" },
    });
  }

  /** One bond's screen row. */
  getScreen(isin: string): Promise<CatalystScreenItem | undefined> {
    return this.doc
      .send(new GetCommand({ TableName: this.table(), Key: catalystKeys.screen(isin) }))
      .then((r) => r.Item as CatalystScreenItem | undefined);
  }

  putScreen(rows: ScreenRow[]): Promise<number> {
    const computedAt = new Date().toISOString();
    return this.batchPut(
      rows.map((r) => ({ ...catalystKeys.screen(r.isin), GSI1PK: "SCREEN", GSI1SK: r.code, ...r, computedAt })),
    );
  }

  async putCurve(item: Omit<CatalystCurveItem, "PK" | "SK">): Promise<void> {
    await this.doc.send(
      new PutCommand({ TableName: this.table(), Item: { ...catalystKeys.curve(item.date), ...item } }),
    );
  }

  /** Curves of many sessions at once (the premium history's backfill). */
  putCurves(items: Omit<CatalystCurveItem, "PK" | "SK">[]): Promise<number> {
    return this.batchPut(items.map((c) => ({ ...catalystKeys.curve(c.date), ...c })));
  }

  /** The curves of the sessions from `from` to `to`, oldest first. */
  listCurves(from: IsoDate, to: IsoDate): Promise<CatalystCurveItem[]> {
    return this.queryAll<CatalystCurveItem>({
      KeyConditionExpression: "PK = :pk AND SK BETWEEN :from AND :to",
      ExpressionAttributeValues: { ":pk": "CURVE#PLGOV", ":from": from, ":to": to },
    });
  }

  /** Bonds' premium histories (replaces them whole). */
  putPremiums(items: BondPremiums[]): Promise<number> {
    const computedAt = new Date().toISOString();
    return this.batchPut(
      items.map((p) => ({ ...catalystKeys.premiums(p.isin), GSI1PK: "PREMIUMS", GSI1SK: p.isin, ...p, computedAt })),
    );
  }

  getPremiums(isin: string): Promise<CatalystPremiumsItem | undefined> {
    return this.doc
      .send(new GetCommand({ TableName: this.table(), Key: catalystKeys.premiums(isin) }))
      .then((r) => r.Item as CatalystPremiumsItem | undefined);
  }

  /** Every bond's premium history (one query on the index). */
  listPremiums(): Promise<CatalystPremiumsItem[]> {
    return this.queryAll<CatalystPremiumsItem>({
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :t",
      ExpressionAttributeValues: { ":t": "PREMIUMS" },
    });
  }

  /**
   * A session's premium added to a bond's history (the daily metrics): one entry of its map, or the item when the bond
   * has none yet.
   */
  async addPremium(isin: string, basis: BondPremiums["basis"], date: IsoDate, premium: number): Promise<void> {
    const computedAt = new Date().toISOString();
    try {
      await this.doc.send(
        new UpdateCommand({
          TableName: this.table(),
          Key: catalystKeys.premiums(isin),
          UpdateExpression: "SET #points.#d = :p, #basis = :b, computedAt = :at",
          ConditionExpression: "attribute_exists(#points)",
          ExpressionAttributeNames: { "#points": "points", "#d": date, "#basis": "basis" },
          ExpressionAttributeValues: { ":p": premium, ":b": basis, ":at": computedAt },
        }),
      );
    } catch (err) {
      if ((err as { name?: string }).name !== "ConditionalCheckFailedException") throw err;
      await this.putPremiums([{ isin, basis, points: { [date]: premium } }]);
    }
  }

  /** Market index items (replaces them whole). */
  putPremiumIndex(items: PremiumIndex[]): Promise<number> {
    const computedAt = new Date().toISOString();
    return this.batchPut(items.map((x) => ({ ...catalystKeys.premiumIndex(x.date), ...x, computedAt })));
  }

  /** The market index from `from` to `to`, oldest first. */
  listPremiumIndex(from: IsoDate, to: IsoDate): Promise<CatalystPremiumIndexItem[]> {
    return this.queryAll<CatalystPremiumIndexItem>({
      KeyConditionExpression: "PK = :pk AND SK BETWEEN :from AND :to",
      ExpressionAttributeValues: { ":pk": "PREMIUM_INDEX", ":from": from, ":to": to },
    });
  }

  /** The latest curve, if any. */
  async latestCurve(): Promise<CatalystCurveItem | undefined> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.table(),
        KeyConditionExpression: "PK = :pk",
        ExpressionAttributeValues: { ":pk": "CURVE#PLGOV" },
        ScanIndexForward: false,
        Limit: 1,
      }),
    );
    return res.Items?.[0] as CatalystCurveItem | undefined;
  }

  async getSetting<T>(name: string): Promise<T | undefined> {
    const res = await this.doc.send(new GetCommand({ TableName: this.table(), Key: catalystKeys.setting(name) }));
    return res.Item?.["value"] as T | undefined;
  }

  async putSetting(name: string, value: unknown): Promise<void> {
    await this.doc.send(
      new PutCommand({
        TableName: this.table(),
        Item: { ...catalystKeys.setting(name), value, updatedAt: new Date().toISOString() },
      }),
    );
  }

  /**
   * Sets one field of a stored setting's value, only while its `hash` is still `hash`: a token replaced or revoked
   * meanwhile stays so (a read-then-put would write the old one back). Does nothing otherwise.
   */
  async setSettingFieldIfHash(name: string, hash: string, field: string, value: unknown): Promise<void> {
    try {
      await this.doc.send(
        new UpdateCommand({
          TableName: this.table(),
          Key: catalystKeys.setting(name),
          UpdateExpression: "SET #v.#f = :x",
          ConditionExpression: "#v.#h = :h",
          ExpressionAttributeNames: { "#v": "value", "#f": field, "#h": "hash" },
          ExpressionAttributeValues: { ":x": value, ":h": hash },
        }),
      );
    } catch (e) {
      if ((e as Error).name !== "ConditionalCheckFailedException") throw e;
    }
  }

  /**
   * Sets one field of the entry at `index` of a stored setting's list, only while that entry's `hash` is still `hash`:
   * a token revoked or moved meanwhile isn't written back. Does nothing otherwise.
   */
  async setSettingListFieldIfHash(
    name: string,
    index: number,
    hash: string,
    field: string,
    value: unknown,
  ): Promise<void> {
    if (!Number.isInteger(index) || index < 0) return;
    try {
      await this.doc.send(
        new UpdateCommand({
          TableName: this.table(),
          Key: catalystKeys.setting(name),
          UpdateExpression: `SET #v[${index}].#f = :x`,
          ConditionExpression: `#v[${index}].#h = :h`,
          ExpressionAttributeNames: { "#v": "value", "#f": field, "#h": "hash" },
          ExpressionAttributeValues: { ":x": value, ":h": hash },
        }),
      );
    } catch (e) {
      if ((e as Error).name !== "ConditionalCheckFailedException") throw e;
    }
  }

  getQuoteDay(date: IsoDate): Promise<CatalystQuoteDayItem | undefined> {
    return this.doc
      .send(new GetCommand({ TableName: this.table(), Key: catalystKeys.quoteDay(date) }))
      .then((r) => r.Item as CatalystQuoteDayItem | undefined);
  }

  async putQuoteDay(item: Omit<CatalystQuoteDayItem, "PK" | "SK">): Promise<void> {
    await this.doc.send(
      new PutCommand({ TableName: this.table(), Item: { ...catalystKeys.quoteDay(item.date), ...item } }),
    );
  }

  /** A bond's end-of-session quotes from `from` to `to` (inclusive), every market, oldest first. */
  listQuotes(isin: string, from: IsoDate, to: IsoDate): Promise<CatalystQuoteItem[]> {
    return this.queryAll<CatalystQuoteItem>({
      KeyConditionExpression: "PK = :pk AND SK BETWEEN :from AND :to",
      ExpressionAttributeValues: { ":pk": `BOND#${isin}`, ":from": `Q#${from}`, ":to": `Q#${to}#~` },
    });
  }

  /** The sessions loaded from `from` to `to` (inclusive), oldest first. */
  listDays(from: IsoDate, to: IsoDate): Promise<CatalystDayItem[]> {
    return this.queryAll<CatalystDayItem>({
      KeyConditionExpression: "PK = :pk AND SK BETWEEN :from AND :to",
      ExpressionAttributeValues: { ":pk": "DAYS", ":from": from, ":to": to },
    });
  }

  /** The latest session loaded, if any. */
  async latestDay(): Promise<CatalystDayItem | undefined> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.table(),
        KeyConditionExpression: "PK = :pk",
        ExpressionAttributeValues: { ":pk": "DAYS" },
        ScanIndexForward: false,
        Limit: 1,
      }),
    );
    return res.Items?.[0] as CatalystDayItem | undefined;
  }

  async putDay(item: Omit<CatalystDayItem, "PK" | "SK">): Promise<void> {
    await this.doc.send(new PutCommand({ TableName: this.table(), Item: { ...catalystKeys.day(item.date), ...item } }));
  }

  private async queryAll<T>(input: Omit<QueryCommandInput, "TableName">): Promise<T[]> {
    const out: T[] = [];
    let ExclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const res = await this.doc.send(new QueryCommand({ TableName: this.table(), ...input, ExclusiveStartKey }));
      out.push(...((res.Items ?? []) as T[]));
      ExclusiveStartKey = res.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return out;
  }

  /** Writes in batches of 25, a few at once, retrying unprocessed items. Returns the number of items written. */
  private async batchPut(items: object[]): Promise<number> {
    const tableName = this.table();
    const batches: { PutRequest: { Item: object } }[][] = [];
    for (let i = 0; i < items.length; i += 25)
      batches.push(items.slice(i, i + 25).map((Item) => ({ PutRequest: { Item } })));
    const send = async (batch: { PutRequest: { Item: object } }[]) => {
      let requests = batch;
      for (let attempt = 0; requests.length > 0; attempt++) {
        if (attempt > 8)
          throw new Error(`BatchWrite: ${requests.length} items still unprocessed after ${attempt} attempts`);
        if (attempt > 0) await new Promise((r) => setTimeout(r, 100 * 2 ** attempt));
        const res = await this.doc.send(new BatchWriteCommand({ RequestItems: { [tableName]: requests } }));
        requests = (res.UnprocessedItems?.[tableName] ?? []) as typeof requests;
      }
    };
    let next = 0;
    const worker = async () => {
      while (next < batches.length) await send(batches[next++]!);
    };
    await Promise.all(Array.from({ length: Math.min(BATCH_WRITES_AT_ONCE, batches.length) }, worker));
    return items.length;
  }
}
