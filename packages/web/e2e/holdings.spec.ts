// Holdings: the groupings, XIRR and a position's chart.

import { expect, test } from "@playwright/test";

test.describe("holdings view", () => {
  test("groups holdings by account, sorted alphabetically", async ({ page }) => {
    await page.goto("/#/holdings");
    const table = page.getByTestId("holdings-by-account");
    await expect(page.getByTestId("account-broker")).toBeVisible();
    await expect(page.getByTestId("account-ike")).toBeVisible();
    await expect(page.getByTestId("holdings-total")).toBeVisible();

    const groupOrder = await table
      .locator("tr.group")
      .evaluateAll((rows) => rows.map((r) => r.getAttribute("data-testid")));
    expect(groupOrder).toEqual([
      "account-bonds",
      "account-broker",
      "account-eur",
      "account-foreign",
      "account-ibkr",
      "account-ike",
    ]);
    // each account ends with its cash
    await expect(table.locator('tr[data-testid="cash-row"][data-account="broker"]')).toContainText("5 420,86");
    const broker = table.locator('tr[data-testid="holding-row"][data-account="broker"]');
    await expect(broker).toHaveCount(2);
    expect(await broker.locator("td:first-child strong").allTextContents()).toEqual(["DS0432", "IZ0836"]);
    await expect(broker.nth(0).locator("td").nth(4)).toHaveText(/^\d+,\d{2}$/); // accrued interest per bond
    await expect(broker.nth(1).locator("td").nth(4)).toHaveText(/^\d+,\d{2}$/);
    const ike = table.locator('tr[data-testid="holding-row"][data-account="ike"]');
    await expect(ike).toHaveCount(3);
    expect(await ike.locator("td:first-child strong").allTextContents()).toEqual([
      "DS0432",
      "EDO0935",
      "SAMPLE-APARTMENT",
    ]);
    await expect(ike.first().locator("td").nth(2)).toHaveText("5");
    await expect(ike.nth(1).locator("td").nth(1)).toHaveText(/^Retail bond/); // and its hold-or-sell badge
    // ibkr: the bond, then the PLN cash, then the foreign cash as cash (amount in EUR, the NBP rate as its price)
    const ibkr = await table
      .locator('tr[data-account="ibkr"]')
      .evaluateAll((rows) => rows.map((r) => r.querySelector("td")!.textContent!.trim()));
    expect(ibkr).toEqual(["DE0001102523 DE Govt 0.0 Nov15'27 (sample holding)", "Cash", "Cash EUR"]);
    const eur = table.locator('tr[data-testid="holding-row"][data-isin="ZZWALUTYEUR0"]');
    await expect(eur.locator("td").nth(1)).toHaveText("Cash");
    await expect(eur.locator("td").nth(2)).toHaveText("80,96 EUR");
    await expect(eur.locator("td").nth(3)).toHaveText(/^\d,\d{4} PLN$/);
    // eur, an account in several currencies: a cash row per currency, each amount in it and its PLN value
    const eurCash = table.locator('tr[data-testid="cash-row"][data-account="eur"]');
    expect(await eurCash.evaluateAll((rows) => rows.map((r) => r.getAttribute("data-currency")))).toEqual([
      "EUR",
      "PLN",
      "USD",
    ]); // its own currency first
    await expect(eurCash.nth(0).locator("td").nth(0)).toHaveText("Cash EUR");
    await expect(eurCash.nth(0).locator("td").nth(2)).toHaveText("116,75 EUR");
    await expect(eurCash.nth(2).locator("td").nth(2)).toHaveText("23,20 USD");
    await expect(eurCash.nth(1).locator("td").nth(5)).toHaveText("700,00 zł");
    // the bond bought in EUR: cost in PLN, as paid in EUR in its tooltip
    const bund = table.locator('tr[data-testid="holding-row"][data-account="eur"]');
    await expect(bund.locator("td").nth(6)).toHaveText("4 096,41 zł");
    await expect(bund.locator("td").nth(6)).toHaveAttribute("title", /963,25 EUR/);
  });

  test("keeps every row on one line: long names are cut, the full name in the tooltip", async ({ page }) => {
    await page.goto("/#/holdings");
    const row = page.locator('tr[data-testid="holding-row"][data-account="broker"]').nth(1); // IZ0836, a long name
    await expect(row.locator(".name")).toHaveAttribute("title", /indeksowane inflacją/);
    const heights = await page
      .getByTestId("holding-row")
      .evaluateAll((rows) => rows.map((r) => r.getBoundingClientRect().height));
    expect(Math.max(...heights)).toBeLessThan(Math.min(...heights) + 2);
  });

  test("filters by account and asset type", async ({ page }) => {
    await page.goto("/#/holdings");
    const rows = page.getByTestId("holding-row");
    await expect(rows).toHaveCount(10);
    await page.getByTestId("filter-account").selectOption("ike");
    await expect(rows).toHaveCount(3);
    await expect(page.getByTestId("account-broker")).toHaveCount(0);
    await expect(page.getByTestId("filters-summary")).toHaveText("3 of 10 holdings");
    await page.getByTestId("filters-reset").click();
    await page.getByTestId("filter-type").selectOption({ label: "Listed bond" });
    await expect(rows).toHaveCount(3);
    await page.getByTestId("filter-type").selectOption({ label: "Retail bond" });
    await expect(rows).toHaveCount(1);
    await page.getByTestId("filter-type").selectOption({ label: "ETF" });
    await expect(rows).toHaveCount(1);
    await page.getByTestId("filter-type").selectOption({ label: "Corporate bond" });
    await expect(rows).toHaveCount(1);
    // Cash: the PLN cash rows and the foreign cash (EUR at ibkr); no separate "Currency" type
    expect(await page.getByTestId("filter-type").locator("option").allTextContents()).not.toContain("Currency");
    await page.getByTestId("filter-type").selectOption({ label: "Cash" });
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toHaveAttribute("data-isin", "ZZWALUTYEUR0");
    await expect(page.getByTestId("cash-row")).toHaveCount(8); // 5 accounts in PLN, eur in PLN, EUR and USD
  });

  test("filters by asset class; the asset types follow the class", async ({ page }) => {
    await page.goto("/#/holdings");
    const rows = page.getByTestId("holding-row");
    await expect(rows).toHaveCount(10);
    // in the order of the bar: account, class, type, instrument
    expect(
      await page
        .locator(".filters select, .filters input")
        .evaluateAll((ss) => ss.map((s) => s.getAttribute("data-testid"))),
    ).toEqual(["filter-account", "filter-class", "filter-type", "filter-text"]);
    await page.getByTestId("filter-type").selectOption({ label: "ETF" });
    await expect(rows).toHaveCount(1);
    // bonds: no cash, only bond types; the ETF type is dropped
    await page.getByTestId("filter-class").selectOption({ label: "Bonds" });
    await expect(page).toHaveURL(/class=BONDS/);
    await expect(page).not.toHaveURL(/type=/);
    await expect(rows).toHaveCount(7);
    await expect(page.getByTestId("cash-row")).toHaveCount(0);
    await expect(page.getByTestId("filters-summary")).toHaveText("7 of 10 holdings");
    expect(await page.getByTestId("filter-type").locator("option").allTextContents()).toEqual([
      "All",
      "Corporate bond",
      "Foreign bond",
      "Listed bond",
      "Retail bond",
    ]);
    await page.getByTestId("filter-class").selectOption({ label: "Shares" });
    await expect(rows).toHaveCount(1);
    // cash: the cash rows and the foreign cash
    await page.getByTestId("filter-class").selectOption({ label: "Cash" });
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toHaveAttribute("data-isin", "ZZWALUTYEUR0");
    await expect(page.getByTestId("cash-row")).toHaveCount(8);
    await page.getByTestId("filters-reset").click();
    await expect(page.getByTestId("filter-class")).toHaveValue("");
    await expect(rows).toHaveCount(10);
  });

  test("on a phone: the search and Filters on one line; account and class, then type and Show closed", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/holdings");
    await expect(page.getByTestId("holding-row")).toHaveCount(10);
    const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
    const [search, toggle] = [await box("filter-text"), await box("filters-toggle")];
    expect(Math.abs(search.y + search.height / 2 - (toggle.y + toggle.height / 2))).toBeLessThan(3);
    await page.getByTestId("filters-toggle").click();
    const [acc, cls, type, closed] = [
      await box("filter-account"),
      await box("filter-class"),
      await box("filter-type"),
      await box("show-closed"),
    ];
    expect(Math.abs(acc.y - cls.y)).toBeLessThan(2);
    expect(type.y).toBeGreaterThan(acc.y + acc.height);
    expect(Math.abs(type.y + type.height / 2 - (closed.y + closed.height / 2))).toBeLessThan(3);
    expect(closed.x + closed.width).toBeLessThanOrEqual(390);
    await page.getByTestId("filter-class").selectOption({ label: "Bonds" });
    await page.getByTestId("show-closed").click();
    await page.getByTestId("filters-toggle").click();
    await expect(page.getByTestId("filters-toggle")).toHaveText("Filters · 2");
    await expect(page.getByTestId("filters-reset")).toHaveText("Clear");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});

test.describe("holdings grouped by instrument", () => {
  test("one row per instrument with its account; several accounts expand on demand; cash last; in the URL, works with filters", async ({
    page,
  }) => {
    await page.goto("/#/holdings");
    await page.getByTestId("group-by").getByRole("button", { name: "Instrument" }).click();
    await expect(page).toHaveURL(/group=instrument/);
    const table = page.getByTestId("holdings-by-account");
    await expect(page.getByTestId("instrument-cash")).toBeVisible(); // data loaded
    const order = await table
      .locator('tr[data-testid^="instrument-"]')
      .evaluateAll((rows) => rows.map((r) => r.getAttribute("data-testid")));
    expect(order).toEqual([
      "instrument-DE0001102523",
      "instrument-DS0432",
      "instrument-EDO0935",
      "instrument-IZ0836",
      "instrument-KRU0827",
      "instrument-SAMPLE-APARTMENT",
      "instrument-SPXS",
      "instrument-cash",
      "instrument-EUR",
    ]); // foreign cash after the PLN cash
    await expect(page.getByTestId("holding-row")).toHaveCount(0); // nothing expanded: one row per instrument

    // Held in one account: the account in its own column, no sub-rows
    await expect(page.getByTestId("instrument-IZ0836").locator("td").nth(1)).toHaveText("broker");
    await expect(page.getByTestId("instrument-SPXS").locator("td").nth(1)).toHaveText("foreign");
    // DS0432 is held in two accounts (20 + 5): one summed row that expands
    const ds = page.getByTestId("instrument-DS0432");
    await expect(ds.locator("td").nth(1)).toHaveText("▸ 2 accounts");
    await expect(ds.locator("td").nth(2)).toHaveText("25");
    await page.getByTestId("expand-DS0432").click();
    await expect(page).not.toHaveURL(/chart=/); // the toggle doesn't open the chart
    const dsRows = table.locator('tr[data-testid="holding-row"][data-isin="PL0000113783"]');
    await expect(dsRows).toHaveCount(2);
    await expect(dsRows.nth(0).locator("td").nth(1)).toHaveText(/^└ broker/); // and its hold-or-sell badge
    await expect(dsRows.nth(0).locator("td").nth(2)).toHaveText("20");
    await expect(dsRows.nth(1).locator("td").nth(2)).toHaveText("5");
    await page.getByTestId("expand-DS0432").click();
    await expect(dsRows).toHaveCount(0);

    // Cash: one row (every account summed), expands to one row per account
    await expect(page.getByTestId("instrument-cash").locator("td").nth(1)).toHaveText("▸ 6 accounts");
    await expect(page.getByTestId("cash-row")).toHaveCount(0);
    await page.getByTestId("expand-cash").click();
    await expect(page.getByTestId("cash-row")).toHaveCount(8); // eur: one per currency

    await page.reload();
    await expect(page.getByTestId("instrument-cash")).toBeVisible();
    await page.getByTestId("filter-account").selectOption("ike");
    await expect(page).toHaveURL(/group=instrument/);
    await expect(page.getByTestId("instrument-DS0432").locator("td").nth(1)).toHaveText("ike"); // now in one account
    await expect(page.getByTestId("instrument-DS0432").locator("td").nth(2)).toHaveText("5");
    await expect(page.getByTestId("instrument-IZ0836")).toHaveCount(0); // not held in ike

    await page.getByTestId("group-by").getByRole("button", { name: "Account" }).click();
    await expect(page.getByTestId("account-ike")).toBeVisible();
    await expect(page).not.toHaveURL(/group=/);
  });
});

test.describe("holdings XIRR and grouped by class", () => {
  test("XIRR per position, account, instrument and the total, from the positions' own flows (cash left out); by class: shares, bonds, cash, other", async ({
    page,
  }) => {
    await page.goto("/#/holdings");
    const table = page.getByTestId("holdings-by-account");
    await expect(table.locator("th").nth(9)).toHaveText("XIRR");
    await expect(table.locator("th").nth(9)).toHaveAttribute("title", /cash left out/);
    const pct = /^[-−+]?\d[\d\s]*(,\d+)?\s*%$/;
    const apartment = table.locator('tr[data-testid="holding-row"][data-account="ike"][data-isin="ZZSAMPLEAPA0"]');
    await expect(apartment.getByTestId("xirr")).toHaveText(pct);
    await expect(apartment.getByTestId("xirr")).toHaveText(/^\+/); // worth 950 + 12,50 income for 900
    for (const id of ["account-broker", "account-ike", "holdings-total"])
      await expect(page.getByTestId(id).getByTestId("xirr")).toHaveText(pct);
    await expect(page.getByTestId("cash-row").first().getByTestId("xirr")).toHaveCount(0); // cash has none
    await expect(
      table
        .locator('tr[data-testid="holding-row"][data-account="ibkr"]')
        .filter({ hasText: "Cash" })
        .getByTestId("xirr"),
    ).toHaveCount(0); // foreign cash neither

    // Filtered to one account, the total is that account's
    await page.getByTestId("filter-account").selectOption("ike");
    await expect(page.getByTestId("holdings-total")).toHaveCount(0); // one group: no total row
    const ikeXirr = await page.getByTestId("account-ike").getByTestId("xirr").textContent();
    await page.getByTestId("group-by").getByRole("button", { name: "Instrument" }).click();
    await expect(page.getByTestId("holdings-total").getByTestId("xirr")).toHaveText(ikeXirr!);
    await page.getByTestId("filters-reset").click();

    // The row's left edge shows its class (a strip), a selected row the accent instead
    const strip = () =>
      table
        .locator("tr.cls-BONDS td:first-child")
        .first()
        .evaluate((td) => getComputedStyle(td).boxShadow);
    expect(await strip()).toMatch(/3px 0px 0px.*inset/);
    expect(await strip()).not.toMatch(/ \/ 0\)|rgba\(0, 0, 0, 0\)/);

    // By class: one group per class in the asset mix's order; cash holds the accounts' cash and foreign cash, no XIRR
    await page.getByTestId("group-by").getByRole("button", { name: "Class" }).click();
    await expect(page).toHaveURL(/group=class/);
    await expect(page.getByTestId("class-BONDS")).toBeVisible();
    const order = await table
      .locator('tr[data-testid^="class-"]')
      .evaluateAll((rows) => rows.map((r) => r.getAttribute("data-testid")));
    expect(order).toEqual(["class-SHARES", "class-BONDS", "class-CASH", "class-OTHER"]);
    await expect(table.locator("th").nth(1)).toHaveText("Account");
    await expect(page.getByTestId("class-SHARES")).toContainText("Shares · 1");
    await expect(page.getByTestId("class-SHARES").locator(".class-dot")).toBeVisible(); // the heading's dot; no strips on the rows
    expect(await strip()).toMatch(/ \/ 0\)|rgba\(0, 0, 0, 0\)/);
    await expect(page.getByTestId("class-BONDS").getByTestId("xirr")).toHaveText(pct);
    await expect(page.getByTestId("class-CASH").getByTestId("xirr")).toHaveCount(0);
    await expect(page.getByTestId("cash-row")).toHaveCount(8); // every account's cash, eur one per currency
    const spxs = table.locator('tr[data-testid="holding-row"][data-account="foreign"]');
    await expect(spxs.locator("td").nth(1)).toHaveText("foreign");
    // The class total is the same as the account total
    await page.getByTestId("group-by").getByRole("button", { name: "Account" }).click();
    const byAccount = await page.getByTestId("holdings-total").locator("td").nth(1).textContent();
    await page.getByTestId("group-by").getByRole("button", { name: "Class" }).click();
    await expect(page.getByTestId("holdings-total").locator("td").nth(1)).toHaveText(byAccount!);
  });
});

test.describe("holdings row chart", () => {
  test("clicking a row docks its value chart at the bottom; resizable, remembered, closable", async ({ page }) => {
    await page.goto("/#/holdings");
    const row = page.locator('tr[data-testid="holding-row"][data-account="broker"][data-isin="PL0000113783"]');
    await row.click();
    await expect(page).toHaveURL(/chart=PL0000113783&chartAccount=broker/);
    await expect(row).toHaveClass(/selected/);
    const panel = page.getByTestId("chart-panel");
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("chart-panel-title")).toContainText("DS0432");
    await expect(page.getByTestId("chart-panel-title")).toContainText("broker");
    await expect(page.getByTestId("holding-chart").locator("path.recharts-area-area")).toHaveCount(2); // value + cost
    await expect(page.getByTestId("holdings-by-account")).toBeVisible(); // the list stays visible above

    // default: a third of the window; dragging the handle up makes it taller, and it's remembered
    const before = (await panel.boundingBox())!.height;
    expect(before).toBeGreaterThan(250);
    expect(before).toBeLessThan(350);
    const handle = (await page.getByTestId("chart-panel-handle").boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + 4);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, handle.y - 200, { steps: 5 });
    await page.mouse.up();
    const after = (await panel.boundingBox())!.height;
    expect(after).toBeGreaterThan(before + 150);
    await page.reload();
    await expect(page.getByTestId("chart-panel")).toBeVisible();
    expect(Math.abs((await page.getByTestId("chart-panel").boundingBox())!.height - after)).toBeLessThan(5);

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("chart-panel")).toHaveCount(0);
    await expect(page).not.toHaveURL(/chart=/);
    await page.evaluate(() => window.localStorage.removeItem("portfolio-tracker.chartPanel.height"));
  });

  test("the position's transactions open next to its chart, collapsed by default, and stay open from one row to the next", async ({
    page,
  }) => {
    await page.goto("/#/holdings");
    await page.locator('tr[data-testid="holding-row"][data-account="broker"][data-isin="PL0000113783"]').click();
    const toggle = page.getByTestId("position-tx-toggle");
    await expect(toggle).toHaveText("Transactions3");
    await expect(toggle.getByTestId("position-tx-count")).toHaveText("3");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("position-tx")).toHaveCount(0);
    await toggle.click();
    const rows = page.getByTestId("position-tx-row");
    await expect(rows).toHaveCount(3); // broker's DS0432 only: the buy and two coupons, newest first
    expect(await rows.locator("td:first-child").allTextContents()).toEqual(["2026-04-27", "2025-04-28", "2025-02-05"]);
    await expect(rows.nth(2)).toContainText("Buy");
    await expect(rows.nth(2).locator("td").nth(2)).toHaveText("20");
    await expect(page.getByTestId("holding-chart")).toBeVisible(); // side by side with the chart
    const chart = (await page.getByTestId("holding-chart").boundingBox())!;
    const list = (await page.getByTestId("position-tx").boundingBox())!;
    expect(list.x).toBeGreaterThan(chart.x + chart.width - 1);

    // Across accounts (grouped by instrument): all of them, with the account.
    await page.goto("/#/holdings?group=instrument");
    await page.getByTestId("instrument-DS0432").click();
    await expect(page.getByTestId("position-tx-toggle")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("position-tx-row")).toHaveCount(4);
    await expect(page.getByTestId("position-tx").locator("th").nth(1)).toHaveText("Account");

    // On a phone they take the chart's place (and the range buttons'), without the price column.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId("holding-chart")).toHaveCount(0);
    await expect(page.getByTestId("holding-range")).toHaveCount(0);
    await expect(page.getByTestId("position-tx-row")).toHaveCount(4);
    await expect(page.getByTestId("position-tx").getByRole("columnheader", { name: "Price" })).toBeHidden();
    const table = (await page.getByTestId("position-tx").boundingBox())!;
    expect(table.x + table.width).toBeLessThanOrEqual(390);
    await page.getByTestId("position-tx-toggle").click();
    await expect(page.getByTestId("holding-chart")).toBeVisible();
    // The valuation date and "Update prices" (only its icon) on the title's row.
    await expect(page.getByTestId("holdings-date")).toHaveText(/^as of \d{4}-\d{2}-\d{2}$/, { useInnerText: true }); // "Valuation" hidden
    const title = (await page.locator(".view-title").boundingBox())!;
    const update = (await page.getByTestId("refresh-prices").boundingBox())!;
    expect(update.y).toBeLessThan(title.y + title.height);
    expect(update.x + update.width).toBeLessThanOrEqual(390);
  });

  test("grouped by instrument, the group row charts the instrument across accounts", async ({ page }) => {
    await page.goto("/#/holdings?group=instrument");
    await page.getByTestId("instrument-DS0432").click();
    await expect(page).toHaveURL(/chart=PL0000113783/);
    await expect(page).not.toHaveURL(/chartAccount=/);
    await expect(page.getByTestId("chart-panel-title")).toContainText("all accounts");
    await expect(page.getByTestId("holding-chart").locator("path.recharts-area-area")).toHaveCount(2);
    await page.getByTestId("chart-panel-close").click();
    await expect(page.getByTestId("chart-panel")).toHaveCount(0);

    // An instrument in one account: its row is that position
    await page.getByTestId("instrument-SPXS").click();
    await expect(page).toHaveURL(/chart=IE00B3YCGJ38&chartAccount=foreign/);
    await expect(page.getByTestId("chart-panel-title")).toContainText("foreign");
  });
});
