// The daily e-mail of bonds that joined or left the market (docs/catalyst.md, "Daily report"). Mornings after the
// terms (09:30) and GPW's measures (10:00), so a new bond has its coupon and an ended one the reason it left. It covers
// the sessions loaded since the last report (setting `report`), and sends only when there is something to say. Only
// prod sends (SES, to the `AlertEmail` secret); other stages log the e-mail instead.

import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { addDays, today } from "@portfolio/core";
import {
  bondHistory,
  type CatalystBondItem,
  type DailyReport,
  type EndedReportBond,
  issuerKey,
  type ReportBond,
  renderReport,
  reportChanges,
} from "@portfolio/core/catalyst/index";
import { Resource } from "sst";
import { runJob } from "../../lib/context.ts";
import { catalystRepo } from "../context.ts";

export const REPORT_SETTING = "report";

const ses = new SESv2Client({});

export async function handler() {
  return runJob("catalyst-report", async () => {
    const latest = await catalystRepo.latestDay();
    if (!latest) return { itemsWritten: 0, idle: true, note: "no session loaded" };
    const through = latest.date;
    const last = await catalystRepo.getSetting<{ through: string }>(REPORT_SETTING);
    // The first run reports the latest session only.
    const from =
      last?.through ??
      (await catalystRepo.listDays(addDays(through, -14), addDays(through, -1)))
        .map((d) => d.date)
        .sort()
        .at(-1) ??
      addDays(through, -1);
    if (from >= through) return { itemsWritten: 0, idle: true, note: `reported up to ${through} already` };

    const bonds = await catalystRepo.listBonds();
    const { added, ended } = reportChanges(bonds, from, through);
    const report = await buildReport(added, ended, from, through);
    let note = `${from} → ${through}: ${added.length} new, ${ended.length} ended`;
    if (added.length || ended.length) note += `; ${await send(report)}`;
    await catalystRepo.putSetting(REPORT_SETTING, { through, at: new Date().toISOString() });
    return { itemsWritten: 1, note };
  });
}

/** The bonds with what the table knows of them: terms, company, scorecard; for an ended one, how it ended. */
async function buildReport(
  added: CatalystBondItem[],
  ended: CatalystBondItem[],
  from: string,
  through: string,
): Promise<DailyReport> {
  if (!added.length && !ended.length) return { from, through, added: [], ended: [] };
  const [terms, links, entities, screen, exitsNow] = await Promise.all([
    catalystRepo.listTerms(),
    catalystRepo.listLinks(),
    catalystRepo.listEntities(),
    catalystRepo.listScreen(),
    catalystRepo.getExitsNow(),
  ]);
  const termsBy = new Map(terms.map((t) => [t.isin, t]));
  const entityBy = new Map(entities.map((e) => [e.entityId, e]));
  const linkBy = new Map(links.map((l) => [l.isin, l]));
  const screenBy = new Map(screen.map((s) => [s.isin, s]));

  const base = (b: CatalystBondItem): ReportBond => {
    const t = termsBy.get(b.isin);
    const known = t && !t.notFound ? t : undefined;
    const entityId = linkBy.get(b.isin)?.entityId;
    const e = entityId ? entityBy.get(entityId) : undefined;
    return {
      isin: b.isin,
      code: b.code,
      segment: b.segment,
      currency: b.currency,
      maturity: b.maturity,
      nominal: b.nominal,
      issuer: e?.shortName ?? known?.issuer ?? null,
      ...(e?.industry ? { industry: e.industry } : {}),
      ...(known
        ? {
            coupon: known.coupon,
            secured: known.secured ?? null,
            issueAmount: known.issueValue
              ? (known.issueValue.amount * (b.nominal ?? known.issueValue.nominal)) / known.issueValue.nominal
              : null,
          }
        : {}),
      ...(screenBy.get(b.isin)?.issuer ? { scorecard: screenBy.get(b.isin)!.issuer } : {}),
      firstSeen: b.firstSeen,
      lastSeen: b.lastSeen,
    };
  };

  const endedRows = await Promise.all(
    ended.map(async (b): Promise<EndedReportBond> => {
      const row = base(b);
      const entityId = linkBy.get(b.isin)?.entityId;
      const [events, last, payments] = await Promise.all([
        catalystRepo.listEvents(b.isin),
        catalystRepo.lastSession(b.isin),
        entityId ? catalystRepo.listPaymentEvents(entityId) : Promise.resolve([]),
      ]);
      const h = bondHistory(
        {
          isin: b.isin,
          code: b.code,
          maturity: b.maturity,
          status: b.status,
          firstSeen: b.firstSeen,
          lastSeen: b.lastSeen,
          lastClose: last?.close ?? null,
          events: events.map((x) => ({ published: x.published, action: x.action, reason: x.reason, signal: x.signal })),
        },
        today(),
        payments,
      );
      const issuer = row.issuer ?? termsBy.get(b.isin)?.issuer;
      const marked = issuer
        ? (exitsNow?.marked ?? [])
            .filter((m) => issuerKey(m.issuer) === issuerKey(issuer))
            .map((m) => `GPW marking ${m.marking}`)
        : [];
      const flags = [...marked, ...h.flags];
      return {
        ...row,
        outcome: h.outcome,
        inferred: h.inferred,
        note: flags.length ? `${h.note}; ${flags.join("; ")}` : h.note,
        lastClose: last?.close ?? null,
      };
    }),
  );
  return { from, through, added: added.map(base), ended: endedRows };
}

/** Sends the e-mail on prod; elsewhere logs it. Says which it did. */
async function send(report: DailyReport): Promise<string> {
  const stage = Resource.App.stage;
  const appUrl = process.env["APP_URL"] ?? "";
  const mail = renderReport(report, appUrl, stage);
  const to = process.env["REPORT_TO"];
  if (!to) {
    console.log(
      JSON.stringify({ event: "report not sent (no recipient on this stage)", subject: mail.subject, text: mail.text }),
    );
    return "e-mail logged";
  }
  await ses.send(
    new SendEmailCommand({
      FromEmailAddress: process.env["REPORT_FROM"],
      Destination: { ToAddresses: [to] },
      Content: {
        Simple: {
          Subject: { Data: mail.subject, Charset: "UTF-8" },
          Body: { Html: { Data: mail.html, Charset: "UTF-8" }, Text: { Data: mail.text, Charset: "UTF-8" } },
        },
      },
    }),
  );
  return "e-mail sent";
}
