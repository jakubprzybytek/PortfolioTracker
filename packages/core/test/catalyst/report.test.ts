import { describe, expect, it } from "vitest";
import type { CatalystBondItem } from "../../src/catalyst/items.ts";
import {
  couponText,
  type DailyReport,
  type EndedReportBond,
  type ReportBond,
  renderReport,
  reportChanges,
  reportSubject,
  scorecardText,
} from "../../src/catalyst/report.ts";

const item = (b: Partial<CatalystBondItem>): CatalystBondItem => ({
  PK: `BOND#${b.isin ?? "PLX"}`,
  SK: "META",
  GSI1PK: "BOND",
  GSI1SK: b.code ?? "X",
  isin: "PLX",
  code: "X",
  segment: "corporate",
  currency: "PLN",
  markets: ["GPW RR"],
  maturity: "2029-01-01",
  nominal: 100,
  status: "listed",
  firstSeen: "2020-01-02",
  lastSeen: "2026-12-03",
  updatedAt: "",
  ...b,
});

describe("reportChanges", () => {
  // The last report went up to 2026-12-02; the latest session loaded is 2026-12-04 (two sessions to cover).
  const bonds = [
    item({ isin: "PLNEW1", code: "NEW1229", firstSeen: "2026-12-03" }),
    item({ isin: "PLNEW2", code: "ABC1230", firstSeen: "2026-12-04" }),
    item({ isin: "PLOLDNEW", code: "OLD", firstSeen: "2026-12-02" }), // reported last time
    item({ isin: "PLEND1", code: "END1", status: "ended", lastSeen: "2026-12-02" }), // in the file the last report saw, gone on 12-03
    item({ isin: "PLEND2", code: "END2", status: "ended", lastSeen: "2026-12-03" }), // gone on 12-04
    item({ isin: "PLENDOLD", code: "ENDOLD", status: "ended", lastSeen: "2026-12-01" }), // reported last time
    item({ isin: "PLLIVE", code: "LIVE", lastSeen: "2026-12-04" }),
  ];

  it("new: first seen after the last report, up to the latest session; ended: last seen from the last report's session on", () => {
    const r = reportChanges(bonds, "2026-12-02", "2026-12-04");
    expect(r.added.map((b) => b.code)).toEqual(["ABC1230", "NEW1229"]);
    expect(r.ended.map((b) => b.code)).toEqual(["END1", "END2"]);
  });

  it("a bond seen once is new, not ended, the day it lists", () => {
    const r = reportChanges(
      [item({ isin: "PLONE", code: "ONE", firstSeen: "2026-12-04", lastSeen: "2026-12-04" })],
      "2026-12-03",
      "2026-12-04",
    );
    expect(r.added).toHaveLength(1);
    expect(r.ended).toHaveLength(0);
  });
});

describe("texts", () => {
  it("coupons", () => {
    expect(couponText({ kind: "FIXED", rate: 0.095 })).toBe("fixed 9,50%");
    expect(couponText({ kind: "FLOATING", base: "WIBOR 3M", margin: 0.0385 })).toBe("WIBOR 3M + 3,85%");
    expect(couponText({ kind: "ZERO" })).toBe("zero coupon");
    expect(couponText(undefined)).toBeNull();
  });

  it("scorecard", () => {
    expect(
      scorecardText({
        state: "scored",
        ruleSet: "general",
        dimensions: [
          { name: "debt service", signal: "red" },
          { name: "leverage", signal: "green" },
          { name: "liquidity", signal: "yellow" },
          { name: "profitability", signal: "green" },
        ],
        confidence: "high",
        latestPeriodEnd: "2025-12-31",
      }),
    ).toBe("2 green, 1 yellow, 1 red (debt service); confidence high; FY2025");
    expect(scorecardText({ state: "no-report", ruleSet: "general", dimensions: [] })).toBe("no report imported");
    expect(scorecardText(undefined)).toBeNull();
  });
});

describe("renderReport", () => {
  const added: ReportBond = {
    isin: "PLNEW0000011",
    code: "NEW1229",
    segment: "corporate",
    currency: "PLN",
    maturity: "2029-12-20",
    nominal: 1000,
    issuer: "New <Co>",
    industry: "Developer",
    coupon: { kind: "FLOATING", base: "WIBOR 3M", margin: 0.04 },
    issueAmount: 50_000_000,
    secured: false,
    firstSeen: "2026-12-04",
    lastSeen: "2026-12-04",
  };
  const ended: EndedReportBond = {
    ...added,
    isin: "PLEND0000011",
    code: "END1226",
    issuer: null,
    coupon: undefined,
    issueAmount: undefined,
    industry: undefined,
    firstSeen: "2022-12-01",
    lastSeen: "2026-12-03",
    outcome: "below-par",
    inferred: true,
    note: "last traded 2026-12-03 at 41.00",
    lastClose: 41,
  };
  const report: DailyReport = { from: "2026-12-03", through: "2026-12-04", added: [added], ended: [ended] };

  it("subject: counts and the session's day; other stages say theirs", () => {
    expect(reportSubject(report, "prod")).toBe("Catalyst: 1 new bond, 1 ended (4 Dec)");
    expect(reportSubject({ ...report, ended: [] }, "dev")).toBe("Catalyst: 1 new bond (4 Dec) [dev]");
  });

  it("HTML and text: each bond with its facts and a link to its panel; names escaped; a bad end marked", () => {
    const { html, text } = renderReport(report, "https://pt.example", "prod");
    expect(html).toContain('href="https://pt.example/#/catalyst?bond=PLNEW0000011"');
    expect(html).toContain("New &lt;Co&gt; (Developer)");
    expect(html).not.toContain("New <Co>");
    expect(html).toContain("WIBOR 3M + 4,00%");
    expect(html).toContain("50,0m PLN");
    expect(html).toContain("New bonds (1)");
    expect(html).toContain("Ended (1)");
    expect(html).toContain("ended below par (inferred from trading)");
    expect(html).toContain("#fff6f6");
    expect(text).toContain("NEW BONDS (1)");
    expect(text).toContain("  Coupon: WIBOR 3M + 4,00%");
    expect(text).toContain("  Issuer: not known yet");
    expect(text).toContain("  Coupon: terms not read yet");
    expect(text).toContain("  How: last traded 2026-12-03 at 41.00");
    expect(text).toContain("https://pt.example/#/catalyst?bond=PLEND0000011");
  });
});
