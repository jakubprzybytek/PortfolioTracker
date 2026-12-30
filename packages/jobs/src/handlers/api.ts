// HTTP API for the UI (see docs/ui.md). Reads, plus adding/editing/deleting transactions and adding instruments
// (the "Add transaction" form), new values of hand-valued assets, corporate bonds' coupon periods, and notes. Every route needs a Cognito login (checked by API Gateway) in one of the stage's
// access groups (checked here). The one route without a login, the spreadsheet feed, is a function of its own (feed.ts).

import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyResultV2 } from "aws-lambda";
import { createHash } from "node:crypto";
import { GetQueueAttributesCommand, SQSClient } from "@aws-sdk/client-sqs";
import { Resource } from "sst";
import {
  ACCOUNT_NAME,
  APP_SOURCE,
  type IsoDate,
  CouponPeriodInput,
  couponChecks,
  CPI_INDICATORS,
  InstrumentInput,
  ManualTransaction,
  NewInstrument,
  NoteFields,
  newNoteId,
  corporateInstrument,
  etfInstrument,
  manualInstrument,
  accountSummaries,
  closedPositions,
  formerInstruments,
  pitYears,
  salesOf,
  taxReport,
  TAX_MODES,
  defaultTaxMode,
  countryFromIsin,
  defaultIssuer,
  ISSUERS,
  type InstrumentLabels,
  type Issuer,
  type TaxMode,
  cashFlows,
  moneyFlow,
  contributionLimits,
  LIMIT_KINDS,
  LIMITS_SETTING,
  setYearLimits,
  type YearLimit,
  positionFlows,
  positionsAt,
  netDepositsByDate,
  withZeroGaps,
  checkManualTransaction,
  isCalendarDate,
  listedTreasuryInstrument,
  newTransactionId,
  parseManualPrices,
  RETAIL_KINDS,
  retailInstrument,
  addDays,
  adjustForSplits,
  DEFAULT_ASSUMPTIONS,
  HoldSellAssumptionsInput,
  buyHoldOrSell,
  CHANGE_DAYS,
  type HoldSellInput,
  portfolioChanges,
  upcomingPayments,
  nbpRateFromOffers,
  offerSeriesCode,
  retailOffers,
  type HoldSellAssumptions,
  type RetailTerms,
  TargetsInput,
  RegionTargetsInput,
  RegionWeightsInput,
  compactWeights,
  type FundRegions,
  type RegionTargets,
  type Targets,
  ASSET_CLASSES,
  defaultAssetClass,
  BENCHMARKS,
  benchmarkInPln,
  edoValues,
  MIX,
  mixSeries,
  cpiIndicators,
  incomeByYear,
  cpiLevels,
  yearlyReturns,
  fxCurrencyOf,
  fxIndicator,
  priceRows,
  retailValueHistory,
  summarize,
  today,
  toReferenceIndex,
  shiftMonth,
  valueBond,
  yearBefore,
  type FxHistory,
  type IndicatorSummary,
  type InstrumentItem,
  type InterestPeriod,
  type NoteItem,
  type PriceItem,
  type TransactionItem,
} from "@portfolio/core";
import { FX_CURRENCIES } from "./fx.ts";
import { hasAnyGroup } from "../lib/access.ts";
import { FEED_TOKEN_SETTING, newFeedToken, type FeedToken } from "../lib/feedToken.ts";
import { invokeAsync, jobRuns, queueValuation, repo } from "../lib/context.ts";
import { JOB_NAMES } from "../lib/jobs.ts";
import { importInstruments, mfTermsByCode, refreshRetailRates } from "./import.ts";

const json = (status: number, body: unknown): APIGatewayProxyResultV2 => ({
  statusCode: status,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

/**
 * Each day in [from, to]: positions, cash, their sum (`total`) and the money put in so far (`netDeposits`, fully
 * tracked accounts, other currencies at NBP D-1), so a sale kept as cash doesn't show as a drop. `byClass`: shares,
 * bonds, cash, other (the allocation over time). Read from the days' chart points, not the snapshots (a snapshot is
 * ~60× bigger: years of them took seconds).
 */
/** The Inflation group of the Indicators view, from the stored CPI (`cpiIndicators`). */
async function inflationIndicators() {
  const [months, yoy, ytd] = await Promise.all([repo.listReferenceIndex(), repo.listGusCpi("CPI_YOY"), repo.listGusCpi("CPI_YTD")]);
  return cpiIndicators(months, { yoy, ytd });
}

async function portfolioHistory(from: string, to: string) {
  const [points, txs] = await Promise.all([repo.queryHistoryPoints(from, to), repo.listTransactions()]);
  const currencies = [...new Set(txs.filter((t) => t.type === "DEPOSIT" || t.type === "WITHDRAWAL").map((t) => t.currency))].filter((c) => c && c !== "PLN");
  const first = txs.map((t) => t.date).sort()[0] ?? from;
  const fx: FxHistory = new Map(await Promise.all(currencies.map(async (c) => [c, (await repo.queryFxRates(c, addDays(first, -14), to)).sort((a, b) => a.date.localeCompare(b.date))] as const)));
  const deposits = netDepositsByDate(txs, points.map((p) => p.date), fx);
  return points.map((p) => ({ date: p.date, totals: p.totals, byType: p.byType, byClass: p.byClass, total: Math.round((p.totals.value + (p.totals.cash ?? 0)) * 100) / 100, netDeposits: deposits.get(p.date) ?? 0 }));
}
/** What Buy, hold or sell and "Coming up" start from: the latest holdings, their terms, the offers and the assumptions. */
async function holdSellInput() {
  const [snap, instruments, txs, refIndex, saved] = await Promise.all([repo.getSnapshot("LATEST"), repo.listInstruments(), repo.listTransactions(), repo.listReferenceIndex(), repo.getSetting<HoldSellAssumptions>(HOLD_SELL_SETTING)]);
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

/**
 * Each benchmark's daily value in PLN from a fortnight before `first` (the first day valued), for the growth of 100 zł
 * and the returns by year. Without a first day: none.
 */
async function benchmarkSeries(first: string | undefined) {
  if (!first) return [];
  const from = addDays(first, -14);
  const currencies = [...new Set(BENCHMARKS.map((b) => b.currency))].filter((c) => c !== "PLN");
  const fx: FxHistory = new Map(await Promise.all(currencies.map(async (c) => [c, (await repo.queryFxRates(c, addDays(from, -14), today())).sort((a, b) => a.date.localeCompare(b.date))] as const)));
  const fetched = await Promise.all(
    BENCHMARKS.map(async (b) => ({ id: b.id, label: b.label, short: b.short, note: b.note, points: benchmarkInPln(await repo.queryBenchmarkPrices(b.id, from, today()), b.currency, fx) })),
  );
  // 40/60: MSCI World and the EDO series on sale on `from`, bought then (none without that series' terms).
  const world = fetched.find((b) => b.id === "MSCI_WORLD")!;
  const edo = await repo.getRetailSeries(offerSeriesCode("EDO", 120, from.slice(0, 7)));
  const mix = edo
    ? mixSeries([
        { weight: MIX.world, points: world.points },
        { weight: MIX.edo, points: edoValues(edo, from, world.points.map((p) => p.date)) },
      ])
    : [];
  return [...fetched, { id: MIX.id, label: MIX.label, short: MIX.short, note: MIX.note, points: mix }];
}

/** "Refresh prices" at most this often. */
const REFRESH_EVERY_MS = 5 * 60_000;

const sqs = new SQSClient({});
/** Revaluation requests waiting in the dead-letter queue (null when it can't be read). */
async function deadLetterCount(): Promise<number | null> {
  try {
    const res = await sqs.send(new GetQueueAttributesCommand({ QueueUrl: Resource.ValuationDeadLetter.url, AttributeNames: ["ApproximateNumberOfMessages"] }));
    return Number(res.Attributes?.["ApproximateNumberOfMessages"] ?? 0);
  } catch (err) {
    console.error(JSON.stringify({ event: "dead-letter count failed", error: String(err) }));
    return null;
  }
}

/** Comma-separated, set per stage in sst.config.ts (accessGroups). */
const ACCESS_GROUPS = (process.env["ACCESS_GROUPS"] ?? "portfolio-tracker").split(",");

/** A request the API refuses with a 400 and this message, wherever it's found. */
class BadRequest extends Error {}

/** A query parameter that must be a date (YYYY-MM-DD); anything else is a 400. */
function dateParam(q: Record<string, string | undefined>, name: string): IsoDate {
  const v = q[name];
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw new BadRequest(`?${name}= must be a date (YYYY-MM-DD)`);
  return v as IsoDate;
}

/** An account name from the query: as the transaction schema allows (no "#", which separates key parts). */
function accountParam(q: Record<string, string | undefined>): string | undefined {
  const v = q["account"];
  if (v !== undefined && !ACCOUNT_NAME.test(v)) throw new BadRequest("?account= isn't a valid account name");
  return v;
}

/** Who made a change: the Cognito user name, else its sub. */
const userOf = (event: APIGatewayProxyEventV2WithJWTAuthorizer): string => {
  const claims = event.requestContext.authorizer?.jwt?.claims ?? {};
  return String(claims["username"] ?? claims["cognito:username"] ?? claims["sub"] ?? "unknown");
};

/** JSON body of a POST/PUT (API Gateway may pass it base64-encoded); not JSON → 400. */
const bodyOf = (event: APIGatewayProxyEventV2WithJWTAuthorizer): unknown => {
  if (!event.body) return undefined;
  try {
    return JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body);
  } catch {
    throw new BadRequest("The request body isn't valid JSON");
  }
};

type TxOut = Omit<TransactionItem, "PK" | "SK" | "GSI1PK" | "GSI1SK">;
const withoutKeys = ({ PK: _p, SK: _s, GSI1PK: _g, GSI1SK: _h, ...rest }: TransactionItem): TxOut => rest;

/**
 * Validates a transaction from the form and stores it (new id, or `id` when editing). A buy of a manually valued
 * asset also records its price that day, so it has a value. Then revalues from the earliest day touched.
 */
async function saveTransaction(input: unknown, by: string, existing?: TransactionItem): Promise<APIGatewayProxyResultV2> {
  const parsed = ManualTransaction.safeParse(input);
  if (!parsed.success) return json(400, { error: parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") });
  const t = parsed.data;
  const instruments = await repo.listInstruments();
  const problems = checkManualTransaction(t, new Set(instruments.map((i) => i.isin)));
  if (problems.length) return json(400, { error: problems.join("; ") });
  const item: TxOut = { ...t, id: existing?.id ?? newTransactionId(), source: existing?.source ?? APP_SOURCE };
  if (existing && (existing.date !== item.date || existing.account !== item.account)) await repo.deleteTransaction(existing);
  await repo.putTransactions([item]);
  await repo.putTransactionLog({ at: new Date().toISOString(), action: existing ? "edited" : "added", by, ...(existing ? { before: withoutKeys(existing) } : {}), after: item });
  const inst = t.isin ? instruments.find((i) => i.isin === t.isin) : undefined;
  if (inst?.type === "FUND_MANUAL" && t.type === "BUY" && t.price) await repo.putPrices(parseManualPrices(JSON.stringify([{ isin: inst.isin, date: t.date, price: t.price }]), APP_SOURCE));
  const from = existing && existing.date < item.date ? existing.date : item.date;
  await queueValuation({ reason: existing ? "transaction edited" : "transaction added", from });
  return json(existing ? 200 : 201, item);
}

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

/** A retail series' code: its kind, then the month and year it matures (EDO1136). */
const RETAIL_CODE = new RegExp(`^(${RETAIL_KINDS.join("|")})(0[1-9]|1[0-2])\\d{2}$`);

/** A corporate bond by ISIN, or the error response. */
/** Where the hold-or-sell assumptions are kept (settings). */
const HOLD_SELL_SETTING = "holdSell";
/** Where the target allocation is kept (settings). */
const TARGETS_SETTING = "targets";
/** Where the target share per region is kept (settings). */
const REGION_TARGETS_SETTING = "regionTargets";

/** The retail series on sale on `day` (core/holdsell, retailOffers), from the Ministry file's series in `market`. */
const retailOffersOn = (day: string): Promise<RetailTerms[]> =>
  retailOffers(day, async (code) => {
    const s = await repo.getRetailSeries(code);
    if (!s) return undefined;
    const { PK: _p, SK: _s, source: _src, updatedAt: _u, ...terms } = s;
    return terms;
  });

async function corporateBond(isin: string | undefined): Promise<{ inst: InstrumentItem } | { error: APIGatewayProxyResultV2 }> {
  if (!isin || !ISIN.test(isin)) return { error: json(400, { error: "Invalid ISIN" }) };
  const inst = await repo.getInstrument(isin);
  if (!inst) return { error: json(404, { error: "Unknown instrument" }) };
  if (inst.type !== "BOND_CORPORATE" || !inst.nominal) return { error: json(400, { error: `${inst.code} isn't a corporate bond: no coupon periods` }) };
  return { inst };
}

const noteOf = ({ PK: _p, SK: _s, GSI1PK: _g, GSI1SK: _h, ...n }: NoteItem) => n;

const periodOf = ({ PK: _p, SK: _s, updatedAt: _u, ...p }: InterestPeriod & { PK?: unknown; SK?: unknown; updatedAt?: unknown }): InterestPeriod => p;

/**
 * Adds a period (POST, no `existing`) or changes one (PUT): the dates and the rate from the form. Dates or a rate that
 * differ from what's stored become "manual" (`rateSource` may say "coupons" or "obligacje.pl" when you accept the rate
 * those gave); a rate set by you settles `otherRate`. Then revalues from the period's start.
 */
async function savePeriod(inst: InstrumentItem, body: unknown, existing?: InterestPeriod): Promise<APIGatewayProxyResultV2> {
  const b = (body ?? {}) as Record<string, unknown>;
  const stored = await repo.listCouponPeriods(inst.isin);
  // A field left out keeps its value; null clears the record day or the rate.
  const pick = <K extends "end" | "recordDate" | "paymentDate" | "rate">(k: K) => (b[k] === null ? undefined : b[k] !== undefined ? b[k] : existing?.[k]);
  const end = pick("end");
  const recordDate = pick("recordDate");
  const paymentDate = pick("paymentDate");
  const rate = pick("rate");
  const datesChanged = !existing || end !== existing.end || recordDate !== existing.recordDate || paymentDate !== existing.paymentDate;
  const rateChanged = rate !== existing?.rate;
  const rateSource = rate === undefined ? undefined : typeof b["rateSource"] === "string" ? b["rateSource"] : rateChanged ? "manual" : existing?.rateSource;
  const candidate = {
    isin: inst.isin,
    start: existing?.start ?? b["start"],
    end,
    ...(recordDate !== undefined ? { recordDate } : {}),
    paymentDate,
    datesSource: datesChanged ? "manual" : existing.datesSource,
    ...(rate !== undefined ? { rate, rateSource } : {}),
    // Kept until a rate is set (yours, or one you accept).
    ...(existing?.otherRate && !rateChanged && !b["rateSource"] ? { otherRate: existing.otherRate } : {}),
  };
  const parsed = CouponPeriodInput.safeParse(candidate);
  if (!parsed.success) return json(400, { error: parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") });
  const p = parsed.data;
  const clash = stored.find((o) => o.start !== p.start && o.start < p.end && p.start < o.end);
  if (clash) return json(400, { error: `Overlaps the period ${clash.start} – ${clash.end}` });
  if (!existing && stored.some((o) => o.start === p.start)) return json(409, { error: `A period starting ${p.start} exists` });
  await repo.putCouponPeriods([p]);
  await queueValuation({ reason: existing ? "coupon period edited" : "coupon period added", from: p.start });
  return json(existing ? 200 : 201, p);
}

/** NBP rates of every currency in the transactions (and `more`), from a fortnight before the first one to `to`. */
async function fxHistoryOf(txs: TransactionItem[], to: string, more: string[] = []): Promise<FxHistory> {
  const first = txs.map((t) => t.date).sort()[0] ?? to;
  const currencies = [...new Set([...txs.flatMap((t) => [t.currency, t.toCurrency ?? "PLN"]), ...more])].filter((c) => c && c !== "PLN");
  return new Map(await Promise.all(currencies.map(async (c) => [c, (await repo.queryFxRates(c, addDays(first, -14), to)).sort((a, b) => a.date.localeCompare(b.date))] as const)));
}

/**
 * Every response: no caching by proxies, and a GET's 200 gets an ETag of its body; asked again with it, an unchanged
 * answer is a bodiless 304 instead of the whole JSON. The site sends it as `x-if-none-match` (web/src/api.ts):
 * CloudFront, caching nothing for /api, drops a standard If-None-Match before it reaches here.
 */
export async function handler(event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<APIGatewayProxyResultV2> {
  const res = (await respond(event)) as Exclude<APIGatewayProxyResultV2, string>;
  const headers = { ...res.headers, "cache-control": "private, no-cache" };
  if (event.requestContext.http.method !== "GET" || res.statusCode !== 200 || typeof res.body !== "string") return { ...res, headers };
  const etag = `"${createHash("sha256").update(res.body).digest("base64url").slice(0, 27)}"`;
  // CloudFront compresses the answer and makes the ETag weak (W/"…"), which the browser sends back as it is.
  const asked = [event.headers["if-none-match"], event.headers["x-if-none-match"]]
    .flatMap((h) => (h ?? "").split(","))
    .map((t) => t.trim().replace(/^W\//, ""));
  if (asked.includes(etag)) return { statusCode: 304, headers: { ...headers, etag } };
  return { ...res, headers: { ...headers, etag } };
}

/** What a route gets: the request, its query, the ISIN in the path and the date range asked for. */
interface RouteContext {
  event: APIGatewayProxyEventV2WithJWTAuthorizer;
  q: Record<string, string | undefined>;
  isin: string | undefined;
  from: IsoDate;
  to: IsoDate;
  route: string;
}
type Route = (c: RouteContext) => Promise<APIGatewayProxyResultV2>;

/** Every route of the API: its handler, given the request (and its date range, `from`/`to`, checked already). */
const ROUTES: Record<string, Route> = {
  "GET /holdings": async ({ q }) => {
    // `flows`: each position's own cash flows to the snapshot's day (PLN, NBP D-1), for the XIRR of any row or group.
    // `?closed=1`: also the positions held no more (`closed`: realised gain, coupons, open and close dates).
    // `labels`: what's set by hand on an instrument and a snapshot doesn't carry (country, issuer), for the treemap.
    const [snap, txs, instruments] = await Promise.all([repo.getSnapshot("LATEST"), repo.listTransactions(), repo.listInstruments()]);
    if (!snap) return json(404, { error: "No valuation yet" });
    const fx = await fxHistoryOf(txs, today());
    const flows = positionFlows(txs, snap.date, fx);
    const labels: Record<string, InstrumentLabels> = {};
    for (const i of instruments) if (i.country || i.issuer) labels[i.isin] = { ...(i.country ? { country: i.country } : {}), ...(i.issuer ? { issuer: i.issuer } : {}) };
    if (q["closed"] !== "1") return json(200, { ...snap, flows, labels });
    const positions = positionsAt(txs, today(), fx);
    return json(200, { ...snap, flows, labels, closed: closedPositions(positions.values(), instruments) });
  },
  "GET /cash-flows": async ({ q }) => {
    // Deposits and withdrawals per account and month of `?year=` (default this year), and the spreadsheet feed's state.
    // `money`: where the money came from and went, by asset class, over all accounts or the `?account=` alone.
    const year = q["year"] ?? today().slice(0, 4);
    if (!/^\d{4}$/.test(year)) return json(400, { error: "year: four digits" });
    const [txs, instruments, token] = await Promise.all([repo.listTransactions(), repo.listInstruments(), repo.getSetting<FeedToken>(FEED_TOKEN_SETTING)]);
    const fx = await fxHistoryOf(txs, today());
    const report = cashFlows(txs, Number(year), fx);
    return json(200, { ...report, money: moneyFlow(txs, instruments, Number(year), fx, q["account"] || null), feed: token ? { createdAt: token.createdAt, lastUsedAt: token.lastUsedAt ?? null } : null });
  },
  "GET /limits": async () => {
    // The IKE/IKZE limits per year and what was paid in towards them (core/limits).
    const [txs, limits] = await Promise.all([repo.listTransactions(), repo.getSetting<YearLimit[]>(LIMITS_SETTING)]);
    return json(200, contributionLimits(txs, limits ?? [], Number(today().slice(0, 4)), await fxHistoryOf(txs, today())));
  },
  "PUT /limits/{year}": async ({ event }) => {
    // A year's limits: { IKE, IKZE }, each a positive number in PLN or null (none); a year with neither is removed.
    const year = Number(event.pathParameters?.["year"]);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return json(400, { error: "year: 2000–2100" });
    const body = (bodyOf(event) ?? {}) as Record<string, unknown>;
    const set: Partial<Record<(typeof LIMIT_KINDS)[number], number | null>> = {};
    for (const k of LIMIT_KINDS) {
      const v = body[k];
      if (v === undefined || v === null) set[k] = null;
      else if (typeof v === "number" && Number.isFinite(v) && v > 0 && v < 1e7) set[k] = Math.round(v * 100) / 100;
      else return json(400, { error: `${k}: a positive amount in PLN, or null` });
    }
    const stored = (await repo.getSetting<YearLimit[]>(LIMITS_SETTING)) ?? [];
    const next = setYearLimits(stored, year, set);
    if (next.length) await repo.putSetting(LIMITS_SETTING, next);
    else await repo.deleteSetting(LIMITS_SETTING);
    return ROUTES["GET /limits"]!({ event, q: {}, route: "GET /limits" } as RouteContext);
  },
  "POST /feed-token": async () => {
    // A new token for the feed, replacing any before it (that one stops working at once); returned only here.
    const { token, stored } = newFeedToken();
    await repo.putSetting(FEED_TOKEN_SETTING, stored);
    return json(201, { token, createdAt: stored.createdAt });
  },
  "DELETE /feed-token": async () => {
    await repo.deleteSetting(FEED_TOKEN_SETTING);
    return json(200, { feed: null });
  },
  "GET /sales": async () => {
    // Every sale, redemption and write-off with its FIFO pairs (newest first), and per year the PIT-38 summary.
    const [txs, instruments, accounts] = await Promise.all([repo.listTransactions(), repo.listInstruments(), repo.listAccounts()]);
    const sales = salesOf(positionsAt(txs, today(), await fxHistoryOf(txs, today())).values(), instruments, accounts);
    return json(200, { sales, years: pitYears(sales) });
  },
  "GET /tax": async () => {
    // What to declare per year for the accounts whose tax you settle yourself (PIT-38 C and G, PIT/ZG, PIT-36 currency),
    // and every account's tax mode. NBP rates from two weeks before the first transaction (D-1 of settlement days).
    const [txs, instruments, accounts] = await Promise.all([repo.listTransactions(), repo.listInstruments(), repo.listAccounts()]);
    const fx = await fxHistoryOf(txs, addDays(today(), 7));
    return json(200, taxReport({ transactions: txs, instruments, accounts, fx }));
  },
  "PUT /accounts/{account}/tax-mode": async ({ event }) => {
    // { taxMode }: who settles the account's tax; the rule's mode (or null) clears it. Read at request time, nothing revalued.
    const raw = event.pathParameters?.["account"] ?? "";
    let account = raw;
    try {
      account = decodeURIComponent(raw); // a space comes as %20
    } catch {
      /* already decoded */
    }
    if (!ACCOUNT_NAME.test(account)) return json(400, { error: "Invalid account name" });
    const body = bodyOf(event) as { taxMode?: unknown } | undefined;
    const wanted = body?.taxMode ?? null;
    if (wanted !== null && !TAX_MODES.includes(wanted as TaxMode)) return json(400, { error: `taxMode: one of ${TAX_MODES.join(", ")} (or null: the rule)` });
    const known = (await repo.listAccounts()).find((a) => a.account === account);
    if (!known && !(await repo.listTransactions()).some((t) => t.account === account)) return json(404, { error: `No account ${account}` });
    const rule = defaultTaxMode(account);
    const taxMode = wanted === null || wanted === rule ? undefined : (wanted as TaxMode);
    await repo.putAccounts([{ account, ...(known?.baseCurrency ? { baseCurrency: known.baseCurrency } : {}), ...(taxMode ? { taxMode } : {}) }]);
    return json(200, { account, taxMode: taxMode ?? rule, set: !!taxMode });
  },
  "GET /accounts": async () => {
    // Per account (latest snapshot): net deposits, value, cash, profit, income, costs, XIRR; total of the complete ones.
    const [snap, txs] = await Promise.all([repo.getSnapshot("LATEST"), repo.listTransactions()]);
    if (!snap) return json(404, { error: "No valuation yet" });
    // Money in other currencies counts at NBP rates (the day before each transaction; base currencies: today too).
    const fx = await fxHistoryOf(txs, snap.date, Object.values(snap.accounts ?? {}).map((a) => a.baseCurrency ?? "PLN"));
    return json(200, { date: snap.date, ...accountSummaries(snap, txs, fx) });
  },
  "GET /portfolio/history": async ({ from, to }) => {
    return json(200, await portfolioHistory(from, to));
  },
  "GET /portfolio/years": async () => {
    // Per calendar year and over the whole history: start and end value, money put in, profit, time-weighted and
    // money-weighted return, inflation over the same days (CPI: GUS since December, else the monthly chain) and the
    // real return; plus the CPI levels from the first day on, for the growth of 100 zł chart (`growthOf100`).
    // Also the income per year (coupons, dividends, interest; PLN at NBP D-1) for "Income by year".
    const [points, ytd, mom, txs] = await Promise.all([portfolioHistory("2000-01-01", today()), repo.listGusCpi("CPI_YTD"), repo.listReferenceIndex(), repo.listTransactions()]);
    const levels = cpiLevels(ytd, mom);
    const start = points[0] ? shiftMonth(points[0].date.slice(0, 7), -1) : "9999-12";
    const [benchmarks, fx] = await Promise.all([benchmarkSeries(points[0]?.date), fxHistoryOf(txs, today())]);
    return json(200, { ...yearlyReturns(points, levels), cpi: levels.filter((l) => l.month >= start), benchmarks, income: incomeByYear(txs, fx) });
  },
  "GET /instruments": async () => {
    const items = (await repo.listInstruments()).filter((i) => i.isin !== "MF-TERMS");
    const statuses = await repo.listBackfillStatuses(items.map((i) => i.isin));
    const withStatus = items.map((i) => ({ ...i, backfill: statuses.get(i.isin) }));
    return json(200, withStatus);
  },
  "GET /instruments/{isin}/prices": async ({ isin, from, to }) => {
    if (!isin || !ISIN.test(isin)) return json(400, { error: "Invalid ISIN" });
    const inst = await repo.getInstrument(isin);
    if (!inst) return json(404, { error: "Unknown instrument" });
    // Retail bonds aren't traded: their line is the calculated value per bond of your lots (nominal 100).
    if (inst.type === "BOND_RETAIL" && inst.retail) {
      const txs = (await repo.listTransactions()).filter((t) => t.isin === isin);
      const points = retailValueHistory(inst.retail, txs, from, to);
      return json(200, points.map((p) => ({ isin, venue: "CALC", date: p.date, close: p.value, traded: true, currency: inst.currency, calculated: true })));
    }
    // On today's share basis: closes before a split are divided by its ratio, so the line has no cliff.
    const prices = adjustForSplits(await repo.queryPrices(isin, inst.venue, from, to), inst.splits);
    // Inflation-linked bonds: the indexed nominal per bond on each day (1000 × index ratio), drawn on its own axis.
    const indexed = inst.terms?.couponType === "INDEXED" ? { terms: inst.terms, referenceIndex: toReferenceIndex(await repo.listReferenceIndex()) } : null;
    return json(
      200,
      prices.map(({ PK: _p, SK: _s, ...rest }) => {
        if (!indexed) return rest;
        const v = valueBond(indexed.terms, rest.date, { referenceIndex: indexed.referenceIndex });
        return { ...rest, nominal: v.problem ? null : v.nominal };
      }),
    );
  },
  "POST /instruments/{isin}/prices": async ({ event, isin }) => {
    // A new value of a hand-valued asset (venue MANUAL): { date, price } per unit in the instrument's currency.
    if (!isin || !ISIN.test(isin)) return json(400, { error: "Invalid ISIN" });
    const inst = await repo.getInstrument(isin);
    if (!inst) return json(404, { error: "Unknown instrument" });
    if (inst.venue !== "MANUAL") return json(400, { error: `${inst.code} has a price source; only hand-valued assets take a value here` });
    const body = bodyOf(event) as { date?: unknown; price?: unknown; note?: unknown } | undefined;
    const date = typeof body?.date === "string" ? body.date : "";
    const price = typeof body?.price === "number" ? body.price : NaN;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isCalendarDate(date)) return json(400, { error: "date: needs a date (YYYY-MM-DD)" });
    if (date > addDays(today(), 1)) return json(400, { error: "date: not in the future" }); // a day ahead: the device may be in another time zone than Warsaw
    if (!(price > 0)) return json(400, { error: "price: needs a positive number" });
    const note = typeof body?.note === "string" && body.note.trim() ? body.note.trim() : undefined;
    const [item] = parseManualPrices(JSON.stringify([{ isin, date, price, currency: inst.currency, ...(note ? { note } : {}) }]), APP_SOURCE);
    await repo.putPrices([item!]);
    await queueValuation({ reason: "value entered", from: date });
    const { PK: _p, SK: _s, ...out } = item!;
    return json(201, out);
  },
  "DELETE /instruments/{isin}/prices/{date}": async ({ event, isin }) => {
    const date = event.pathParameters?.["date"] ?? "";
    if (!isin || !ISIN.test(isin) || !isCalendarDate(date)) return json(400, { error: "Needs an ISIN and a date" });
    const inst = await repo.getInstrument(isin);
    if (inst?.venue !== "MANUAL") return json(400, { error: "Only values entered by hand can be deleted" });
    const [existing] = await repo.queryPrices(isin, "MANUAL", date, date);
    if (!existing) return json(404, { error: `No value on ${date}` });
    await repo.deletePrice(isin, "MANUAL", date);
    await queueValuation({ reason: "value deleted", from: date });
    return json(200, { isin, date });
  },
  "PUT /instruments/{isin}/asset-class": async ({ event, isin }) => {
    // { assetClass }: the class set by hand; the rule's class (or null) clears it. The instrument's days are
    // revalued from its first transaction, so the allocation charts follow.
    if (!isin || !ISIN.test(isin)) return json(400, { error: "Invalid ISIN" });
    const inst = await repo.getInstrument(isin);
    if (!inst) return json(404, { error: "Unknown instrument" });
    const body = bodyOf(event) as { assetClass?: unknown } | undefined;
    const wanted = body?.assetClass ?? null;
    if (wanted !== null && !ASSET_CLASSES.includes(wanted as (typeof ASSET_CLASSES)[number])) return json(400, { error: `assetClass: one of ${ASSET_CLASSES.join(", ")} (or null: the rule)` });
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
    if (wanted !== null && !(typeof wanted === "string" && /^[A-Z]{2}$/.test(wanted))) return json(400, { error: "country: two capital letters (ISO 3166), or null: from the ISIN" });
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
    if (wanted !== null && !ISSUERS.includes(wanted as Issuer)) return json(400, { error: `issuer: one of ${ISSUERS.join(", ")} (or null: the rule)` });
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
    if (!parsed.success) return json(400, { error: `regions: ${parsed.error.issues.map((i) => `${i.path.join(".") || ""}${i.path.length ? ": " : ""}${i.message}`).join("; ")}` });
    const kept: FundRegions = { regions: compactWeights(parsed.data), regionsAsOf: today() };
    await repo.putInstrument({ ...rest, ...kept });
    return json(200, { isin, ...kept });
  },
  "GET /instruments/{isin}/coupons": async ({ isin }) => {
    // The bond's periods (oldest first), with the coupons you received matched to them: the rate each implies and
    // whether it fits the stored rate.
    const found = await corporateBond(isin);
    if ("error" in found) return found.error;
    const { inst } = found;
    const [periods, txs] = await Promise.all([repo.listCouponPeriods(inst.isin), repo.listTransactions()]);
    const own = txs.filter((t) => t.isin === inst.isin);
    const checks = couponChecks(periods, inst.nominal!, own, inst.isin);
    return json(200, { isin: inst.isin, code: inst.code, nominal: inst.nominal, periods: periods.map(periodOf), coupons: checks.periods, unmatched: checks.unmatched.map(withoutKeys) });
  },
  "POST /instruments/{isin}/coupons": async ({ event, isin }) => {
    const found = await corporateBond(isin);
    if ("error" in found) return found.error;
    const { inst } = found;
    return await savePeriod(inst, bodyOf(event));
  },
  "PUT /instruments/{isin}/coupons/{start}": (c) => ROUTES["DELETE /instruments/{isin}/coupons/{start}"]!(c),
  "DELETE /instruments/{isin}/coupons/{start}": async ({ event, isin, route }) => {
    const found = await corporateBond(isin);
    if ("error" in found) return found.error;
    const { inst } = found;
    const start = event.pathParameters?.["start"] ?? "";
    const existing = (await repo.listCouponPeriods(inst.isin)).find((p) => p.start === start);
    if (!existing) return json(404, { error: `No period starting ${start}` });
    if (route.startsWith("PUT")) return await savePeriod(inst, bodyOf(event), periodOf(existing));
    await repo.deleteCouponPeriod(inst.isin, start);
    await queueValuation({ reason: "coupon period deleted", from: start });
    return json(200, periodOf(existing));
  },
  "GET /indicators": async () => {
    // One row per indicator: latest value and the one a year earlier (series via /indicators/{id}).
    const cpi = (await inflationIndicators()).map((i) => summarize(i, i.points));
    const fx = await Promise.all(
      FX_CURRENCIES.map(async (c): Promise<IndicatorSummary> => {
        const last = await repo.latestFxRate(c, today());
        const before = last && (await repo.latestFxRate(c, yearBefore(last.date)));
        return { ...fxIndicator(c), latest: last ? { date: last.date, value: last.mid } : null, yearAgo: before ? { date: before.date, value: before.mid } : null };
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
      return json(200, rates.map((r) => ({ date: r.date, value: r.mid })));
    }
    if (!CPI_INDICATORS.some((i) => i.id === id)) return json(404, { error: `No indicator ${id}` });
    const series = (await inflationIndicators()).find((i) => i.id === id)!;
    // Compared by month (by year for a yearly one).
    const n = series.frequency === "yearly" ? 4 : 7;
    return json(200, series.points.filter((p) => p.date >= from.slice(0, n) && p.date <= to.slice(0, n)));
  },
  "POST /prices/refresh": async () => {
    // "Refresh prices": starts the Live job (today's quotes, then a revaluation of today). At most one every few
    // minutes, so the sources aren't asked over and over; claimed with one conditional write (two quick clicks
    // can't both start it).
    const held = await repo.claimRefresh(new Date(), REFRESH_EVERY_MS);
    const retryAt = held ? Date.parse(held) + REFRESH_EVERY_MS : 0;
    if (held) return json(429, { error: `Prices were refreshed less than ${REFRESH_EVERY_MS / 60_000} minutes ago.`, retryAt: new Date(retryAt).toISOString() });
    await invokeAsync(Resource.Live.name, {});
    return json(202, { now: new Date().toISOString() });
  },
  "GET /prices": async ({ q }) => {
    // Held instruments (latest snapshot): latest price, its date, and the price a year earlier. `?closed=1`: also
    // the instruments traded but held no more (`closed`), with the year up to their last price; never stale.
    const withClosed = q["closed"] === "1";
    const [snap, instruments, txs] = await Promise.all([repo.getSnapshot("LATEST"), repo.listInstruments(), withClosed ? repo.listTransactions() : Promise.resolve([])]);
    const held = new Set((snap?.holdings ?? []).filter((h) => h.quantity > 0).map((h) => h.isin));
    const former = formerInstruments(txs, held);
    // Currencies held (IBKR cash) have no price of their own: their rates are in the Indicators view.
    const shown = instruments.filter((i) => (held.has(i.isin) || former.has(i.isin)) && i.type !== "CURRENCY");
    const day = today();
    const latest = new Map<string, PriceItem>();
    const yearAgo = new Map<string, PriceItem>();
    await Promise.all(
      shown.filter((i) => i.type !== "BOND_RETAIL").map(async (i) => {
        const now = await repo.latestPrice(i.isin, i.venue, day);
        const then = await repo.latestPrice(i.isin, i.venue, addDays(former.has(i.isin) && now ? now.date : day, -365));
        if (now) latest.set(i.isin, now);
        if (then) yearAgo.set(i.isin, then);
      }),
    );
    const rates = new Map((snap?.holdings ?? []).filter((h) => h.rate).map((h) => [h.isin, h.rate!] as const));
    return json(
      200,
      priceRows(shown, latest, yearAgo, day, 7, rates).map((r) => {
        const f = former.get(r.isin);
        return f ? { ...r, stale: false, closed: f } : r;
      }),
    );
  },
  "GET /holdings/history": async ({ q, from, to }) => {
    // One position's daily value and cost (`account` + `isin`), or an instrument's total across the accounts
    // that hold it now (`isin` only).
    const id = q["isin"];
    if (!id || !ISIN.test(id)) return json(400, { error: "Invalid ISIN" });
    // Held nowhere now (a closed position): every account that traded it.
    const account = accountParam(q);
    let accounts = account ? [account] : [...new Set(((await repo.getSnapshot("LATEST"))?.holdings ?? []).filter((h) => h.isin === id).map((h) => h.account))];
    if (accounts.length === 0) accounts = [...new Set((await repo.listTransactions()).filter((t) => t.isin === id).map((t) => t.account))];
    const byDate = new Map<string, { date: string; value: number; cost: number; quantity: number }>();
    for (const a of accounts)
      for (const d of await repo.queryPositionDays(a, id, from, to)) {
        const p = byDate.get(d.date) ?? { date: d.date, value: 0, cost: 0, quantity: 0 };
        p.value = Math.round((p.value + (d.value ?? 0)) * 100) / 100;
        p.cost = Math.round((p.cost + d.cost) * 100) / 100;
        p.quantity += d.quantity;
        byDate.set(d.date, p);
      }
    // Days it wasn't held (sold out and bought back later): zero, not a line across.
    return json(200, withZeroGaps([...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))));
  },
  "GET /transactions": async () => {
    // All transactions, newest first, with the instrument's code, name and type (none for cash movements).
    const [txs, instruments] = await Promise.all([repo.listTransactions(), repo.listInstruments()]);
    const byIsin = new Map(instruments.map((i) => [i.isin, i]));
    const rows = txs.map(({ PK: _p, SK: _s, GSI1PK: _g, GSI1SK: _h, ...rest }) => {
      const inst = rest.isin ? byIsin.get(rest.isin) : undefined;
      return { ...rest, instrument: inst ? { code: inst.code, name: inst.name, type: inst.type } : null };
    });
    rows.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
    return json(200, rows);
  },
  "POST /transactions": async ({ event }) => {
    return await saveTransaction(bodyOf(event), userOf(event));
  },
  "PUT /transactions/{id}": (c) => ROUTES["DELETE /transactions/{id}"]!(c),
  "DELETE /transactions/{id}": async ({ event, q, route }) => {
    // ?date= (the stored date; the form sends it) makes the lookup one GetItem instead of a read of the account.
    const id = event.pathParameters?.["id"];
    const account = accountParam(q);
    if (!id || !account) return json(400, { error: "Needs the transaction id and ?account=" });
    const existing = await repo.findTransaction(account, id, q["date"] ? dateParam(q, "date") : undefined);
    if (!existing) return json(404, { error: `No transaction ${id} in ${account}` });
    if (route.startsWith("PUT")) return await saveTransaction(bodyOf(event), userOf(event), existing);
    await repo.deleteTransaction(existing);
    await repo.putTransactionLog({ at: new Date().toISOString(), action: "deleted", by: userOf(event), before: withoutKeys(existing) });
    await queueValuation({ reason: "transaction deleted", from: existing.date });
    return json(200, withoutKeys(existing));
  },
  "GET /transactions/log": async ({ q }) => {
    // The audit trail: the latest changes made in the app (who, when, before and after), newest first.
    const limit = Math.min(Math.max(Number(q["limit"] ?? 50) || 50, 1), 500);
    return json(200, (await repo.listTransactionLog(limit)).map(({ PK: _p, SK: _s, ...e }) => e));
  },
  "GET /instruments/lookup": async ({ q }) => {
    // A code typed in the form: an instrument already tracked, or a treasury series to add.
    const code = (q["code"] ?? "").trim().toUpperCase();
    if (!code) return json(400, { error: "Needs ?code=" });
    const tracked = (await repo.listInstruments()).find((i) => i.code.toUpperCase() === code || i.isin === code);
    if (tracked) return json(200, { tracked: true, instrument: tracked });
    const found = await treasurySeries(code);
    return found ? json(200, { tracked: false, instrument: found }) : json(404, { error: `${code}: no such treasury series in the Ministry data` });
  },
  "POST /instruments": async ({ event }) => {
    // Either a full instrument (as in an import file) or { kind, … } from the form, completed here.
    const body = bodyOf(event) as { kind?: string } | undefined;
    let input: InstrumentInput | undefined;
    if (body?.kind) {
      const n = NewInstrument.safeParse(body);
      if (!n.success) return json(400, { error: n.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") });
      const d = n.data;
      input =
        d.kind === "treasury" ? await treasurySeries(d.code.toUpperCase()) : d.kind === "etf" ? etfInstrument(d) : d.kind === "corporate" ? corporateInstrument(d) : manualInstrument(d);
      if (!input) return json(400, { error: d.kind === "treasury" ? `${d.code}: no such treasury series in the Ministry data` : "Unknown exchange: use e.g. AMS:VWRL, FRA:EUNK, LON:CSPX" });
    } else {
      const parsed = InstrumentInput.safeParse(body);
      if (!parsed.success) return json(400, { error: parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") });
      input = parsed.data;
    }
    if (await repo.getInstrument(input.isin)) return json(409, { error: `${input.code} (${input.isin}) is already tracked` });
    await importInstruments(JSON.stringify([input])); // starts its price history backfill (and FX rates)
    return json(201, await repo.getInstrument(input.isin));
  },
  "GET /instruments/{isin}/transactions": async ({ isin }) => {
    if (!isin || !ISIN.test(isin)) return json(400, { error: "Invalid ISIN" });
    const txs = (await repo.listTransactions()).filter((t) => t.isin === isin);
    return json(200, txs.map(withoutKeys));
  },
  "GET /notes": async () => {
    // All notes, the last changed first.
    const notes = (await repo.listNotes()).map(noteOf);
    return json(200, notes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
  },
  "POST /notes": (c) => ROUTES["PUT /notes/{id}"]!(c),
  "PUT /notes/{id}": async ({ event, route }) => {
    const parsed = NoteFields.safeParse(bodyOf(event));
    if (!parsed.success) return json(400, { error: parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") });
    const now = new Date().toISOString();
    let existing: NoteItem | undefined;
    if (route.startsWith("PUT")) {
      existing = await repo.getNote(event.pathParameters?.["id"] ?? "");
      if (!existing) return json(404, { error: "No such note" });
    }
    const note = { ...parsed.data, id: existing?.id ?? newNoteId(), createdAt: existing?.createdAt ?? now, updatedAt: now };
    await repo.putNotes([note]);
    return json(existing ? 200 : 201, note);
  },
  "DELETE /notes/{id}": async ({ event }) => {
    const existing = await repo.getNote(event.pathParameters?.["id"] ?? "");
    if (!existing) return json(404, { error: "No such note" });
    await repo.deleteNote(existing.id);
    return json(200, noteOf(existing));
  },
  "GET /portfolio/changes": async () => {
    // What changed over the last day, 7 and 30 days, deposits left out, and the instruments that moved it most.
    const latest = await repo.getSnapshot("LATEST");
    if (!latest) return json(404, { error: "No valuation yet" });
    const from = CHANGE_DAYS.map((d) => addDays(latest.date, -d));
    const [earlier, txs] = await Promise.all([repo.getSnapshots(from), repo.listTransactions()]);
    return json(200, { date: latest.date, changes: portfolioChanges(latest, earlier, txs, await fxHistoryOf(txs, today())) });
  },
  "GET /upcoming": async () => {
    // Coupons, interest and redemptions of the bonds held, this month and the next eleven (core/now/upcoming.ts).
    const [review, accounts] = await Promise.all([holdSellInput(), repo.listAccounts()]);
    if (!review) return json(404, { error: "No valuation yet" });
    return json(200, upcomingPayments({ ...review.input, today: today() }, accounts));
  },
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
      offers: input.offers.map((o) => ({ series: o.series, kind: o.kind, termMonths: o.termMonths, firstRate: o.rates[0] ?? null, margin: o.margin ?? null, saleStart: o.saleStart, saleEnd: o.saleEnd })),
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
    if (!parsed.success) return json(400, { error: parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") });
    await repo.putSetting(HOLD_SELL_SETTING, parsed.data);
    return json(200, parsed.data);
  },
  "GET /targets": async () => {
    // The target share and band per asset class (road map 8); null until set.
    return json(200, { targets: (await repo.getSetting<Targets>(TARGETS_SETTING)) ?? null });
  },
  "PUT /targets": async ({ event }) => {
    // The targets to keep; { reset: true } removes them.
    const body = bodyOf(event) as Record<string, unknown> | undefined;
    if (body?.["reset"] === true) {
      await repo.deleteSetting(TARGETS_SETTING);
      return json(200, { targets: null });
    }
    const parsed = TargetsInput.safeParse(body);
    if (!parsed.success) return json(400, { error: parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") });
    await repo.putSetting(TARGETS_SETTING, parsed.data);
    return json(200, { targets: parsed.data });
  },
  "GET /regions": async () => {
    // The equity funds' regions (by ISIN, from the instruments) and the target per region (null until set); the app
    // sums them over the latest snapshot's holdings (core/regions).
    const funds: Record<string, FundRegions> = {};
    for (const i of await repo.listInstruments()) if (i.regions) funds[i.isin] = { regions: i.regions, regionsAsOf: i.regionsAsOf ?? "" };
    return json(200, { funds, targets: (await repo.getSetting<RegionTargets>(REGION_TARGETS_SETTING)) ?? null });
  },
  "PUT /regions/targets": async ({ event }) => {
    // The targets per region to keep; { reset: true } removes them.
    const body = bodyOf(event) as Record<string, unknown> | undefined;
    if (body?.["reset"] === true) {
      await repo.deleteSetting(REGION_TARGETS_SETTING);
      return json(200, { targets: null });
    }
    const parsed = RegionTargetsInput.safeParse(body);
    if (!parsed.success) return json(400, { error: parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") });
    await repo.putSetting(REGION_TARGETS_SETTING, parsed.data);
    return json(200, { targets: parsed.data });
  },
  "GET /quality": async () => {
    // The latest data-quality report (the `quality` job), or null before its first run.
    return json(200, (await repo.getQualityReport()) ?? null);
  },
  "GET /status": async () => {
    // Every job's latest run (lib/jobs.ts), and how many revaluations failed 3 times and wait in the dead-letter
    // queue (a later successful run doesn't revalue their range).
    const [runs, deadLetter] = await Promise.all([
      Promise.all(JOB_NAMES.map(async (j) => [j, (await jobRuns(j).latest(j)) ?? null] as const)),
      deadLetterCount(),
    ]);
    return json(200, { now: new Date().toISOString(), jobs: Object.fromEntries(runs), deadLetter });
  },
};

async function respond(event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<APIGatewayProxyResultV2> {
  if (!hasAnyGroup(event.requestContext.authorizer?.jwt?.claims, ACCESS_GROUPS)) return json(403, { error: "This account has no access" });
  const route = event.routeKey; // e.g. "GET /holdings"
  const q = event.queryStringParameters ?? {};
  const isin = event.pathParameters?.["isin"];

  try {
    const from = q["from"] ? dateParam(q, "from") : addDays(today(), -365);
    const to = q["to"] ? dateParam(q, "to") : today();
    const handle = ROUTES[route];
    if (!handle) return json(404, { error: `No route ${route}` });
    // Path parameters checked once for every route that has them (the handlers narrow the type again).
    if (route.includes("{isin}") && !(isin && ISIN.test(isin))) return json(400, { error: "Invalid ISIN" });
    return await handle({ event, q, isin, from, to, route });
  } catch (err) {
    if (err instanceof BadRequest) return json(400, { error: err.message });
    // The details (table names, SDK messages) stay in the log; the browser gets the request id to find them.
    const requestId = event.requestContext.requestId;
    console.error(`${route} failed (request ${requestId}):`, err);
    return json(500, { error: `Something went wrong on the server (request ${requestId})` });
  }
}
