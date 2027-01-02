// Catalyst: the bonds, one bond, the issuers.

import { expect, test } from "@playwright/test";

test.describe("catalyst view", () => {
  // The screen as the API serves it (int holds no Catalyst data): three listed bonds and a stale one.
  const liq = (level: string, traded30: number) => ({
    level,
    traded30,
    traded90: traded30,
    medianTurnover30: 25_000,
    trades30: 12,
    medianSpread30: 0.4,
    bid: { price: 100, volume: 50 },
    daysToSell10k: 2,
  });
  const row = (code: string, over: Record<string, unknown>) => ({
    isin: `PL${code}`.padEnd(11, "0") + "1",
    code,
    segment: "corporate",
    currency: "PLN",
    markets: ["GPW ASO"],
    maturity: "2029-08-12",
    nominal: 1000,
    issuer: "Kruk S.A.",
    coupon: { kind: "FLOATING", base: "WIBOR 3M", margin: 0.033 },
    couponText: "zmienne WIBOR 3M + 3.3%",
    date: "2026-11-05",
    market: "GPW ASO",
    price: 101,
    lastTraded: "2026-11-05",
    accruedInterest: 5.1,
    years: 2.75,
    yieldGross: 0.075,
    yieldNet: 0.061,
    projected: true,
    alternative: { label: "TOS1129 (retail, 3 y)", yieldNet: 0.039 },
    vsAlternative: 0.022,
    premium: 0.029,
    premiumBasis: "wz",
    liquidity: liq("high", 0.9),
    flags: [],
    ...over,
  });
  const DIMS = ["Debt Burden", "Debt Service", "Liquidity", "Profitability", "Asset Coverage", "Refinancing"];
  const signals = {
    state: "scored",
    ruleSet: "collector",
    confidence: "high",
    latestPeriodEnd: "2025-12-31",
    dimensions: DIMS.map((name) => ({
      name,
      signal: name === "Asset Coverage" ? "red" : "green",
      ...(name === "Debt Burden" ? { arrow: "up" } : {}),
    })),
  };
  const screen = {
    date: "2026-11-05",
    computedAt: "2026-11-05T20:00:00Z",
    curve: {
      fixed: [
        { years: 1, value: 0.04, code: "PS1127" },
        { years: 5, value: 0.055, code: "DS1031" },
      ],
      wz: [],
    },
    rows: [
      // Kruk: linked, AI analysis on, scored (red only in asset coverage). Abc: linked, AI analysis off.
      // Kruk past its record day, Abc before it (it pays accrued interest).
      row("KRU0829", {
        entityId: "0000533217",
        issuerShort: "Kruk",
        issuerLegal: "Kruk S.A.",
        aiAnalysis: true,
        industry: "Finance",
        scorecard: signals,
        period: {
          start: "2026-08-12",
          end: "2026-11-12",
          recordDate: "2026-11-04",
          paymentDate: "2026-11-12",
          settle: "2026-11-09",
        },
      }),
      row("ABC1227", {
        entityId: "0000000001",
        issuerShort: "Abc",
        issuerLegal: "Abc S.A.",
        aiAnalysis: false,
        issuer: "Abc S.A.",
        coupon: { kind: "FIXED", rate: 0.09 },
        couponText: "stałe 9%",
        years: 1.1,
        yieldNet: 0.074,
        vsAlternative: 0.035,
        premium: 0.045,
        premiumBasis: "fixed-curve",
        projected: false,
        liquidity: liq("low", 0.1),
        nominal: 100,
        period: {
          start: "2026-06-30",
          end: "2026-12-30",
          recordDate: "2026-12-22",
          paymentDate: "2026-12-30",
          settle: "2026-11-09",
        },
      }),
      row("WAW0130", {
        segment: "municipal",
        issuer: null,
        coupon: undefined,
        couponText: null,
        yieldNet: null,
        yieldGross: null,
        vsAlternative: null,
        premium: null,
        liquidity: liq("medium", 0.5),
        flags: ["no-terms"],
      }),
      row("OLD0828", { issuer: "Old S.A.", yieldNet: 0.2, liquidity: liq("none", 0), flags: ["stale"] }),
    ],
  };
  let views: { name: string; params: Record<string, string> }[] = [];
  test.beforeEach(async ({ page }) => {
    views = [];
    await page.route("**/catalyst/bonds", (r) =>
      r.fulfill({ contentType: "application/json", body: JSON.stringify(screen) }),
    );
    await page.route("**/catalyst/bonds/PL*", (r) =>
      r.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          bond: { isin: "x", code: "KRU0829", maturity: "2029-08-12", firstSeen: "2024-01-02", markets: ["GPW ASO"] },
          terms: { issuer: "Kruk S.A.", secured: false },
          coupons: [
            { start: "2020-08-12", end: "2020-11-12", recordDate: "2020-11-04", paymentDate: "2020-11-16", rate: 0.07 },
            { start: "2020-11-12", end: "2099-11-12", paymentDate: "2099-11-12", rate: 0.0713 },
          ],
          market: "GPW ASO",
          sessions: [
            { date: "2026-11-04", close: 100.9, trades: 2, turnover: 20000, nominal: 1000 },
            { date: "2026-11-05", close: 101, trades: 1, turnover: 10000, nominal: 1000 },
          ],
          quotes: [{ date: "2026-11-05", bid: { price: 100.8, volume: 50 }, ask: { price: 101.2, volume: 12 } }],
          events: [
            {
              published: "2026-05-04T08:30:00",
              action: "suspension",
              reason: "na wniosek emitenta",
              signal: "routine",
              from: "2026-05-05T00:00:00",
              to: null,
              inForce: false,
            },
          ],
          track: {
            company: null,
            prefix: "KRU",
            since: "2020-01-02",
            counts: { repaid: 1, early: 1, "below-par": 0, "past-maturity": 0, listed: 1, unknown: 0 },
            bonds: [
              {
                isin: "x",
                code: "KRU0829",
                maturity: "2029-08-12",
                status: "listed",
                lastSeen: "2026-11-05",
                lastClose: null,
                outcome: "listed",
                inferred: false,
                note: "trading",
                flags: [],
                attention: [],
              },
              {
                isin: "y",
                code: "KRU0226",
                maturity: "2026-02-10",
                status: "ended",
                lastSeen: "2026-02-02",
                lastClose: 100.1,
                outcome: "repaid",
                inferred: true,
                note: "left at maturity (2026-02-10), last price 100.10",
                flags: [],
                attention: [],
              },
              {
                isin: "z",
                code: "KRU0625",
                maturity: "2025-06-20",
                status: "ended",
                lastSeen: "2024-11-05",
                lastClose: 100.5,
                outcome: "early",
                inferred: false,
                note: "excluded 2024-11-06: przedterminowy wykup obligacji",
                flags: [],
                attention: [],
              },
            ],
            flags: [],
            attention: [
              "KRU0829: 2026-03-02: bondholders' meeting: meeting called to change the security (ESPI 9/2026)",
            ],
            reported: [
              {
                id: "ab12cd34",
                kind: "bondholders-meeting",
                date: "2026-03-02",
                codes: ["KRU0829"],
                text: "meeting called to change the security",
                source: "ESPI 9/2026",
                sourceUrl: "https://example.com/espi-9",
                quote: "Zarząd zwołuje zgromadzenie obligatariuszy",
              },
            ],
            reviewedTo: "2026-10-31",
          },
        }),
      }),
    );
    await page.route("**/catalyst/views", async (r) => {
      if (r.request().method() === "PUT")
        views = (JSON.parse(r.request().postData() ?? "{}") as { views: typeof views }).views;
      await r.fulfill({ contentType: "application/json", body: JSON.stringify({ views }) });
    });
    // The companies: Kruk (scored, one year) and Abc (AI analysis off). Writes are recorded.
    writes = [];
    review = "parsed";
    abcAi = false;
    abcKind = null;
    abcName = "review";
    await page.route(/\/catalyst\/names\//, async (r) => {
      writes.push(`${new URL(r.request().url()).pathname.replace(/^.*\/catalyst/, "")} ${r.request().postData()}`);
      abcName = "confirmed";
      await r.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ name: "ABC SPÓŁKA AKCYJNA", entityId: "0000000001", status: "confirmed" }),
      });
    });
    await page.route(/\/catalyst\/entities/, async (r) => {
      const url = new URL(r.request().url());
      const method = r.request().method();
      const body = (data: unknown) => r.fulfill({ contentType: "application/json", body: JSON.stringify(data) });
      if (method === "PUT") {
        const data = JSON.parse(r.request().postData() ?? "{}") as { status?: string; on?: boolean };
        writes.push(`${url.pathname.replace(/^.*\/catalyst/, "")} ${JSON.stringify(data)}`);
        if (data.status) review = data.status;
        if (url.pathname.endsWith("/0000000001/ai")) abcAi = data.on ?? false;
        if (url.pathname.endsWith("/entities/0000000001")) {
          abcKind = (data as { financeRuleSet?: string | null }).financeRuleSet ?? null;
          return body({ ...company("0000000001", "Abc", abcAi, null), financeRuleSet: abcKind });
        }
        return body(
          url.pathname.endsWith("/ai")
            ? { aiAnalysis: { on: data.on, by: "test", at: "2026-11-08T10:00:00Z" } }
            : { review: { status: data.status } },
        );
      }
      if (url.pathname.endsWith("/catalyst/entities"))
        return body({
          entities: [
            company("0000533217", "Kruk", true, "2026-11-02T09:00:00Z"),
            company("0000000001", "Abc", abcAi, null),
            { ...company("0000299407", "Fast Finance", false, null), bonds: 2, listed: 0 },
          ],
        });
      if (url.pathname.endsWith("/prices"))
        return body({
          company: "Kruk",
          bonds: [
            {
              isin: "PLKRK0000001",
              code: "KRU0829",
              maturity: "2029-08-12",
              status: "listed",
              points: [
                { date: "2026-01-05", close: 100.5 },
                { date: "2026-02-02", close: 100.2 },
                { date: "2026-03-02", close: 92 },
                { date: "2026-03-20", close: 85 },
              ],
            },
            {
              isin: "PLKRK0000002",
              code: "KRU0128",
              maturity: "2028-01-20",
              status: "listed",
              points: [
                { date: "2026-02-03", close: 99.8 },
                { date: "2026-03-03", close: 90 },
              ],
            },
          ],
          events: [
            {
              id: "pay:e1",
              source: "issuer",
              day: "2026-02-27",
              date: "2026-02-27",
              label: "auditor-opinion",
              weight: "flag",
              text: "Auditor refused an opinion",
              ref: "ESPI 4/2026",
              codes: [],
              tags: ["auditor-opinion"],
              reaction: { bonds: 2, before: 100, week: -9, month: -12.6 },
            },
          ],
        });
      if (url.pathname.includes("/years/"))
        return body({
          period: "2025-12-31#group",
          currency: "PLN",
          presentedUnit: 1000,
          figures: { revenue: { value: 2_900_000_000, source: ["Revenue"] } },
          lines: [
            { statement: "income", order: 0, label: "Revenue", value: 2_900_000_000, page: 12 },
            { statement: "income", order: 1, label: "Cost of sales", value: -900_000_000, page: 12 },
            { statement: "balance", order: 0, label: "Cash", value: 400_000_000, parent: 2, item: "cash" },
            { statement: "balance", order: 1, label: "Goodwill", value: 0, parent: 2 },
            { statement: "balance", order: 2, label: "Total assets", value: 400_000_000, item: "totalAssets" },
          ],
        });
      if (url.pathname.endsWith("/0000000001"))
        return body({
          ...detail(
            { ...company("0000000001", "Abc", abcAi, null), financeRuleSet: abcKind },
            { state: "no-report", ruleSet: abcKind ?? "general" },
            [],
          ),
          names: [{ name: "ABC SPÓŁKA AKCYJNA", status: abcName }],
        });
      return body(
        detail(
          company("0000533217", "Kruk", true, "2026-11-02T09:00:00Z"),
          {
            state: "scored",
            ruleSet: "collector",
            scorecard: {
              dimensions: DIMS.map((name) => ({
                name,
                signal: name === "Asset Coverage" ? "red" : "green",
                metrics: [
                  {
                    name: `${name} metric`,
                    value: 1,
                    formattedValue: "1.0×",
                    signal: name === "Asset Coverage" ? "red" : "green",
                  },
                ],
              })),
              confidence: {
                level: "high",
                periodEnd: "2025-12-31",
                yearsBehind: 0,
                years: 3,
                missing: [],
                thinDimensions: [],
                facts: [],
              },
            },
            source: {
              format: "esef",
              scope: "group",
              latestPeriodEnd: "2025-12-31",
              years: 3,
              interim: {
                periodEnd: "2026-06-30",
                months: 6,
                label: "H1 2026",
                ttm: ["revenue"],
                comparative: "H1 2025",
              },
            },
            refinancing: {
              bonds: [{ isin: "x", name: "KRU0829", maturityDay: "2029-08-12", currency: "PLN", amount: 100_000_000 }],
              report: {
                periodEnd: "2025-12-31",
                scope: "group",
                currency: "PLN",
                cash: 400_000_000,
                due12: 0,
                due24: 0,
                listed: 100_000_000,
              },
              signal: "green",
              notes: [],
            },
          },
          [
            {
              period: "2025-12-31#group",
              periodStart: "2025-01-01",
              periodEnd: "2025-12-31",
              months: 12,
              scope: "group",
              currency: "PLN",
              column: "current",
              reportPeriodEnd: "2025-12-31",
              figures: {
                revenue: { value: 2_900_000_000, source: ["Revenue"] },
                cash: { value: 400_000_000, source: ["Cash"] },
              },
              review: { status: review },
              filing: { key: "k", sha256: "abc", format: "esef", checks: [] },
              enteredBy: "you",
              importedAt: "2026-11-03T10:00:00Z",
              lines: 2,
            },
          ],
        ),
      );
    });
  });
  test.beforeEach(async ({ page }) => {
    await page.route("**/catalyst/work", (r) =>
      r.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            { kind: "judgement", who: "agent", entityId: "0000533217", name: "Kruk", detail: "no judgement yet" },
            {
              kind: "lender-kind",
              who: "you",
              entityId: "0000533217",
              name: "Kruk",
              detail: "a Finance company of no known kind",
            },
          ],
        }),
      }),
    );
    await page.route("**/catalyst/checklist**", async (r) => {
      if (r.request().method() === "PUT")
        writes.push(`${new URL(r.request().url()).pathname.replace(/^.*\/catalyst/, "")} ${r.request().postData()}`);
      await r.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          checklist: [
            {
              entityId: "0000000001",
              krs: "0000000001",
              year: 2025,
              scope: "group",
              where: "KRS repository, KRS 0000000001",
              status: "missing",
              by: "agent",
              at: "2026-11-08T10:00:00Z",
            },
          ],
        }),
      });
    });
    agentTokens = [{ id: "a1", name: "Laptop", createdAt: "2026-11-08T10:00:00Z", lastUsedAt: "2026-11-09T10:00:00Z" }];
    await page.route("**/catalyst/agent-tokens**", async (r) => {
      const method = r.request().method();
      if (method === "POST") {
        const made = {
          id: "b2",
          name: (r.request().postDataJSON() as { name: string }).name,
          createdAt: "2026-11-12T10:00:00Z",
          lastUsedAt: null,
        };
        agentTokens.push(made);
        return r.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({ ...made, token: "T".repeat(43) }),
        });
      }
      if (method === "DELETE") agentTokens = agentTokens.filter((t) => !r.request().url().endsWith(`/${t.id}`));
      await r.fulfill({ contentType: "application/json", body: JSON.stringify({ tokens: agentTokens }) });
    });
  });
  let agentTokens: { id: string; name: string; createdAt: string; lastUsedAt: string | null }[] = [];
  let writes: string[] = [];
  let review = "parsed";
  let abcAi = false;
  let abcKind: string | null = null;
  let abcName = "review";
  const company = (entityId: string, shortName: string, on: boolean, judgedAt: string | null) => ({
    entityId,
    shortName,
    legalName: `${shortName} S.A.`,
    country: "PL",
    krs: entityId,
    industry: "Finance",
    financeRuleSet: null,
    ruleSetOverride: null,
    aiAnalysis: { on },
    businessSummary: null,
    website: null,
    financialsEntityId: null,
    names: [`${shortName} S.A.`],
    bonds: 1,
    listed: 1,
    judgedAt,
  });
  const detail = (c: ReturnType<typeof company>, analysis: unknown, years: unknown[]) => ({
    company: c,
    analysis,
    years,
    filings: [],
    analyses: c.judgedAt
      ? [
          {
            at: c.judgedAt,
            markdown:
              "# Kruk\n\n- Kruk S.A.\n\n| Dimension | Signal |\n|---|---|\n| Debt service | green |\n\n**Judgement:** Debt service is comfortable.\n\nWatch the next bond.",
            by: "agent",
            source: "agent",
          },
        ]
      : [],
    documents: [
      {
        sha256: "d".repeat(64),
        fileName: "audit.pdf",
        kind: "audit",
        date: "2026-03-31",
        title: "Auditor's report FY2025",
        size: 1000,
        by: "agent (claude)",
        at: "2026-11-08T10:00:00Z",
      },
    ],
    collected: [],
    names: [],
    bonds: [],
    track: {
      company: c.shortName,
      prefix: null,
      since: "2020-01-02",
      counts: { repaid: 2, early: 0, "below-par": 0, "past-maturity": 0, listed: 1, unknown: 0 },
      bonds: [],
      flags: [],
      attention: [],
    },
  });

  test("in the menu; every listed bond but the stale ones, the best net yield first", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("nav-catalyst").click();
    await expect(page).toHaveURL(/#\/catalyst$/);
    await expect(page.getByRole("heading", { name: "Catalyst", level: 2 })).toBeVisible();
    await expect(page.getByTestId("catalyst-date")).toContainText("2026-11-05");
    const rows = page.getByTestId("catalyst-table").locator("tbody tr");
    await expect(rows).toHaveCount(3);
    expect(await rows.evaluateAll((trs) => trs.map((tr) => tr.getAttribute("data-code")))).toEqual([
      "ABC1227",
      "KRU0829",
      "WAW0130",
    ]);
    await expect(page.getByTestId("filters-summary")).toContainText("3 of 4 bonds (+ 1 stale, hidden)");
    const kru = rows.filter({ hasText: "KRU0829" });
    await expect(kru).toContainText("6,10%");
    await expect(kru).toContainText("+2,2%");
    await expect(kru).toContainText("WIBOR 3M".replace("WIBOR ", "W"));
    await expect(rows.filter({ hasText: "WAW0130" })).toContainText("no terms yet");
    // The interest period: past the record day (green), before it (amber, accrued interest paid), none without periods.
    await expect(kru.getByTestId("catalyst-period")).toHaveAttribute("data-after-record", "true");
    await expect(rows.filter({ hasText: "ABC1227" }).getByTestId("catalyst-period")).toHaveAttribute(
      "data-after-record",
      "false",
    );
    await expect(rows.filter({ hasText: "ABC1227" }).getByTestId("catalyst-period")).toHaveAttribute(
      "title",
      /day 132 of 183 .*record day 2026-12-22.*taxes the coupon in full/,
    );
    await expect(rows.filter({ hasText: "WAW0130" }).getByTestId("catalyst-period")).toHaveCount(0);

    await page.getByTestId("catalyst-stale").click();
    await expect(rows).toHaveCount(4);
  });

  test("filters and the sort are in the URL; a view saves them", async ({ page }) => {
    await page.goto("/#/catalyst");
    const rows = page.getByTestId("catalyst-table").locator("tbody tr");
    await expect(rows).toHaveCount(3);
    await page.getByTestId("catalyst-nom").selectOption("100");
    await expect(rows).toHaveCount(1); // only ABC1227 has a nominal of 100
    await page.getByTestId("catalyst-nom").selectOption("");
    await page.getByTestId("catalyst-liq").selectOption("medium");
    await expect(rows).toHaveCount(2); // KRU0829 (high) and WAW0130 (medium), not ABC1227 (low)
    await expect(page).toHaveURL(/liq=medium/);
    await page.getByTestId("sort-premium").click();
    await expect(page).toHaveURL(/sort=-premium/);
    await page.getByTestId("catalyst-view-new").click();
    await page.getByTestId("catalyst-view-name").fill("Liquid, small");
    await page.getByTestId("catalyst-view-save").click();
    await expect
      .poll(() => views.map((v) => [v.name, v.params["liq"], v.params["sort"]]))
      .toEqual([["Liquid, small", "medium", "-premium"]]);
    await page.getByTestId("filters-reset").click();
    await expect(rows).toHaveCount(3);
    await page.getByTestId("catalyst-view").selectOption("Liquid, small");
    await expect(rows).toHaveCount(2);
    await expect(page).toHaveURL(/view=Liquid/);
    // Changing a view's filters and saving them into it, without retyping its name.
    await page.getByTestId("catalyst-liq").selectOption("high");
    await expect(page.getByTestId("catalyst-view")).toContainText("Liquid, small (changed)");
    await page.getByTestId("catalyst-view-update").click();
    await expect.poll(() => views.map((v) => [v.name, v.params["liq"]])).toEqual([["Liquid, small", "high"]]);
    await expect(page.getByTestId("catalyst-view-update")).toHaveCount(0);
  });

  test("the view's companies: only these or all but these; other companies' bonds on demand; saved with the view", async ({
    page,
  }) => {
    await page.goto("/#/catalyst");
    const rows = page.getByTestId("catalyst-table").locator("tbody tr");
    await expect(rows).toHaveCount(3);
    // ＋ by Kruk's name: only Kruk's bonds; the others that pass the filters on demand, greyed.
    await rows.filter({ hasText: "KRU0829" }).hover();
    await rows.filter({ hasText: "KRU0829" }).getByTestId("catalyst-co-toggle").click();
    await expect(page).toHaveURL(/co=0000533217/);
    await expect(rows).toHaveCount(1);
    await expect(page.getByTestId("catalyst-co")).toContainText("Only Kruk");
    await expect(page.getByTestId("catalyst-others")).toContainText(
      "2 bonds from other companies match the other filters",
    );
    await page.getByTestId("catalyst-others-toggle").click();
    await expect(rows).toHaveCount(3);
    await expect(rows.filter({ hasText: "ABC1227" })).toHaveClass(/outside/);
    await rows.filter({ hasText: "ABC1227" }).getByTestId("catalyst-co-toggle").click();
    await expect(page).toHaveURL(/co=0000533217%2C0000000001/);
    // All but these: the bonds of every other company (here the one not linked).
    await page.getByTestId("catalyst-co").click();
    await expect(page.getByTestId("catalyst-co-list").locator("li")).toHaveCount(2);
    await page.getByTestId("catalyst-co-except").click();
    await expect(page).toHaveURL(/cm=out/);
    await expect(rows).toHaveCount(1);
    await expect(page.getByTestId("catalyst-others")).toHaveCount(0);
    await page.getByTestId("catalyst-co-clear").click();
    await expect(page).not.toHaveURL(/co=|cm=/);
    await expect(rows).toHaveCount(3);
    // Added from the search; saved into a view.
    await page.getByTestId("catalyst-co-search").fill("kru");
    await page.getByTestId("catalyst-co-add").click();
    await expect(rows).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("catalyst-co-pop")).toHaveCount(0);
    await page.getByTestId("catalyst-view-new").click();
    await page.getByTestId("catalyst-view-name").fill("Kruk only");
    await page.getByTestId("catalyst-view-save").click();
    await expect.poll(() => views.map((v) => [v.name, v.params["co"]])).toEqual([["Kruk only", "0000533217"]]);
    // The issuer dialog takes it off the list too.
    await rows.filter({ hasText: "KRU0829" }).getByTestId("catalyst-issuer").click();
    await expect(page.getByTestId("issuer-view-toggle")).toHaveText("In this view");
    await page.getByTestId("issuer-view-toggle").click();
    await expect(page).not.toHaveURL(/co=/);
  });

  test("a group is found by its issuers' names, and hiding one of them says which others go with it", async ({
    page,
  }) => {
    const [kruk, abc] = screen.rows;
    const group = { groupId: "LEI:GROUP", groupShort: "Granbero" };
    const rowsWithGroup = [
      kruk,
      {
        ...abc,
        ...group,
        isin: "PLG1",
        code: "GHE1",
        entityId: "1",
        issuerShort: "Ghelamco Invest",
        issuer: "Ghelamco Invest Sp. z o.o.",
      },
      {
        ...abc,
        ...group,
        isin: "PLG2",
        code: "KEM1",
        entityId: "2",
        issuerShort: "Kemberton",
        issuer: "Kemberton Sp. z o.o.",
      },
    ];
    await page.route("**/catalyst/bonds", (r) =>
      r.fulfill({ contentType: "application/json", body: JSON.stringify({ ...screen, rows: rowsWithGroup }) }),
    );
    await page.goto("/#/catalyst?co=0000533217&cm=out");
    const rows = page.getByTestId("catalyst-table").locator("tbody tr");
    await expect(rows).toHaveCount(2);
    const ghelamco = rows.filter({ hasText: "GHE1" });
    await expect(ghelamco.getByTestId("catalyst-group")).toContainText("Granbero");
    await expect(ghelamco.getByTestId("catalyst-co-toggle")).toHaveAttribute(
      "title",
      "Hide Granbero (Ghelamco Invest, Kemberton)'s bonds in this view",
    );
    await page.getByTestId("catalyst-co").click();
    await page.getByTestId("catalyst-co-search").fill("ghelamco");
    await expect(page.getByTestId("catalyst-co-add")).toContainText("Granbero Ghelamco Invest, Kemberton");
    await page.screenshot({ path: "test-results/catalyst-group.png" });
    await page.getByTestId("catalyst-co-add").click();
    await expect(page.getByTestId("catalyst-co-list")).toContainText("Granbero Ghelamco Invest, Kemberton");
    await expect(rows.filter({ hasText: /GHE1|KEM1/ })).toHaveCount(0);
  });

  test("a bond's drawer is over the sticky filters, except while a filter is being used", async ({ page }) => {
    // A short window with the drawer pulled up high: it reaches up over the filters.
    await page.setViewportSize({ width: 1333, height: 500 });
    await page.addInitScript(() => window.localStorage.setItem("portfolio-tracker.bondPanel.height", "0.75"));
    await page.goto("/#/catalyst");
    await page
      .getByTestId("catalyst-table")
      .locator("tbody tr")
      .filter({ hasText: "KRU0829" })
      .getByTestId("catalyst-bond")
      .click();
    await expect(page.getByTestId("catalyst-panel-title")).toBeVisible();
    const onTop = () =>
      page.evaluate(() => {
        const bar = document.querySelector('[data-testid="catalyst-toolbar"]')!.getBoundingClientRect();
        const drawer = document.querySelector(".chart-panel")!.getBoundingClientRect();
        // A point both cover: the filters' bottom edge, below the drawer's top.
        if (drawer.top > bar.bottom - 6) return "no overlap";
        const el = document.elementFromPoint(bar.left + bar.width / 2, bar.bottom - 4);
        return el?.closest(".chart-panel")
          ? "drawer"
          : el?.closest('[data-testid="catalyst-toolbar"]')
            ? "filters"
            : "other";
      });
    await expect.poll(onTop).toBe("drawer");
    // Typing in a filter brings the filters up; done with them, the drawer is back on top.
    await page.getByTestId("catalyst-q").focus();
    await expect.poll(onTop).toBe("filters");
    await page.getByTestId("catalyst-q").blur();
    await expect.poll(onTop).toBe("drawer");
  });

  test("a bond's panel and its issuer's dialog lead to each other", async ({ page }) => {
    // A low drawer, so the table's row stays clear of it (this test is about the links, not the drawer).
    await page.addInitScript(() => window.localStorage.setItem("portfolio-tracker.bondPanel.height", "0.3"));
    await page.goto("/#/catalyst");
    const row = page.getByTestId("catalyst-table").locator("tbody tr").filter({ hasText: "KRU0829" });
    const dialog = page.getByTestId("issuer-dialog");
    const title = page.getByTestId("catalyst-panel-title");
    // The issuer's dialog: a bond's code there gives way to that bond's panel.
    await row.getByTestId("catalyst-issuer").click();
    await dialog.getByTestId("issuer-bond").filter({ hasText: "KRU0829" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(title).toContainText("KRU0829");
    await expect(page).not.toHaveURL(/issuer=/);
    // The panel's issuer name opens the dialog again, over the panel.
    await page.getByTestId("catalyst-panel-issuer").click();
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/issuer=0000533217/);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(title).toContainText("KRU0829");
    // The bond's code in the table is a link too, as the issuer's name: it closes the panel and opens it.
    await row.getByTestId("catalyst-bond").click();
    await expect(title).toHaveCount(0);
    await row.getByTestId("catalyst-bond").click();
    await expect(title).toContainText("KRU0829");
  });

  test("a bond's price chart: the price and its change on top, a span picker, a chip per series, the day pointed at in the header", async ({
    page,
  }) => {
    await page.goto("/#/catalyst");
    await page
      .getByTestId("catalyst-table")
      .locator("tbody tr")
      .filter({ hasText: "KRU0829" })
      .getByTestId("catalyst-bond")
      .click();
    const now = page.getByTestId("catalyst-price-now");
    await expect(now).toContainText("101,00");
    await expect(now).toContainText("+0,10 since 2026-11-04");
    await expect(now).toContainText("last 2026-11-05 · traded, 10 000 zł · bid 100,80 · ask 101,20");
    // The chart has a height of its own, not what the figures leave over.
    expect((await page.getByTestId("catalyst-chart").boundingBox())!.height).toBeGreaterThanOrEqual(160);
    // Pointing at a day: its figures in the header, no box over the chart.
    const chart = (await page.getByTestId("catalyst-chart").boundingBox())!;
    await page.mouse.move(chart.x + 60, chart.y + chart.height / 2);
    await expect(now).toContainText("100,90");
    await expect(now).not.toContainText("last ");
    await page.mouse.move(chart.x + chart.width / 2, chart.y - 40);
    await expect(now).toContainText("last 2026-11-05");
    // A chip hides its series and shows it again.
    const series = page.getByTestId("catalyst-series");
    const lines = page.getByTestId("catalyst-chart").locator(".recharts-line");
    const before = await lines.count();
    // The price is a line: no filled area over the bid, ask and turnover.
    await expect(page.getByTestId("catalyst-chart").locator(".recharts-area")).toHaveCount(0);
    await series.getByRole("button", { name: "Bid" }).click();
    await expect(series.getByRole("button", { name: "Bid" })).toHaveAttribute("aria-pressed", "false");
    await expect(lines).toHaveCount(before - 1);
    await series.getByRole("button", { name: "Bid" }).click();
    await expect(lines).toHaveCount(before);
    // The span: the sessions read from 3 months back.
    const asked = page.waitForRequest(
      (r) =>
        /\/catalyst\/bonds\/PL[^/]*\?.*from=/.test(r.url()) &&
        r.url().includes(`from=${new Date(Date.now() - 91 * 86_400_000).toISOString().slice(0, 7)}`),
    );
    await page.getByTestId("catalyst-range").getByRole("button", { name: "3M" }).click();
    await asked;
    await expect(page.getByTestId("catalyst-range").getByRole("button", { name: "3M" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("a bond's premium against its issuer, sector and market: what moved it, in a line; a fixed coupon's yield against the State's", async ({
    page,
  }) => {
    const dates = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05"];
    const band = (m: number) => ({ median: m, q1: m - 0.01, q3: m + 0.01 });
    const premium = (basis: "wz" | "fixed-curve") => ({
      basis,
      industry: "Finance",
      issuerBonds: 2,
      // The bond and its issuer's other bonds widen by 2 pp; Finance and the market stay.
      series: dates.map((date, i) => ({
        date,
        bond: i === 1 ? null : 0.03 + (i * 0.02) / 3,
        issuer: 0.025 + (i * 0.015) / 3,
        sector: band(0.028),
        market: band(0.03),
      })),
      moves: {
        from: "2026-11-02",
        to: "2026-11-05",
        bond: 0.02,
        issuer: 0.015,
        sector: 0,
        market: 0,
        verdict: "issuer",
      },
      ...(basis === "fixed-curve"
        ? {
            yields: [
              { date: "2026-11-02", yield: 0.08, gov: 0.05 },
              { date: "2026-11-05", yield: 0.1, gov: 0.05 },
            ],
          }
        : {}),
    });
    let basis: "wz" | "fixed-curve" = "wz";
    await page.route("**/catalyst/bonds/PL*", (r) =>
      r.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          bond: { isin: "x", code: "KRU0829", maturity: "2029-08-12", firstSeen: "2024-01-02", markets: ["GPW ASO"] },
          terms: null,
          coupons: [],
          market: "GPW ASO",
          sessions: dates.map((date) => ({ date, close: 101, trades: 1, turnover: 10000, nominal: 1000 })),
          quotes: [],
          events: [],
          track: {
            company: null,
            prefix: "KRU",
            since: "2020-01-02",
            counts: { repaid: 0, early: 0, "below-par": 0, "past-maturity": 0, listed: 1, unknown: 0 },
            bonds: [],
            flags: [],
            attention: [],
            reported: [],
          },
          company: null,
          premium: premium(basis),
        }),
      }),
    );
    await page.goto("/#/catalyst");
    await page
      .getByTestId("catalyst-table")
      .locator("tbody tr")
      .filter({ hasText: "KRU0829" })
      .getByTestId("catalyst-bond")
      .click();
    const views = page.getByTestId("catalyst-chart-view");
    // A floating bond: price and premium, no yield.
    await expect(views.getByRole("tab")).toHaveText(["Price", "Premium"]);
    await views.getByRole("tab", { name: "Premium" }).click();
    const now = page.getByTestId("catalyst-premium-now");
    await expect(now).toContainText("5,00 pp");
    await expect(now).toContainText("+2,00 pp since 2026-11-02");
    await expect(now).toContainText("last trade 2026-11-05 · issuer 4,00 pp · Finance 2,80 pp · market 3,00 pp");
    await expect(page.getByTestId("catalyst-premium-verdict")).toContainText(
      "Mostly the issuer (its other bonds moved too, the sector didn't). This bond +2,00 pp · issuer +1,50 pp · Finance 0,00 pp · market 0,00 pp",
    );
    await expect(page.getByTestId("catalyst-premium-series").getByRole("button")).toHaveText([
      "KRU0829",
      "Issuer's other bonds",
      "Finance median",
      "Market median",
    ]);
    // Pointing at a day: its figures in the header.
    const chart = (await page.getByTestId("catalyst-premium-chart").boundingBox())!;
    await page.mouse.move(chart.x + 60, chart.y + chart.height / 2);
    await expect(now).toContainText("2026-11-02 · issuer 2,50 pp");
    await expect(now).toContainText("3,00 pp");
    // A fixed coupon: the yield view too, the State's under it.
    basis = "fixed-curve";
    await page.getByTestId("catalyst-range").getByRole("button", { name: "6M" }).click();
    await expect(views.getByRole("tab")).toHaveText(["Price", "Premium", "Yield"]);
    await views.getByRole("tab", { name: "Yield" }).click();
    await expect(page.getByTestId("catalyst-yield-now")).toContainText("10,00%");
    await expect(page.getByTestId("catalyst-yield-now")).toContainText("State 5,00% · premium 5,00 pp");
  });

  test("on a phone: a bond opens as a page of its own, the chart first; Back goes back to the list", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/catalyst");
    await page.getByTestId("catalyst-row").filter({ hasText: "KRU0829" }).getByRole("button").first().click();
    const bondPage = page.locator(".panel-page");
    await expect(bondPage).toBeVisible();
    // The whole screen, the chart a good part of it.
    expect((await bondPage.boundingBox())!).toMatchObject({ x: 0, y: 0, width: 390, height: 844 });
    expect((await page.getByTestId("catalyst-chart").boundingBox())!.height).toBeGreaterThanOrEqual(240);
    await expect(page).toHaveURL(/bond=/);
    // The phone's Back closes it, and the list is still there.
    await page.goBack();
    await expect(bondPage).toHaveCount(0);
    await expect(page).not.toHaveURL(/bond=/);
    await expect(page).toHaveURL(/#\/catalyst/);
    await expect(page.getByTestId("catalyst-row").first()).toBeVisible();
    // ‹ does the same.
    await page.getByTestId("catalyst-row").filter({ hasText: "KRU0829" }).getByRole("button").first().click();
    await expect(bondPage).toBeVisible();
    // The coupons (one paid after its period ends, so a "To" column too): the table scrolls, not the page and its tabs.
    await page.getByTestId("catalyst-tab-coupons").click();
    await expect(page.getByTestId("catalyst-coupons")).toContainText("To");
    expect(await page.locator(".panel-page-body").evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await page.getByTestId("catalyst-tab-price").click();
    await page.getByTestId("chart-panel-close").click();
    await expect(bondPage).toHaveCount(0);
    await expect(page).not.toHaveURL(/bond=/);
  });

  test("a row opens its panel: price and liquidity, the yield's make-up, the coupons", async ({ page }) => {
    await page.goto("/#/catalyst");
    await page.getByTestId("catalyst-table").locator("tbody tr").filter({ hasText: "KRU0829" }).click();
    await expect(page.getByTestId("catalyst-panel-title")).toContainText("KRU0829");
    const liquidity = page.getByTestId("catalyst-liquidity");
    await expect(liquidity).toContainText("Buy at (ask)101,20 · 12 bonds offered");
    await expect(liquidity).toContainText("Sell at (bid)100,80 · 50 bonds wanted");
    await page.getByTestId("catalyst-tab-yield").click();
    await expect(page.getByTestId("catalyst-yield-facts")).toContainText("TOS1129 (retail, 3 y)");
    await page.getByTestId("catalyst-tab-coupons").click();
    await expect(page.locator(".cat-period-now")).toContainText(
      "Past the record day (2026-11-04): this coupon (paid 2026-11-12) goes to the seller",
    );
    const periods = page.getByTestId("catalyst-coupons").locator("tbody tr");
    await expect(periods).toHaveCount(2);
    // The latest period first, and it's the current one.
    await expect(periods.first()).toContainText("2099-11-12");
    await expect(periods.first()).toHaveClass(/current/);
    await expect(periods.nth(1)).not.toHaveClass(/current/);
    await expect(page).toHaveURL(/tab=coupons/);
    await page.getByTestId("catalyst-tab-track").click();
    await expect(page.getByTestId("catalyst-track-summary")).toContainText("Bonds coded KRU… since2020-01");
    await expect(page.getByTestId("catalyst-track-summary")).toContainText("Repaid1Redeemed early1");
    await expect(page.getByTestId("catalyst-events")).toContainText("2026-05-04 suspended (na wniosek emitenta)");
    await expect(page.getByTestId("catalyst-track").locator("tbody tr")).toHaveCount(3);
    // What the issuer's own reports say, with the report and its passage; and how far they were read.
    const reported = page.getByTestId("catalyst-track-reported");
    await expect(reported).toContainText(
      "Bondholders' meeting 2026-03-02 · KRU0829 · meeting called to change the security",
    );
    await expect(reported.getByRole("link", { name: "ESPI 9/2026" })).toHaveAttribute(
      "href",
      "https://example.com/espi-9",
    );
    await expect(reported.locator("blockquote")).toHaveText("Zarząd zwołuje zgromadzenie obligatariuszy");
    await expect(page.getByTestId("catalyst-track")).toContainText("the issuer's current reports, read to 2026-10-31");
    await expect(page.getByTestId("catalyst-track-summary")).not.toContainText("Not paid");
  });

  test("the chart: the filtered bonds against the State's curve", async ({ page }) => {
    await page.goto("/#/catalyst?chart=1");
    await expect(
      page.getByTestId("catalyst-chart").locator(".recharts-scatter-symbol, .recharts-symbols, circle"),
    ).not.toHaveCount(0);
  });

  test("on a phone: three-line rows", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/catalyst");
    await expect(page.getByTestId("catalyst-row")).toHaveCount(3);
    await page.getByTestId("catalyst-row").first().getByRole("button").click();
    await expect(page.getByTestId("catalyst-panel-title")).toBeVisible();
  });

  test("the issuer column: six dots, AI analysis off by default; filtered by the scorecard", async ({ page }) => {
    await page.goto("/#/catalyst");
    const rows = page.getByTestId("catalyst-table").locator("tbody tr");
    await expect(rows.filter({ hasText: "KRU0829" }).getByTestId("issuer-dots").locator(".cat-dot")).toHaveCount(6);
    await expect(rows.filter({ hasText: "KRU0829" }).locator(".cat-dot.red")).toHaveCount(1);
    await expect(rows.filter({ hasText: "ABC1227" }).getByTestId("issuer-ai-off")).toHaveText("AI analysis off");
    // No red in debt service and refinancing: Kruk (red only in asset coverage); "no red" at all: nobody.
    await page.getByTestId("catalyst-sc").selectOption("nored-sr");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("KRU0829");
    await expect(page).toHaveURL(/sc=nored-sr/);
    await page.getByTestId("catalyst-sc").selectOption("nored");
    await expect(rows.first()).toContainText("No bonds match the filters.");
  });

  test("the issuer dialog: scorecard, judgement, a year marked hand-checked, the lines behind a figure", async ({
    page,
  }) => {
    await page.goto("/#/catalyst");
    await page
      .getByTestId("catalyst-table")
      .locator("tbody tr")
      .filter({ hasText: "KRU0829" })
      .getByTestId("catalyst-issuer")
      .click();
    await expect(page).toHaveURL(/issuer=0000533217/);
    const dialog = page.getByTestId("issuer-dialog");
    await expect(dialog.getByTestId("issuer-name")).toHaveText("Kruk");
    await expect(dialog.getByTestId("issuer-dimension")).toHaveCount(6);
    await expect(dialog.getByTestId("issuer-source")).toContainText(
      "ESEF, group accounts, FY2025 and 2 earlier + H1 2026 (TTM to 2026-06-30, unaudited) · judgement 2026-11-02",
    );
    await expect(dialog.getByTestId("issuer-source-interim")).toContainText("+ H1 2026 (TTM to 2026-06-30, unaudited)");
    // The summary is the "Judgement:" paragraph, not the header.
    await expect(dialog.getByTestId("issuer-judgement")).toHaveText("Judgement: Debt service is comfortable.");
    await expect(dialog.getByTestId("issuer-bonds").locator("tbody tr")).toHaveCount(1);
    await dialog.getByTestId("issuer-tab-financials").click();
    await expect(page).toHaveURL(/itab=financials/);
    await expect(dialog.getByTestId("issuer-years")).toContainText("2 900,0");
    // Figures by statement, the balance sheet first.
    await expect(dialog.getByTestId("issuer-years").locator("tr.cat-section-row")).toHaveText([
      "Balance sheet",
      "Income statement",
    ]);
    await dialog.getByTestId("issuer-year-check").click();
    await expect
      .poll(() => writes)
      .toEqual([`/entities/0000533217/years/${encodeURIComponent("2025-12-31#group")} {"status":"hand-checked"}`]);
    await expect(dialog.getByTestId("issuer-year-review")).toContainText("hand-checked");
    await dialog.getByTestId("issuer-years").getByRole("button", { name: "2 900,0" }).click();
    await expect(dialog.getByTestId("issuer-lines")).toContainText("Revenue, FY2025");
    await expect(dialog.getByTestId("issuer-lines").locator("tbody tr")).toHaveCount(1);
    // The whole statements: indented by their parent links, the total in bold, empty lines hidden until asked.
    await dialog.getByTestId("issuer-year-lines").click();
    const balance = dialog.getByTestId("issuer-lines").locator("details").first();
    await expect(balance.locator("tbody tr")).toHaveCount(2);
    await expect(balance.locator('tr[data-depth="1"]')).toContainText("Cash");
    await expect(balance.locator("tr.cat-subtotal")).toContainText("Total assets");
    await dialog.getByTestId("issuer-lines-empty").click();
    await expect(balance.locator("tbody tr")).toHaveCount(3);
    // Prices & events: its bonds' prices with the events marked, and how the prices moved after each.
    await dialog.getByTestId("issuer-tab-prices").click();
    await expect(dialog.getByTestId("issuer-prices-chart").locator(".recharts-reference-line")).not.toHaveCount(0);
    await expect(dialog.getByTestId("issuer-prices-events").locator("tbody tr")).toHaveCount(1);
    await expect(dialog.getByTestId("issuer-prices-events")).toContainText("Auditor refused an opinion");
    await expect(dialog.getByTestId("issuer-prices-events")).toContainText("−12,60");
    // Judgements render as GitHub Markdown (a table); other documents are listed with the statements.
    await dialog.getByTestId("issuer-tab-judgements").click();
    await expect(dialog.getByTestId("issuer-judgements").locator("table")).toHaveCount(1);
    await dialog.getByTestId("issuer-tab-documents").click();
    await expect(dialog.getByTestId("issuer-other-documents")).toContainText("Auditor's report FY2025");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page).not.toHaveURL(/issuer=/);
  });

  test("the issuer dialog while the company loads: its summary's shape, pulsing", async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((r) => {
      release = r;
    });
    await page.route(/\/catalyst\/entities\/0000533217$/, async (r) => {
      await held;
      await r.fallback();
    });
    await page.goto("/#/catalyst?issuer=0000533217");
    const dialog = page.getByTestId("issuer-dialog");
    await expect(dialog.getByTestId("issuer-loading")).toBeVisible();
    release();
    await expect(dialog.getByTestId("issuer-judgement")).toBeVisible();
    await expect(dialog.getByTestId("issuer-loading")).toHaveCount(0);
  });

  test("AI analysis off: shown in place of the scorecard, enabled from the dialog", async ({ page }) => {
    await page.goto("/#/catalyst?issuer=0000000001");
    const dialog = page.getByTestId("issuer-dialog");
    await expect(dialog.getByTestId("issuer-ai-off-callout")).toContainText("AI analysis off");
    await dialog.getByTestId("issuer-ai-enable").click();
    await expect.poll(() => writes).toEqual(['/entities/0000000001/ai {"on":true}']);
    await expect(dialog.getByTestId("issuer-ai-switch")).toBeChecked();
  });

  test("a lender's kind is set from the dialog and picks its rules", async ({ page }) => {
    await page.goto("/#/catalyst?issuer=0000000001");
    const dialog = page.getByTestId("issuer-dialog");
    await expect(dialog.getByTestId("issuer-kind")).toHaveValue("");
    await dialog.getByTestId("issuer-kind").selectOption("collector");
    await expect.poll(() => writes).toEqual(['/entities/0000000001 {"financeRuleSet":"collector"}']);
    await expect(dialog).toContainText("debt collector rules");
    await expect(dialog.getByTestId("issuer-kind")).toHaveValue("collector");
    await dialog.getByTestId("issuer-kind").selectOption("");
    await expect
      .poll(() => writes)
      .toEqual(['/entities/0000000001 {"financeRuleSet":"collector"}', '/entities/0000000001 {"financeRuleSet":null}']);
  });

  test("a listed name whose legal name differs is confirmed from the dialog", async ({ page }) => {
    await page.goto("/#/catalyst?issuer=0000000001");
    const dialog = page.getByTestId("issuer-dialog");
    await expect(dialog.getByTestId("issuer-name-review")).toContainText("ABC SPÓŁKA AKCYJNA");
    await dialog.getByTestId("issuer-name-confirm").click();
    await expect
      .poll(() => writes)
      .toEqual([`/names/${encodeURIComponent("ABC SPÓŁKA AKCYJNA")} {"entityId":"0000000001"}`]);
    await expect(dialog.getByTestId("issuer-name-review")).toHaveCount(0);
  });

  test("the issuers view shows companies without listed bonds on demand", async ({ page }) => {
    await page.goto("/#/catalyst/issuers");
    const rows = page.getByTestId("issuers-table").locator("tbody tr");
    await expect(rows).toHaveCount(2);
    await page.getByTestId("issuers-listed").selectOption("none");
    await expect(page).toHaveURL(/listed=none/);
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Fast Finance");
    await expect(rows.first().getByTestId("issuers-no-bonds")).toBeVisible();
    await page.getByTestId("issuers-listed").selectOption("all");
    await expect(rows).toHaveCount(3);
    await rows.filter({ hasText: "Fast Finance" }).click();
    await expect(page).toHaveURL(/issuer=0000299407/);
  });

  test("the issuers view: one row per company, its switch, a row opens the dialog", async ({ page }) => {
    await page.goto("/#/catalyst");
    await page.getByTestId("catalyst-tab-issuers").click();
    await expect(page).toHaveURL(/#\/catalyst\/issuers$/);
    const rows = page.getByTestId("issuers-table").locator("tbody tr");
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: "Kruk" })).toContainText("2026-11-02");
    await expect(rows.filter({ hasText: "Abc" }).getByTestId("issuer-ai-off")).toBeVisible();
    await page.getByTestId("issuers-ai").selectOption("on");
    await expect(rows).toHaveCount(1);
    await page.getByTestId("issuers-ai").selectOption("");
    // The box shows the saved state: it's ticked once the switch is stored.
    await rows.filter({ hasText: "Abc" }).getByTestId("issuers-ai-switch").click();
    await expect.poll(() => writes).toEqual(['/entities/0000000001/ai {"on":true}']);
    await expect(rows.filter({ hasText: "Abc" }).getByTestId("issuers-ai-switch")).toBeChecked();
    await rows.filter({ hasText: "Kruk" }).click();
    await expect(page.getByTestId("issuer-dialog").getByTestId("issuer-name")).toHaveText("Kruk");
    await page.getByTestId("issuer-dialog").getByTestId("issuer-show-bonds").click();
    await expect(page).toHaveURL(/#\/catalyst\?co=0000533217/);
    await expect(page.getByTestId("catalyst-table").locator("tbody tr")).toHaveCount(1);
  });

  test("the yield headings explain themselves: an 'i' that opens on hover or a tap, without sorting", async ({
    page,
  }) => {
    await page.goto("/#/catalyst");
    // The view's own order, the best net yield first, is marked on its column.
    await expect(page.getByTestId("catalyst-table").getByRole("columnheader", { name: /Yield net/ })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
    await page.getByTestId("info-yield").hover();
    await expect(page.getByTestId("info-yield-text")).toContainText("after the 19% tax");
    await page.getByTestId("info-premium").click();
    await expect(page.getByTestId("info-premium-text")).toContainText("the State's floating bonds (WZ)");
    await expect(page).not.toHaveURL(/sort=/);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("info-premium-text")).toHaveCount(0);
    await page.getByTestId("info-vsalt").click();
    await expect(page.getByTestId("info-vsalt-text")).toContainText("safe alternative");
    await page.keyboard.press("Escape");
    // "More →": the pointer crosses onto the explanation and follows its link to the Wiki, without sorting.
    await page.getByTestId("info-period").hover();
    await page.getByTestId("info-period-more").hover();
    await page.getByTestId("info-period-more").click();
    await expect(page).toHaveURL(/#\/wiki\?page=interest-period$/);
    await expect(page.getByTestId("wiki-title")).toHaveText("Interest period and record day");
  });

  test("the agent's tokens: a named one made beside the others, shown once, with the login command; one revoked after a confirmation", async ({
    page,
  }) => {
    await page.goto("/#/catalyst");
    await page.getByTestId("catalyst-settings-toggle").click();
    const panel = page.getByTestId("agent-token");
    const rows = panel.getByTestId("agent-token-row");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Laptop");
    await expect(panel.getByTestId("agent-token-create")).toBeDisabled();
    await panel.getByTestId("agent-token-name").fill("Desktop");
    await panel.getByTestId("agent-token-create").click();
    await expect(panel.getByTestId("agent-token-value")).toHaveValue("T".repeat(43));
    await expect(panel.getByTestId("agent-token-made")).toContainText('"Desktop"');
    await expect(panel).toContainText("npx catalyst login --stage");
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: "Desktop" })).toContainText("not used yet");
    await expect(panel.getByTestId("agent-token-name")).toHaveValue("");
    // Revoking the new one: only it goes, and its one-time display with it.
    await rows.filter({ hasText: "Desktop" }).getByTestId("agent-token-revoke").click();
    await panel.getByTestId("agent-token-confirm").click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Laptop");
    await expect(panel.getByTestId("agent-token-value")).toHaveCount(0);
    await rows.first().getByTestId("agent-token-revoke").click();
    await panel.getByTestId("agent-token-confirm").click();
    await expect(panel.getByTestId("agent-token-state")).toHaveText("No token.");
  });

  test("the issuers view: what needs doing per company, and the reports checklist", async ({ page }) => {
    await page.goto("/#/catalyst/issuers");
    const kruk = page.getByTestId("issuers-table").locator("tbody tr").filter({ hasText: "Kruk" });
    await expect(kruk.getByTestId("issuers-work-cell")).toContainText("2 · yours");
    await page.getByTestId("issuers-work").selectOption("you");
    await expect(page.getByTestId("issuers-table").locator("tbody tr")).toHaveCount(1);
    await page.getByTestId("issuers-tab-checklist").click();
    await expect(page).toHaveURL(/tab=checklist/);
    const row = page.getByTestId("checklist-row");
    await expect(row).toContainText("Abc");
    await expect(row).toContainText("2025");
    await row.getByTestId("checklist-status").selectOption("downloaded");
    await expect.poll(() => writes).toEqual(['/checklist/0000000001/2025/group {"status":"downloaded"}']);
  });

  test("on a phone: the issuer dialog takes the screen", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/catalyst?issuer=0000533217");
    const dialog = page.getByTestId("issuer-dialog");
    await expect(dialog.getByTestId("issuer-name")).toHaveText("Kruk");
    const box = await dialog.boundingBox();
    expect(box?.width).toBe(390);
  });
});
