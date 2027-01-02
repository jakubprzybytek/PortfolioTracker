// The daily e-mail of bonds that joined or left the market (docs/catalyst.md, "Daily report"), as CatalystViewer's
// "Catalyst Update Report": what's new since the last report, and what ended and how. Pure: the job
// (jobs/catalyst/handlers/report.ts) reads the table, picks the bonds with `reportChanges` and sends `renderReport`.

import type { IsoDate } from "../dates.ts";
import type { CatalystBondItem } from "./items.ts";
import type { IssuerSignals } from "./screen.ts";
import type { Coupon } from "./terms.ts";
import type { BondOutcome } from "./trackRecord.ts";

/**
 * The bonds to report when the last report went up to the session `from` and the latest loaded is `through`: those
 * first seen after `from`, and those ended whose last session is `from` or later (they were in the file the last
 * report saw, and are gone now). A run that was missed is caught up by the next, as `from` only moves when one runs.
 */
export function reportChanges(
  bonds: CatalystBondItem[],
  from: IsoDate,
  through: IsoDate,
): { added: CatalystBondItem[]; ended: CatalystBondItem[] } {
  const byCode = (a: CatalystBondItem, b: CatalystBondItem) => a.code.localeCompare(b.code);
  return {
    added: bonds.filter((b) => b.firstSeen > from && b.firstSeen <= through).sort(byCode),
    ended: bonds.filter((b) => b.status === "ended" && b.lastSeen >= from && b.lastSeen < through).sort(byCode),
  };
}

export interface ReportBond {
  isin: string;
  code: string;
  segment: string;
  currency: string;
  maturity: IsoDate | null;
  nominal: number | null;
  /** The company's short name, else the name obligacje.pl lists, else none yet. */
  issuer: string | null;
  industry?: string;
  coupon?: Coupon;
  /** The amount in circulation (obligacje.pl), in the bond's currency. */
  issueAmount?: number | null;
  secured?: boolean | null;
  /** The issuer's scorecard (from its company's analysis), when the bond has a screen row. */
  scorecard?: IssuerSignals;
  firstSeen: IsoDate;
  lastSeen: IsoDate;
}

export interface EndedReportBond extends ReportBond {
  outcome: BondOutcome;
  inferred: boolean;
  /** How it ended, in words (the track record's note). */
  note: string;
  lastClose: number | null;
}

export interface DailyReport {
  /** The sessions covered: after `from`, up to `through`. */
  from: IsoDate;
  through: IsoDate;
  added: ReportBond[];
  ended: EndedReportBond[];
}

const SEGMENT: Record<string, string> = {
  corporate: "corporate",
  municipal: "municipal",
  treasury: "treasury",
  "mortgage-covered": "covered (mortgage)",
  "public-covered": "covered (public)",
  cooperative: "co-operative",
  bank: "bank",
  convertible: "convertible",
  other: "other",
};

export const OUTCOME_LABEL: Record<BondOutcome, string> = {
  repaid: "repaid at maturity",
  early: "redeemed early",
  "below-par": "ended below par",
  "past-maturity": "past maturity",
  "not-paid": "not paid",
  "paid-late": "paid late",
  listed: "still listed",
  unknown: "ended, reason unknown",
};

/** Outcomes that call for a look: shown in red. */
const BAD: BondOutcome[] = ["below-par", "past-maturity", "not-paid", "paid-late", "unknown"];

const num = (x: number, d = 2) =>
  x.toLocaleString("pl-PL", { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/ /g, " ");
const money = (x: number, currency: string) => `${num(x, 0)} ${currency}`;
const millions = (x: number, currency: string) => `${num(x / 1e6, 1)}m ${currency}`;

export function couponText(c: Coupon | undefined): string | null {
  if (!c) return null;
  if (c.kind === "FIXED") return c.rate !== undefined ? `fixed ${num(c.rate * 100)}%` : "fixed";
  if (c.kind === "FLOATING") return `${c.base ?? "floating"} + ${num((c.margin ?? 0) * 100)}%`;
  if (c.kind === "ZERO") return "zero coupon";
  return null;
}

/** "4 green, 1 yellow, 1 red (debt service)", "no report", "out of scope"; null without a company. */
export function scorecardText(s: IssuerSignals | undefined): string | null {
  if (!s) return null;
  if (s.state === "no-report") return "no report imported";
  if (s.state === "out-of-scope") return "not scored (out of scope)";
  const of = (c: string) => s.dimensions.filter((d) => d.signal === c);
  const reds = of("red");
  const parts = [
    `${of("green").length} green`,
    `${of("yellow").length} yellow`,
    `${reds.length} red${reds.length ? ` (${reds.map((d) => d.name).join(", ")})` : ""}`,
  ];
  return `${parts.join(", ")}${s.confidence ? `; confidence ${s.confidence}` : ""}${s.latestPeriodEnd ? `; FY${s.latestPeriodEnd.slice(0, 4)}` : ""}`;
}

/** The facts of a bond, one per line, label and value. */
function facts(b: ReportBond): [string, string][] {
  const out: [string, string][] = [];
  out.push(["Issuer", `${b.issuer ?? "not known yet"}${b.industry ? ` (${b.industry})` : ""}`]);
  out.push(["Type", `${SEGMENT[b.segment] ?? b.segment}, ${b.currency}`]);
  const coupon = couponText(b.coupon);
  out.push(["Coupon", coupon ?? "terms not read yet"]);
  if (b.maturity) out.push(["Maturity", b.maturity]);
  if (b.nominal !== null) out.push(["Nominal", money(b.nominal, b.currency)]);
  if (b.issueAmount) out.push(["Issue", millions(b.issueAmount, b.currency)]);
  if (b.secured !== undefined && b.secured !== null) out.push(["Secured", b.secured ? "yes" : "no"]);
  const card = scorecardText(b.scorecard);
  if (card) out.push(["Scorecard", card]);
  return out;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const shortDate = (d: IsoDate) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** The subject: "Catalyst: 2 new bonds, 1 ended (3 Dec)"; other stages than prod say theirs. */
export function reportSubject(r: DailyReport, stage: string): string {
  const parts = [
    r.added.length ? plural(r.added.length, "new bond", "new bonds") : "",
    r.ended.length ? `${r.ended.length} ended` : "",
  ].filter(Boolean);
  return `Catalyst: ${parts.join(", ") || "no changes"} (${shortDate(r.through)})${stage === "prod" ? "" : ` [${stage}]`}`;
}

/**
 * The e-mail: HTML (inline styles: mail clients drop style sheets; one column, so it reads on a phone) and the same as
 * plain text. `appUrl` is the site, for each bond's link to its panel.
 */
export function renderReport(
  r: DailyReport,
  appUrl: string,
  stage: string,
): { subject: string; html: string; text: string } {
  const subject = reportSubject(r, stage);
  const link = (b: ReportBond) => `${appUrl}/#/catalyst?bond=${b.isin}`;
  // Corporate first: they're the ones a scorecard and a premium are for; then the rest by segment.
  const order = (a: ReportBond, b: ReportBond) =>
    Number(b.segment === "corporate") - Number(a.segment === "corporate") ||
    a.segment.localeCompare(b.segment) ||
    a.code.localeCompare(b.code);
  const added = [...r.added].sort(order);
  const ended = [...r.ended].sort(order);
  const span = r.from === r.through ? r.through : `sessions after ${r.from} up to ${r.through}`;

  const endedFacts = (b: EndedReportBond): [string, string][] => [
    ["Ended", `${OUTCOME_LABEL[b.outcome]}${b.inferred ? " (inferred from trading)" : ""}`],
    ["How", b.note],
    ...facts(b),
    ["Listed", `${b.firstSeen} to ${b.lastSeen}`],
  ];

  const card = (b: ReportBond, rows: [string, string][], bad = false) =>
    `<div style="border:1px solid ${bad ? "#e0a0a0" : "#d6dbe1"};border-radius:8px;padding:8px 12px;margin:8px 0;background:${bad ? "#fff6f6" : "#ffffff"}">` +
    `<div style="font-size:16px;font-weight:600"><a href="${esc(link(b))}" style="color:#1a5fb4;text-decoration:none">${esc(b.code)}</a> <span style="color:#6b7280;font-weight:400;font-size:12px">${esc(b.isin)}</span></div>` +
    rows
      .map(
        ([k, v]) =>
          `<div style="margin-top:2px"><span style="color:#6b7280;font-size:12px">${esc(k)}:</span> ${esc(v)}</div>`,
      )
      .join("") +
    `</div>`;
  const section = (title: string, body: string) =>
    `<h2 style="font-size:17px;margin:18px 0 4px">${esc(title)}</h2>${body}`;

  const html =
    `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head>` +
    `<body style="margin:0;padding:8px;background:#f3f4f6;font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px;line-height:1.4;color:#1f2937">` +
    `<div style="max-width:600px;margin:auto;background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:4px 16px 16px">` +
    `<p style="color:#6b7280;margin:12px 0 0">Catalyst, ${esc(span)}</p>` +
    (added.length ? section(`New bonds (${added.length})`, added.map((b) => card(b, facts(b))).join("")) : "") +
    (ended.length
      ? section(`Ended (${ended.length})`, ended.map((b) => card(b, endedFacts(b), BAD.includes(b.outcome))).join(""))
      : "") +
    `<p style="color:#6b7280;font-size:12px;margin-top:16px">Portfolio Tracker, <a href="${esc(appUrl)}/#/catalyst" style="color:#1a5fb4">Catalyst</a>. Terms come from obligacje.pl the morning after a listing; a bond without them is read again the next day.</p>` +
    `</div></body></html>`;

  const block = (b: ReportBond, rows: [string, string][]) =>
    [`${b.code} (${b.isin})`, ...rows.map(([k, v]) => `  ${k}: ${v}`), `  ${link(b)}`].join("\n");
  const text = [
    `Catalyst, ${span}`,
    ...(added.length ? ["", `NEW BONDS (${added.length})`, ...added.map((b) => `\n${block(b, facts(b))}`)] : []),
    ...(ended.length ? ["", `ENDED (${ended.length})`, ...ended.map((b) => `\n${block(b, endedFacts(b))}`)] : []),
    "",
    `Portfolio Tracker: ${appUrl}/#/catalyst`,
  ].join("\n");

  return { subject, html, text };
}
