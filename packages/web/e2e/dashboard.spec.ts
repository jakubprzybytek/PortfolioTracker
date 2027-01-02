import { expect, test } from "@playwright/test";

// Runs against the dev stage data: data/instruments.json + data/transactions.sample.json imported.

test.describe("dashboard", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("no view breaks the Content Security Policy (e.g. a library probing for eval)", async ({ page }) => {
    // The CSP comes from CloudFront: checked on a deployed stage (WEB_URL), vacuous on the local dev server.
    await page.addInitScript(() => {
      const w = window as unknown as { cspViolations: string[] };
      w.cspViolations = [];
      document.addEventListener("securitypolicyviolation", (e) =>
        w.cspViolations.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`),
      );
    });
    for (const view of [
      "/",
      "/#/performance",
      "/#/holdings",
      "/#/prices",
      "/#/hold-sell",
      "/#/sales",
      "/#/cash-flows",
      "/#/indicators",
      "/#/transactions",
      "/#/notes",
      "/#/status",
      "/#/catalyst",
    ]) {
      await page.goto(view);
      await page.waitForLoadState("networkidle");
      expect(await page.evaluate(() => (window as unknown as { cspViolations: string[] }).cspViolations), view).toEqual(
        [],
      );
    }
  });

  test("shows the valuation date and totals", async ({ page }) => {
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Portfolio Tracker");
    await expect(page.getByTestId("snapshot-date")).toHaveText(/Valuation as of \d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
    await expect(page.getByTestId("total-all")).toContainText("66 404 zł paid in");
    await expect(page.getByTestId("total-all").locator(".value")).toHaveText(/^\d{2}\s\d{3}\szł$/); // whole złoty
    // Two returns measured the same way, after inflation, and an explanation of return against XIRR
    await expect(page.getByTestId("total-return").locator(".label")).toContainText("Return a year, since 2025");
    await expect(page.getByTestId("total-return").locator(".note")).toHaveText(/^after inflation; -?\d+,\d% before$/);
    await page.getByTestId("info-return").click();
    await expect(page.getByTestId("info-return-text")).toContainText("time-weighted");
    await page.keyboard.press("Escape");
    // XIRR is with the profit, equal to the Accounts table's total
    const xirrCell = page.getByTestId("accounts-total").locator("td").nth(6);
    await expect(xirrCell).toHaveText(/%$/);
    await expect(page.getByTestId("total-xirr")).toHaveText((await xirrCell.textContent())!);
    // Where the profit comes from: the parts add up to it (each rounded to a złoty)
    await expect(page.getByTestId("profit-income")).toContainText("1 017 zł"); // coupons, the manual asset's income, the closed account's interest
    const num = (t: string) =>
      Number(
        t
          .replace(/[^\d,−-]/g, "")
          .replace("−", "-")
          .replace(",", "."),
      );
    const profit = num((await page.getByTestId("total-profit").locator(".value").textContent())!);
    const parts = await page.getByTestId("profit-breakdown").locator(".breakdown-part .value").allTextContents();
    expect(parts).toHaveLength(5);
    expect(Math.abs(parts.reduce((s, t) => s + num(t), 0) - profit)).toBeLessThanOrEqual(3);
    // The cards stay compact: their note line isn't styled as a note of the Notes view (padding, 200 px tall)
    const card = await page.getByTestId("total-all").boundingBox();
    expect(card!.height).toBeLessThan(140);
    const note = page.getByTestId("total-all").locator(".note");
    expect(await note.evaluate((el) => getComputedStyle(el).paddingLeft)).toBe("0px");
  });

  test("renders the portfolio chart and switches ranges", async ({ page }) => {
    const chart = page.getByTestId("portfolio-chart");
    await expect(chart.locator("svg.recharts-surface")).toBeVisible();
    await expect(chart.locator("path.recharts-area-area")).toHaveCount(2);
    await page.getByTestId("portfolio-range").getByRole("button", { name: "ALL" }).click();
    await expect(page.getByTestId("portfolio-range").getByRole("button", { name: "ALL" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(chart.locator("svg.recharts-surface")).toBeVisible();

    // The same numbers as a table, folded under the chart: a row per month's end, newest first, profit = value − deposits.
    const table = page.getByTestId("portfolio-table");
    await expect(table.locator("tbody tr").first()).toBeHidden();
    await table.getByText("As a table").click();
    const rows = table.locator("tbody tr");
    expect(await rows.count()).toBeGreaterThan(5);
    const num = (t: string) => Number(t.replace(/[^\d,-]/g, "").replace(",", "."));
    const [value, deposits, profit] = (await rows.first().locator("td").allTextContents()).slice(1).map(num);
    expect(Math.abs(value! - deposits! - profit!)).toBeLessThan(0.02);
    const dates = await rows.locator("td:first-child").allTextContents();
    expect(dates).toEqual([...dates].sort().reverse());
  });

  test("shows where things stand now: the history charts, returns by year and jobs have their own views", async ({
    page,
  }) => {
    await expect(page.getByTestId("total-all")).toBeVisible();
    await expect(page.getByTestId("portfolio-chart")).toBeVisible();
    for (const id of [
      "holdings-table",
      "price-chart",
      "drawdown-chart",
      "allocation-chart",
      "years-table",
      "growth-chart",
      "jobs-table",
    ])
      await expect(page.getByTestId(id)).toHaveCount(0);
  });

  test("the year's return card: time-weighted, after inflation; it opens Performance", async ({ page }) => {
    const card = page.getByTestId("year-return");
    await expect(card.locator(".label")).toHaveText(/^Return in \d{4}( so far)?$/);
    await expect(card.locator(".value")).toHaveText(/^[+-]?\d+,\d%$/);
    const year = (await card.locator(".label").textContent())!.match(/\d{4}/)![0];
    const before = (await card.locator(".note").textContent())!.match(/; (-?\d+,\d)% before/)![1]!;
    await card.click();
    await expect(page).toHaveURL(/#\/performance$/);
    await expect(page.getByTestId("nav-performance")).toHaveAttribute("aria-current", "page");
    // The same return as that year's row of the table, which has one more decimal
    const row = page.locator(`[data-testid="years-row"][data-year="${year}"]`).getByTestId("years-twr");
    await expect(row).toHaveText(/%/);
    const twr = Number((await row.textContent())!.match(/-?\d+,\d+/)![0].replace(",", "."));
    expect(Math.abs(twr - Number(before.replace(",", ".")))).toBeLessThan(0.06);
  });

  test("lists the accounts with net deposits, profit and XIRR, and their total", async ({ page }) => {
    const rows = page.getByTestId("account-row");
    await expect(rows).toHaveCount(6);
    expect(await rows.evaluateAll((rs) => rs.map((r) => r.getAttribute("data-account")))).toEqual([
      "bonds",
      "broker",
      "eur",
      "foreign",
      "ibkr",
      "ike",
    ]);
    // An account kept in EUR: a second line in EUR (deposits as made, 5 000 PLN at 4.2543 + 100 EUR)
    const base = page.locator('tr[data-testid="account-base-row"][data-account="eur"]');
    await expect(base.locator("td").nth(0)).toHaveText("└ in EUR");
    await expect(base.locator("td").nth(2)).toHaveText("1 275,28 EUR");
    const broker = page.locator('tr[data-testid="account-row"][data-account="broker"]');
    await expect(broker.locator("td").nth(2)).toHaveText("30 000,00 zł"); // net deposits (after cash)
    await expect(broker.getByTestId("class-mix")).toHaveAttribute("title", /(Shares|Bonds|Cash) (\d+|<1)%/); // what it's made of
    await expect(page.getByTestId("accounts-total").getByTestId("class-mix")).toHaveCount(0);
    // As long as the account's value: the largest account's is the full length
    const lengths = await page
      .getByTestId("accounts-table")
      .getByTestId("class-mix")
      .evaluateAll((bars) =>
        bars.map((b) => b.firstElementChild!.getBoundingClientRect().width / b.getBoundingClientRect().width),
      );
    expect(Math.max(...lengths)).toBeCloseTo(1, 2);
    expect(Math.min(...lengths)).toBeGreaterThan(0);
    await expect(broker.locator("td").nth(4)).toHaveText(/zł$/); // unrealised
    await expect(broker.locator("td").nth(5)).toHaveText(/^0,00\s*zł$/); // realised: nothing sold
    await expect(broker.locator("td").nth(6)).toHaveText(/%$/); // XIRR
    await expect(page.getByTestId("accounts-total").locator("td").nth(2)).toHaveText("66 403,69 zł");
    await expect(page.getByTestId("accounts-total").locator("td").first()).toHaveText("Total"); // incl. the closed account's −20, and eur: 5 000 + 100 EUR at 4.2369
  });

  test("folds closed accounts into one greyed row; they stay in the total", async ({ page }) => {
    const toggle = page.getByTestId("toggle-closed");
    await expect(toggle).toHaveText("▸ 1 closed account");
    const closed = page.locator('tr[data-testid="account-row"][data-account="closed"]');
    await expect(closed).toHaveCount(0);
    await toggle.click();
    await expect(closed).toHaveClass(/closed/);
    await expect(closed).toContainText("closed 2025-07-01");
    await expect(closed.locator("td").nth(2)).toHaveText(/^[-−]20,00\s*zł$/); // 1000 in, 1020 out
    await expect(closed.locator("td").nth(3)).toHaveText("0,00 zł"); // total
    await expect(closed.locator("td").nth(7)).toHaveText("20,00 zł"); // income: the interest (its whole profit)
    await toggle.click();
    await expect(closed).toHaveCount(0);
  });

  test("holds the space of loading parts with placeholders", async ({ page }) => {
    // Hold the API back: the placeholders show, then the real content replaces them.
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route(/\/portfolio\/(history|years)/, async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto("/");
    await expect(page.getByTestId("chart-skeleton")).toHaveCount(1); // the value (the rest is in Performance)
    const box = await page.getByTestId("chart-skeleton").first().boundingBox();
    expect(box!.height).toBe(260);
    release();
    await expect(page.getByTestId("portfolio-chart")).toBeVisible();
    await expect(page.getByTestId("chart-skeleton")).toHaveCount(0);
    expect((await page.getByTestId("portfolio-chart").boundingBox())!.height).toBe(260);
  });

  test("regions: set a fund's regions under Funds, the bar and legend follow; targets per region and the calculator; then remove them", async ({
    page,
  }) => {
    const panel = page.getByTestId("region-mix");
    await expect(panel).toBeVisible();
    const fundsToggle = page.getByTestId("region-funds-toggle");
    if ((await fundsToggle.getAttribute("aria-expanded")) !== "true") await fundsToggle.click();
    const spxs = page.getByTestId("region-fund-SPXS");
    await expect(spxs).toBeVisible();
    // Start without regions or targets (a run before may have left them)
    if ((await page.getByTestId("region-fund-SPXS-edit").textContent()) === "Edit") {
      await page.getByTestId("region-fund-SPXS-edit").click();
      await page.getByTestId("region-remove").click();
    }
    await expect(page.getByTestId("region-fund-SPXS-edit")).toHaveText("Set");
    await expect(spxs).toContainText("not set");
    await expect(page.getByTestId("region-missing")).toContainText("SPXS");
    const edit = page.getByTestId("region-targets-edit");
    if ((await edit.textContent()) === "Edit targets") {
      await edit.click();
      await page.getByTestId("region-targets-remove").click();
    }
    await expect(edit).toHaveText("Set targets");

    // A fund's regions must add up to 100%
    await page.getByTestId("region-fund-SPXS-edit").click();
    await page.getByTestId("region-input-US").fill("90");
    await expect(page.getByTestId("region-save")).toBeDisabled();
    await expect(page.getByTestId("region-sum")).toContainText("must be 100%");
    await page.getByTestId("region-input-US").fill("100");
    await expect(page.getByTestId("region-sum")).toContainText("100% ✓");
    await page.getByTestId("region-save").click();
    await expect(page.getByTestId("region-fund-SPXS-regions")).toHaveText("US 100%");
    await expect(page.getByTestId("region-missing")).toHaveCount(0);
    await expect(page.getByTestId("region-mix-US")).toContainText("100,0%");

    // Targets per region: the legend compares, the calculator sends new money to the regions below target
    await edit.click();
    for (const [k, v] of [
      ["US", "60"],
      ["EUROPE", "20"],
      ["JAPAN", "5"],
      ["EM", "10"],
      ["OTHER", "5"],
    ] as const)
      await page.getByTestId(`region-targets-${k}-target`).fill(v);
    await expect(page.getByTestId("region-targets-sum")).toHaveText("100% ✓");
    await page.getByTestId("region-targets-save").click();
    await expect(page.getByTestId("region-mix-US-target")).toHaveText("of 60%");
    await expect(page.getByTestId("region-mix-US-diff")).toHaveText("+40,0 pp");
    await expect(page.getByTestId("region-mix-US-diff")).toHaveClass(/neg/);
    await expect(panel.locator(".mix-target")).toHaveCount(4);
    const toggle = page.getByTestId("region-targets-rebalance");
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    await page.getByTestId("region-targets-amount").fill("1000");
    await expect(page.getByTestId("region-targets-US-trade")).toHaveText("–");
    await expect(page.getByTestId("region-targets-EUROPE-trade")).toHaveText(/^buy/);

    // On a phone the panel and the funds fit the screen
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await panel.evaluate((p) => p.scrollWidth <= p.clientWidth + 1)).toBe(true);
    const box = (await panel.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(390);

    // Clean up: no targets, no regions
    await edit.click();
    await page.getByTestId("region-targets-remove").click();
    await expect(edit).toHaveText("Set targets");
    await page.getByTestId("region-fund-SPXS-edit").click();
    await page.getByTestId("region-remove").click();
    await expect(page.getByTestId("region-fund-SPXS-edit")).toHaveText("Set");
  });

  test("shows the allocation as a treemap down to every asset: zoom, colours, details, figures; and by currency", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await expect(page.getByTestId("alloc-map")).toBeVisible();
    // Bonds: a corporate one and a retail one, each under its issuer; the asset itself is a tile
    await expect(page.getByTestId("alloc-BONDS")).toContainText(/Bonds.*\d+,\d%/);
    await expect(
      page
        .locator('[data-testid^="alloc-BONDS/Poland/Corporate/"], [data-testid^="alloc-BONDS/Poland/Government/"]')
        .first(),
    ).toBeVisible();
    await expect(page.locator('[data-testid^="alloc-"][data-testid$="IE00B3YCGJ38"]')).toBeVisible(); // SPXS, the ETF
    // The classes add up to everything (in the table)
    await page.getByTestId("alloc-figures-toggle").click();
    const classes = await page
      .getByTestId("alloc-figures")
      .locator("tbody tr")
      .filter({ has: page.locator('td.left[style*="padding-left: 8px"]') })
      .locator("td:nth-child(2)")
      .allTextContents();
    expect(
      Math.abs(classes.reduce((s, t) => s + Number(t.replace(/[^\d,]/g, "").replace(",", ".")), 0) - 100),
    ).toBeLessThan(0.5);
    await page.getByTestId("alloc-figures-toggle").click();
    // Zoom into the bonds and back
    await page.getByTestId("alloc-BONDS").locator("> span").click();
    await expect(page.getByTestId("alloc-path")).toContainText("All ›");
    await expect(page.getByTestId("alloc-path")).toContainText("Bonds");
    await expect(page.locator('[data-testid^="alloc-SHARES"]')).toHaveCount(0);
    await page.getByTestId("alloc-path").getByRole("button", { name: "All" }).click();
    await expect(page.locator('[data-testid^="alloc-SHARES"]').first()).toBeVisible();
    // Coloured by return: a tile gives a signed figure or none; its details name the asset
    await page.getByTestId("alloc-colour-xirr").click();
    await expect(page.getByTestId("alloc-BONDS")).toContainText(/Bonds.*([+−]\d+,\d%|–)/);
    await page.locator('[data-testid^="alloc-"][data-testid$="IE00B3YCGJ38"]').hover();
    await expect(page.getByTestId("alloc-tip")).toContainText("Invesco S&P 500");
    await expect(page.getByTestId("alloc-tip")).toContainText("Gain with income");
    // On a phone nothing gets wider than the screen
    await page.setViewportSize({ width: 390, height: 800 });
    const box = (await page.getByTestId("alloc-map").boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await expect(page.getByTestId("alloc-currency-PLN")).toBeVisible();
    await expect(page.getByTestId("alloc-currency-EUR")).toContainText(/\d+,\d+%/);
    expect(errors).toEqual([]);
  });

  test("sums up the asset mix: shares, bonds, cash and other", async ({ page }) => {
    const mix = page.getByTestId("asset-mix");
    await expect(mix).toBeVisible();
    for (const k of ["SHARES", "BONDS", "CASH", "OTHER"])
      await expect(page.getByTestId(`asset-mix-${k}`)).toBeVisible();
    await expect(page.getByTestId("asset-mix-SHARES")).toContainText("Shares"); // the ETF
    const shares = await mix.locator("li strong").allTextContents();
    const sum = shares.reduce((s, t) => s + Number(t.replace(/[^\d,]/g, "").replace(",", ".")), 0);
    expect(Math.abs(sum - 100)).toBeLessThan(0.5);
  });

  test("targets in the asset mix: set them, the legend compares, Rebalance folds out new money and sell and buy; then remove them", async ({
    page,
  }) => {
    const num = (t: string) =>
      Number(
        t
          .replace(/[^\d,−-]/g, "")
          .replace("−", "-")
          .replace(",", ".") || 0,
      );
    const signed = (t: string) => (t.startsWith("sell") ? -num(t) : num(t));
    const classes = ["SHARES", "BONDS", "CASH", "OTHER"];
    const edit = page.getByTestId("targets-edit");
    // Start without targets (a run before may have left them)
    await expect(edit).toBeVisible();
    if ((await edit.textContent()) === "Edit targets") {
      await edit.click();
      await page.getByTestId("targets-remove").click();
    }
    await expect(edit).toHaveText("Set targets");
    await expect(page.getByTestId("asset-mix").locator(".mix-target")).toHaveCount(0);
    await expect(page.getByTestId("targets-rebalance")).toHaveCount(0);

    // The form, in the panel: the targets must add up to 100%
    await edit.click();
    await page.getByTestId("targets-SHARES-target").fill("60");
    await page.getByTestId("targets-BONDS-target").fill("35");
    await page.getByTestId("targets-CASH-target").fill("4");
    await expect(page.getByTestId("targets-sum")).toHaveText("99%");
    await expect(page.getByTestId("targets-save")).toBeDisabled();
    await page.getByTestId("targets-CASH-target").fill("5");
    await expect(page.getByTestId("targets-sum")).toHaveText("100% ✓");
    await page.getByTestId("targets-save").click();

    // The legend: each class's share, its target and the difference; ticks on the bar where shares' and bonds' targets end
    await expect(page.getByTestId("asset-mix-SHARES-target")).toHaveText("of 60%");
    await expect(page.getByTestId("asset-mix-SHARES-diff")).toHaveText(/^[+−]\d+,\d\spp$/);
    await expect(page.getByTestId("asset-mix").locator(".mix-target")).toHaveCount(2);
    const shares = await page.getByTestId("asset-mix").locator("li strong").allTextContents();
    expect(Math.abs(shares.reduce((s, t) => s + num(t), 0) - 100)).toBeLessThan(0.5);

    // Rebalance folds out (closed until opened, then remembered)
    const toggle = page.getByTestId("targets-rebalance");
    if ((await toggle.getAttribute("aria-expanded")) === "true") await toggle.click();
    await expect(page.getByTestId("targets")).toHaveCount(0);
    await toggle.click();
    await expect(page.getByTestId("targets-table")).toBeVisible();
    await expect(page.getByTestId("targets-mode").getByRole("button", { name: "New money" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    for (const k of classes) await expect(page.getByTestId(`targets-${k}-trade`)).toHaveText("–");
    await page.reload();
    await expect(page.getByTestId("targets-table")).toBeVisible();

    // New money: only buys, adding up to the amount
    await page.getByTestId("targets-amount").fill("10 000");
    await expect
      .poll(async () =>
        (await Promise.all(classes.map((k) => page.getByTestId(`targets-${k}-trade`).textContent()))).reduce(
          (s, t) => s + signed(t!),
          0,
        ),
      )
      .toBeCloseTo(10_000, 1);
    for (const k of classes) expect(await page.getByTestId(`targets-${k}-trade`).textContent()).not.toMatch(/^sell/);

    // Sell and buy: the sales pay for the buys, every class ends on target
    await page.getByTestId("targets-mode").getByRole("button", { name: "Sell and buy" }).click();
    await expect(page.getByTestId("targets-amount")).toHaveCount(0);
    const trades = await Promise.all(classes.map((k) => page.getByTestId(`targets-${k}-trade`).textContent()));
    expect(Math.abs(trades.reduce((s, t) => s + signed(t!), 0))).toBeLessThan(0.05);
    await expect(page.getByTestId("targets-SHARES-after")).toHaveText("60,0%of 60%");

    // Wide: bonds and shares in the left column, cash and other in the right one
    const boxOf = async (k: string) => (await page.getByTestId(`asset-mix-${k}`).boundingBox())!;
    await page.setViewportSize({ width: 1600, height: 900 });
    let [bondsRow, sharesRow, cashRow] = [await boxOf("BONDS"), await boxOf("SHARES"), await boxOf("CASH")];
    expect(Math.abs(bondsRow.x - sharesRow.x)).toBeLessThan(2);
    expect(sharesRow.y).toBeGreaterThan(bondsRow.y);
    expect(cashRow.x).toBeGreaterThan(bondsRow.x + bondsRow.width - 1);
    expect(Math.abs(cashRow.y - bondsRow.y)).toBeLessThan(2);
    // 800 px: next to the sidebar the panel is too narrow for two columns, one class per line and nothing spills over
    await page.setViewportSize({ width: 800, height: 900 });
    [bondsRow, sharesRow, cashRow] = [await boxOf("BONDS"), await boxOf("SHARES"), await boxOf("CASH")];
    expect(sharesRow.y).toBeGreaterThan(bondsRow.y + bondsRow.height - 1);
    expect(cashRow.y).toBeGreaterThan(sharesRow.y + sharesRow.height - 1);
    for (const li of await page.getByTestId("asset-mix").locator("li").all())
      expect(await li.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);

    // On a phone the panel fits the screen, also in a wide font (Linux's DejaVu Sans is much wider than Segoe UI); one
    // class per legend line; the switch and the amount share one row
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addStyleTag({ content: "* { font-family: Verdana, 'DejaVu Sans', sans-serif !important; }" });
    const box = (await page.getByTestId("asset-mix").boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(await page.getByTestId("asset-mix").evaluate((p) => p.scrollWidth <= p.clientWidth + 1)).toBe(true);
    expect(
      await page.getByTestId("targets-table").evaluate((t) => t.scrollWidth <= t.parentElement!.clientWidth + 1),
    ).toBe(true);
    const [a, b] = [await boxOf("BONDS"), await boxOf("SHARES")];
    expect(b.y).toBeGreaterThan(a.y + a.height - 1);
    await page.getByTestId("targets-mode").getByRole("button", { name: "New money" }).click();
    const [mode, amount] = [
      (await page.getByTestId("targets-mode").boundingBox())!,
      (await page.getByTestId("targets-amount").boundingBox())!,
    ];
    expect(Math.abs(mode.y + mode.height / 2 - (amount.y + amount.height / 2))).toBeLessThan(4);

    // Remove them again
    await page.getByTestId("targets-edit").click();
    await page.getByTestId("targets-remove").click();
    await expect(page.getByTestId("targets-edit")).toHaveText("Set targets");
    await expect(page.getByTestId("asset-mix-SHARES-target")).toHaveCount(0);
  });

  test("while a new range loads: buttons disabled, the chart dimmed with a spinner", async ({ page }) => {
    await expect(page.getByTestId("portfolio-chart").locator("svg.recharts-surface")).toBeVisible();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/portfolio/history**", async (route) => {
      await gate;
      await route.continue();
    });
    const range = page.getByTestId("portfolio-range");
    await range.getByRole("button", { name: "ALL" }).click();
    await expect(page.getByTestId("chart-busy")).toHaveCount(1);
    await expect(range.getByRole("button", { name: "1M" })).toBeDisabled();
    await expect(range).toHaveAttribute("aria-busy", "true");
    release();
    await expect(page.getByTestId("chart-busy")).toHaveCount(0);
    await expect(range.getByRole("button", { name: "1M" })).toBeEnabled();
  });

  test("'Add transaction' is in the menu frame: it opens the form on any view", async ({ page }) => {
    for (const view of ["/", "/#/holdings", "/#/prices", "/#/indicators"]) {
      await page.goto(view);
      await page.getByTestId("tx-add").click();
      await expect(page.getByTestId("tx-form")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("tx-form")).toBeHidden();
    }
  });

  test("'Update prices' starts the live prices and shows the progress, or why not now", async ({ page }) => {
    // Mocked: a real refresh revalues today, and the API allows one every 5 minutes.
    let answer = { status: 202, body: { now: new Date().toISOString() } as object };
    await page.route("**/prices/refresh", (route) =>
      route.fulfill({ status: answer.status, contentType: "application/json", body: JSON.stringify(answer.body) }),
    );
    await page.goto("/");
    const button = page.getByTestId("refresh-prices");
    await button.click();
    await expect(page.getByTestId("recalc")).toHaveText("Fetching today's prices…");
    await expect(button).toBeDisabled();
    await page.reload();
    answer = { status: 429, body: { error: "Prices were refreshed less than 5 minutes ago." } };
    await page.getByTestId("refresh-prices").click();
    await expect(page.getByTestId("tx-toast")).toHaveText("Prices were refreshed less than 5 minutes ago.");
  });

  test("'Update prices' is disabled from the click, before the API answers; enabled again when it says no", async ({
    page,
  }) => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/prices/refresh", async (route) => {
      await gate; // a slow answer (a cold Lambda)
      await route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({ error: "Prices were refreshed less than 5 minutes ago." }),
      });
    });
    await page.goto("/");
    const button = page.getByTestId("refresh-prices");
    await button.click();
    await expect(button).toBeDisabled();
    await expect(button.locator("svg")).toHaveClass(/pulse/);
    release();
    await expect(page.getByTestId("tx-toast")).toHaveText("Prices were refreshed less than 5 minutes ago.");
    await expect(button).toBeEnabled();
  });

  test("the Status page lists the data-quality issues, the urgent kinds first; none, or not checked yet", async ({
    page,
  }) => {
    const report = {
      checkedAt: "2026-10-23T06:30:12Z",
      instruments: 19,
      from: "2025-10-23",
      lastDay: "2026-10-22",
      issues: [
        { kind: "gap", isin: "IE00B4L5Y983", code: "EUNK", date: "2026-03-06", detail: "no price on 2026-03-06" },
        {
          kind: "stale",
          isin: "PLKRUK000057",
          code: "KRU0827",
          date: "2026-10-01",
          detail: "no price since 2026-10-01 (16 trading days)",
        },
        {
          kind: "suspended",
          isin: "PLO266100034",
          code: "PLY1227",
          date: "2026-10-05",
          detail: "trading suspended by GPW since 2026-10-05 (na wniosek emitenta)",
        },
      ],
    };
    let body: unknown = report;
    await page.route("**/quality", (route) =>
      route.fulfill({ contentType: "application/json", body: JSON.stringify(body) }),
    );
    await page.goto("/#/status");
    const rows = page.getByTestId("quality-row");
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toHaveAttribute("data-kind", "suspended");
    await expect(rows.first()).toContainText("Suspended");
    await expect(rows.nth(1)).toHaveAttribute("data-kind", "stale");
    await expect(rows.nth(1)).toContainText("Price stopped");
    await expect(page.getByTestId("quality-summary")).toContainText("19 held instruments");
    body = { ...report, issues: [] };
    await page.reload();
    await expect(page.getByTestId("quality-table")).toContainText("No problems found.");
    body = null;
    await page.reload();
    await expect(page.getByTestId("quality-summary")).toContainText("not checked yet");
  });

  test("job runs are on the Status page, linked from the menu", async ({ page }) => {
    await page.getByTestId("nav-status").click();
    await expect(page).toHaveURL(/#\/status$/);
    const rows = page.getByTestId("jobs-table").locator("tbody tr");
    // Every job, once loaded (the 9 placeholder rows before that aren't job rows)
    await expect(page.getByTestId("job-valuation")).toBeVisible();
    await expect(rows).toHaveCount(26); // lib/jobs.ts (17 of PT, 9 of the Catalyst module)
    await expect(page.getByTestId("job-benchmarks")).toBeVisible();
    await expect(page.getByTestId("jobs-table")).toContainText("ok");
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the menu opens from the ☰ button, navigates and closes", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Portfolio Tracker");
    await expect(page.getByTestId("nav-holdings")).toBeHidden();
    await page.getByTestId("menu-toggle").click();
    await expect(page.getByTestId("menu-toggle")).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("user-email")).toBeVisible();
    await page.getByTestId("nav-holdings").click();
    await expect(page).toHaveURL(/#\/holdings$/);
    await expect(page.getByTestId("nav-holdings")).toBeHidden();
    await page.getByTestId("menu-toggle").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("nav-menu")).toBeHidden();
    await page.getByTestId("menu-toggle").click();
    await page.getByTestId("nav-backdrop").click({ position: { x: 200, y: 800 } });
    await expect(page.getByTestId("nav-menu")).toBeHidden();
  });

  test("the open menu fits the screen and scrolls: its footer (Log out, Status) stays reachable on a short phone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 600 });
    await page.goto("/");
    await page.getByTestId("menu-toggle").click();
    const menu = page.getByTestId("nav-menu");
    await expect(menu).toBeVisible();
    const fits = await menu.evaluate((m) => ({
      bottom: m.getBoundingClientRect().bottom,
      scrolls: m.scrollHeight > m.clientHeight,
    }));
    expect(fits.bottom).toBeLessThanOrEqual(600);
    expect(fits.scrolls).toBe(true);
    await page.getByTestId("nav-status").scrollIntoViewIfNeeded();
    await expect(page.getByTestId("nav-status")).toBeInViewport();
    await page.getByTestId("nav-status").click();
    await expect(page).toHaveURL(/#\/status$/);
    await expect(menu).toBeHidden();
  });

  test("'Add transaction' is a + next to the menu button; it opens the sheet of types", async ({ page }) => {
    await page.goto("/");
    const add = page.getByTestId("tx-add");
    await expect(add).toBeVisible();
    await expect(add).toHaveText("+", { useInnerText: true }); // the label is hidden on a phone
    // One row: logo, + and ☰ (nothing else in the bar pushes ☰ onto a second row).
    const [brand, plus, menu] = await Promise.all([
      page.locator("h1.brand").boundingBox(),
      add.boundingBox(),
      page.getByTestId("menu-toggle").boundingBox(),
    ]);
    expect(Math.abs(plus!.y - menu!.y)).toBeLessThan(2);
    expect(menu!.y).toBeLessThan(brand!.y + brand!.height);
    await add.click();
    await page.getByTestId("tx-add-type-BUY").click(); // "+" opens the sheet of types
    await expect(page.getByTestId("tx-form")).toBeVisible();
  });

  test("the top bar stays one row on a narrow phone with a larger font (Galaxy: 360 px)", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("/");
    await expect(page.getByTestId("tx-add")).toBeVisible();
    for (const size of ["15px", "18px"]) {
      // 18 px: the system font set 20% larger.
      await page.evaluate((s) => {
        document.documentElement.style.fontSize = s;
      }, size);
      const [brand, plus, menu] = await Promise.all(
        [page.locator("h1.brand"), page.getByTestId("tx-add"), page.getByTestId("menu-toggle")].map((l) =>
          l.boundingBox(),
        ),
      );
      expect(Math.abs(plus!.y - menu!.y)).toBeLessThan(2);
      expect(menu!.y).toBeLessThan(brand!.y + brand!.height);
      expect(menu!.x + menu!.width).toBeLessThanOrEqual(360);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });

  test("no view scrolls sideways on a narrow phone with a larger font (360 px, font 20% larger)", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    for (const view of [
      "/",
      "/#/performance",
      "/#/holdings",
      "/#/prices",
      "/#/hold-sell",
      "/#/sales",
      "/#/cash-flows",
      "/#/indicators",
      "/#/transactions",
      "/#/notes",
      "/#/status",
    ]) {
      await page.goto(view);
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "18px";
      });
      // A wide font too (Linux's DejaVu Sans in CI is much wider than Segoe UI; spaced letters where it's missing).
      await page.addStyleTag({
        content: "* { font-family: Verdana, 'DejaVu Sans', sans-serif !important; letter-spacing: 0.05em !important; }",
      });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), view).toBeLessThanOrEqual(360);
    }
  });

  test("a row chart's ✕ stays on the title's row on a narrow phone", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("/#/holdings");
    await page.getByTestId("holding-row").first().click();
    const [title, close] = await Promise.all([
      page.getByTestId("chart-panel-title").boundingBox(),
      page.locator(".chart-panel-close").boundingBox(),
    ]);
    expect(close!.y).toBeLessThan(title!.y + title!.height);
    expect(close!.x + close!.width).toBeLessThanOrEqual(360);
  });

  test("a row chart opens at half the screen height", async ({ page }) => {
    await page.goto("/#/holdings");
    await page.evaluate(() => window.localStorage.removeItem("portfolio-tracker.chartPanel.height.phone"));
    await page.getByTestId("holding-row").first().click();
    const box = await page.getByTestId("chart-panel").boundingBox();
    expect(Math.abs(box!.height - 844 / 2)).toBeLessThan(2);
  });

  test("summary figures fit their cards; the chart spans the width", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("total-all")).not.toContainText("–");
    const overflowing = await page
      .locator(".card .value")
      .evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length);
    expect(overflowing).toBe(0);
    const chart = page.getByTestId("portfolio-chart");
    await expect(chart.locator("svg.recharts-surface")).toBeVisible();
    const plot = await chart.locator(".recharts-cartesian-grid").boundingBox();
    const frame = await chart.boundingBox();
    expect(plot!.x - frame!.x).toBeLessThan(4); // no column for the axis labels: they sit inside the plot
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
