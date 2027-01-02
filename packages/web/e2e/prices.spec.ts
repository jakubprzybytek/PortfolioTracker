// Prices: the list, a chart, values entered by hand and coupon periods.

import { expect, test } from "@playwright/test";

test.describe("prices view", () => {
  test("lists held instruments with price, date and 1-year change; a click shows the chart", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("nav-prices").click();
    await expect(page).toHaveURL(/#\/prices$/);
    const rows = page.getByTestId("prices-table").locator("tbody tr");
    await expect(rows).toHaveCount(7);
    expect(await rows.locator("td:first-child strong").allTextContents()).toEqual([
      "DE0001102523",
      "DS0432",
      "EDO0935",
      "IZ0836",
      "KRU0827",
      "SAMPLE-APARTMENT",
      "SPXS",
    ]);
    await expect(page.getByTestId("price-KRU0827").locator("td").nth(3)).toHaveText(/^\d+,\d{2}%$/); // corporate bond: clean, % of nominal
    await expect(page.getByTestId("price-SPXS").locator("td").nth(3)).toHaveText(/^\d+,\d{2} EUR$/); // ETF: in its currency
    const manual = page.getByTestId("price-SAMPLE-APARTMENT");
    await expect(manual.locator("td").nth(3)).toHaveText("950,00 PLN");
    await expect(manual.locator("td").nth(4)).toHaveText(/2026-09-30\s*manual/);
    // Retail bond: its interest rate instead of a market price, the previous year's rate in "1 year"
    const edo = page.getByTestId("price-EDO0935");
    await expect(edo.locator("td").nth(3)).toHaveText("5,00% p.a.");
    await expect(edo.locator("td").nth(4)).toHaveText("calculated");
    await expect(edo.locator("td").nth(5)).toHaveText("6,00% before");
    const ds = page.getByTestId("price-DS0432");
    await expect(ds.locator("td").nth(3)).toHaveText(/^\d+,\d{2}%$/); // clean price, % of nominal
    await expect(ds.locator("td").nth(4)).toHaveText(/^\d{4}-\d{2}-\d{2}/);
    await expect(ds.locator("td").nth(5)).toHaveText(/%$/);

    await ds.click();
    await expect(page).toHaveURL(/#\/prices\?chart=PL0000113783$/);
    await expect(page.getByTestId("price-title")).toContainText("DS0432");
    await expect(page.getByTestId("price-chart").locator("path.recharts-line-curve")).toHaveCount(1);
    await ds.click(); // click again: chart closes
    await expect(page.getByTestId("price-title")).toHaveCount(0);

    // Transactions as markers: the sample BUY of IZ0836 on 2025-06-10 falls inside the full range
    await page.getByTestId("price-IZ0836").click();
    await page.getByTestId("price-range").getByRole("button", { name: "ALL" }).click();
    await expect(page.getByTestId("price-chart").locator(".recharts-reference-dot")).toHaveCount(1);
    // An IZ bond also shows its indexed nominal: a second line on a right-hand axis
    await expect(page.getByTestId("price-chart").locator("path.recharts-line-curve")).toHaveCount(2);
    await expect(page.getByTestId("price-title")).toContainText("dashed: indexed nominal per bond");

    // Retail bond: the chart is its calculated value per bond
    await page.getByTestId("price-EDO0935").click();
    await expect(page.getByTestId("price-title")).toContainText("value per bond, PLN (calculated");
    await expect(page.getByTestId("price-chart").locator("path.recharts-line-curve")).toHaveCount(1);
  });

  test("the chart docks in the resizable bottom panel; the list filters by asset type", async ({ page }) => {
    await page.goto("/#/prices");
    const rows = page.getByTestId("prices-table").locator("tbody tr");
    await expect(rows).toHaveCount(7);
    await page.getByTestId("price-SPXS").click();
    const panel = page.getByTestId("chart-panel");
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("prices-table")).toBeVisible(); // the list stays visible above
    await expect(page.getByTestId("price-title")).toContainText("close, EUR");
    await expect(page.getByTestId("price-chart").locator("path.recharts-line-curve")).toHaveCount(1);
    // asset class: a column (by the rule here)
    await expect(page.getByTestId("price-SPXS").getByTestId("price-class")).toHaveText("Shares");
    await expect(page.getByTestId("price-DS0432").getByTestId("price-class")).toHaveText("Bonds");
    const before = (await panel.boundingBox())!.height;
    expect(before).toBeGreaterThan(250); // a third of the 900 px window
    expect(before).toBeLessThan(350);

    // filter by type: in the URL, keeps the open chart
    await page.getByTestId("filter-type").selectOption({ label: "Listed bond" });
    await expect(rows).toHaveCount(2);
    await expect(page).toHaveURL(/type=BOND_LISTED/);
    await expect(page).toHaveURL(/chart=IE00B3YCGJ38/);
    await expect(page.getByTestId("filters-summary")).toHaveText("2 of 7 instruments");
    await page.getByTestId("filter-type").selectOption({ label: "ETF" });
    await expect(rows).toHaveCount(1);
    await page.getByTestId("filter-class").selectOption({ label: "Bonds" });
    await expect(page.getByTestId("prices-table")).toContainText("No instruments match the filters.");
    await expect(page).toHaveURL(/class=BONDS/);
    await page.getByTestId("filter-class").selectOption({ label: "Shares" });
    await expect(rows).toHaveCount(1);
    await page.reload();
    await expect(rows).toHaveCount(1);
    await expect(page.getByTestId("chart-panel")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("chart-panel")).toHaveCount(0);
    await expect(page).not.toHaveURL(/chart=/);
    await page.getByTestId("filters-reset").click();
    await expect(rows).toHaveCount(7);
  });

  test("the cog in a chart panel opens the instrument's settings (asset class); back returns to the panel", async ({
    page,
  }) => {
    await page.goto("/#/prices?chart=IE00B3YCGJ38");
    await expect(page.getByTestId("price-title")).toContainText("SPXS");
    await page.getByTestId("instrument-settings").click();
    await expect(page).toHaveURL(/#\/instrument\?isin=IE00B3YCGJ38&from=prices/);
    await expect(page.getByTestId("instrument-title")).toContainText("SPXS");
    await expect(page.getByTestId("instrument-facts")).toContainText("IE00B3YCGJ38");
    await expect(page.getByTestId("asset-class-select")).toHaveValue("SHARES");
    await expect(page.getByTestId("asset-class-select").locator("option:checked")).toHaveText("Shares (rule)");
    await expect(page.getByTestId("country-select").locator("option:checked")).toHaveText("Ireland (IE) · ISIN"); // from the ISIN
    // an ETF: no values by hand, no coupon periods; not in the menu
    await expect(page.getByTestId("instrument-values")).toHaveCount(0);
    await expect(page.getByTestId("instrument-coupons")).toHaveCount(0);
    await expect(page.getByTestId("nav-instrument")).toHaveCount(0);
    await page.getByTestId("instrument-back").click();
    await expect(page).toHaveURL(/#\/prices\?chart=IE00B3YCGJ38/);
    await expect(page.getByTestId("chart-panel")).toBeVisible();
    // from Holdings too, and back there
    await page.goto("/#/holdings?chart=IE00B3YCGJ38");
    await page.getByTestId("instrument-settings").click();
    await expect(page).toHaveURL(/from=holdings/);
    await page.goBack();
    await expect(page).toHaveURL(/#\/holdings\?chart=IE00B3YCGJ38/);
    await expect(page.getByTestId("chart-panel")).toBeVisible();
  });

  test("an asset valued by hand takes a new value in its settings, and the value can be deleted", async ({ page }) => {
    await page.goto("/#/prices?chart=ZZSAMPLEAPA0");
    await expect(page.getByTestId("price-title")).toContainText("SAMPLE-APARTMENT");
    await page.getByTestId("instrument-settings").click();
    await expect(page.getByTestId("instrument-title")).toContainText("SAMPLE-APARTMENT");
    const list = page.getByTestId("manual-value-list");
    await expect(list).toContainText("2026-09-30");
    // Dated before the sample's latest value, so the valuation of today doesn't change.
    await page.getByTestId("manual-value-date").fill("2026-07-16");
    await page.getByTestId("manual-value-price").fill("930,5");
    await page.getByTestId("manual-value-save").click();
    await expect(page.getByTestId("tx-toast")).toContainText("SAMPLE-APARTMENT: value 930,50 PLN on 2026-07-16 saved");
    await expect(page.getByTestId("recalc")).toContainText("Recalculating the valuation"); // until a valuation run finishes
    await expect(list).toContainText("2026-07-16");
    await page.getByTestId("manual-value-delete-2026-07-16").click();
    await expect(page.getByTestId("manual-value-delete-2026-07-16")).toHaveText("Delete?");
    await page.getByTestId("manual-value-delete-2026-07-16").click();
    await expect(page.getByTestId("tx-toast")).toContainText("value of 2026-07-16 deleted");
    await expect(list).not.toContainText("2026-07-16");
    // A listed bond has a price source: no form.
    await page.goto("/#/instrument?isin=PL0000113783");
    await expect(page.getByTestId("instrument-title")).toContainText("DS0432");
    await expect(page.getByTestId("instrument-class")).toBeVisible();
    await expect(page.getByTestId("instrument-values")).toHaveCount(0);
  });

  test("a corporate bond's coupon periods are in its settings; a period is added, given a rate and deleted", async ({
    page,
  }) => {
    await page.goto("/#/prices?chart=PLKRK0000713");
    await expect(page.getByTestId("price-title")).toContainText("KRU0827");
    await page.getByTestId("instrument-settings").click();
    await expect(page.getByTestId("instrument-title")).toContainText("KRU0827");
    const table = page.getByTestId("coupon-periods");
    // The sample's periods (data/coupons.sample.json), newest first; the sample coupon fits its period's rate.
    const feb = table.locator('[data-testid="coupon-period"][data-start="2026-02-12"]');
    await expect(feb).toContainText("8,86%");
    await expect(feb).toContainText("86,42 zł");
    await expect(feb.getByTestId("coupon-use-suggested")).toHaveCount(0);
    // A period far ahead (today's value stays as it is), then its rate, then gone.
    await page.getByTestId("coupon-add").click();
    await page.getByTestId("coupon-edit-start").fill("2032-01-01");
    await page.getByTestId("coupon-edit-end").fill("2032-04-01");
    await page.getByTestId("coupon-edit-paymentDate").fill("2032-04-01");
    await page.getByTestId("coupon-edit-save").click();
    await expect(page.getByTestId("tx-toast")).toContainText("KRU0827: period from 2032-01-01 saved");
    await page.getByTestId("coupon-future").click();
    const added = table.locator('[data-testid="coupon-period"][data-start="2032-01-01"]');
    await expect(added.getByTestId("coupon-rate")).toContainText("no rate");
    await added.getByTestId("coupon-edit").click();
    await page.getByTestId("coupon-edit-rate").fill("7,5");
    await page.getByTestId("coupon-edit-save").click();
    await expect(added.getByTestId("coupon-rate")).toContainText("7,50%");
    await expect(added.getByTestId("coupon-rate")).toContainText("yours");
    await added.getByTestId("coupon-delete").click();
    await added.getByTestId("coupon-delete").click();
    await expect(page.getByTestId("tx-toast")).toContainText("period from 2032-01-01 deleted");
    await expect(added).toHaveCount(0);
  });
});
