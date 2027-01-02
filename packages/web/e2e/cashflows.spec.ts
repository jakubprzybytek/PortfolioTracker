// Cash flows, and the IKE and IKZE limits.

import { expect, test } from "@playwright/test";

test.describe("cash flows", () => {
  test("deposits and withdrawals per account and month of a year; a row folds out; the year in the URL", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByTestId("nav-cashflows").click();
    await expect(page).toHaveURL(/#\/cash-flows$/);
    await expect(page.getByRole("heading", { name: "Cash flows", level: 2 })).toBeVisible();

    await page.getByTestId("cf-year").selectOption("2025");
    await expect(page).toHaveURL(/year=2025/);
    const closed = page.locator('[data-testid="cf-row"][data-account="closed"]');
    await expect(closed.getByTestId("cf-year-net")).toHaveText("-20");
    await expect(page.getByTestId("cf-total")).toBeVisible();

    await closed.click();
    await expect(page).toHaveURL(/account=closed/);
    await expect(page.getByTestId("cf-deposits")).toContainText("1 000");
    await expect(page.getByTestId("cf-withdrawals")).toContainText("-1 020");
  });

  test("by asset class: an account's money balances, a class folds out into its instruments, the filter in the URL", async ({
    page,
  }) => {
    await page.goto("/#/cash-flows?year=2025");
    await page.getByTestId("cf-by").getByRole("button", { name: "By asset class" }).click();
    await expect(page).toHaveURL(/by=class/);
    await page.getByTestId("cf-account").selectOption("broker");
    await expect(page).toHaveURL(/account=broker/);
    const row = (id: string) => page.locator(`[data-testid="cf-row"][data-account="${id}"]`);
    // Two bonds bought in 2025, fees included; the rest of the 30 000 paid in and the coupons stayed in cash.
    await expect(row("BONDS").getByTestId("cf-year-net")).toHaveText("25 493");
    await expect(row("CASH").getByTestId("cf-year-net")).toHaveText("5 071");
    await expect(page.getByTestId("cf-came")).toContainText("30 564 zł");
    await expect(page.getByTestId("cf-went")).toContainText("30 564 zł");

    // A line of the balance opens its row
    await page.locator('[data-testid="cf-went"] [data-key="BONDS"]').click();
    await expect(page).toHaveURL(/class=BONDS/);
    await expect(page.getByTestId("cf-bought")).toContainText("25 493");
    await page.getByRole("link", { name: "DS0432" }).click();
    await expect(page).toHaveURL(/#\/instrument\?isin=PL0000113783/);
  });

  test("an account's row leads to what its money went into", async ({ page }) => {
    await page.goto("/#/cash-flows?year=2025&account=foreign");
    await page.getByTestId("cf-account-classes").click();
    await expect(page.getByTestId("cf-account")).toHaveValue("foreign");
    await expect(page.locator('[data-testid="cf-row"][data-account="SHARES"]').getByTestId("cf-year-net")).toHaveText(
      "9 337",
    );
  });

  test("a chart of every year's net deposits, a bar and its value each; a click on a year shows it", async ({
    page,
  }) => {
    await page.goto("/#/cash-flows?year=2025");
    const chart = page.getByTestId("cf-years-chart");
    await expect(chart).toBeVisible();
    const years = chart.getByTestId("cf-year-button");
    await expect(years.first()).toHaveAttribute("data-year", "2025"); // the sample starts in 2025
    await expect(years.first()).toHaveAttribute("aria-pressed", "true");
    await expect(chart.getByTestId("cf-net-label").first()).toBeVisible();
    // A click on this year (the last) shows it: the URL drops the year
    await years.last().hover();
    await expect(page.locator(".chart-tip")).toContainText(`${new Date().getFullYear()} so far`);
    await years.last().click();
    await expect(page).toHaveURL(/#\/cash-flows$/);
  });

  test("the spreadsheet link: made in the app, shown once as an IMPORTDATA formula, revoked after asking", async ({
    page,
  }) => {
    await page.goto("/#/cash-flows?year=2025");
    const state = page.getByTestId("cf-feed-state");
    await expect(state).toBeVisible();
    // A link left by an earlier run: revoke it first.
    if (await page.getByTestId("cf-revoke").isVisible()) {
      await page.getByTestId("cf-revoke").click();
      await page.getByTestId("cf-confirm").click();
    }
    await expect(state).toHaveText("No link.");

    await page.getByTestId("cf-create").click();
    const formula = page.getByTestId("cf-formula");
    await expect(formula).toHaveValue(
      /^=IMPORTDATA\("https?:\/\/.+\/feeds\/cash-flows\.csv\?year=2025&token=[A-Za-z0-9_-]{43}"\)$/,
    );
    await expect(state).toContainText("not used yet");
    const url = /IMPORTDATA\("(.+)"\)/.exec(await formula.inputValue())![1]!;
    const csv = await page.request.get(url);
    expect(csv.status()).toBe(200);
    expect(await csv.text()).toContain("closed,0,0,1000,0,0,0,-1020,0,0,0,0,0,-20");

    // Revoking asks first; then the link reads nothing.
    await page.getByTestId("cf-revoke").click();
    await expect(page.getByTestId("cf-confirm")).toHaveText("Revoke");
    await page.getByTestId("cf-confirm").click();
    await expect(state).toHaveText("No link.");
    await expect(formula).toHaveCount(0);
    expect((await page.request.get(url)).status()).toBe(404);
  });

  test("on a phone: two-line rows, the months under the open one", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/#/cash-flows?year=2025");
    const closed = page.locator('[data-testid="cf-row"][data-account="closed"]');
    await expect(closed).toContainText("deposits 1 000 · withdrawals -1 020");
    await closed.getByRole("button").click();
    await expect(page.getByTestId("cf-months").locator("li")).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test.describe("IKE and IKZE limits", () => {
  /** Removes a year's limits in the panel (edit, empty both, save); nothing when none are set. */
  async function clearYear(page: import("@playwright/test").Page, y: number) {
    const row = page.getByTestId("limits-panel").locator(`[data-testid="limit-row"][data-year="${y}"]`);
    if ((await row.count()) === 0 || (await row.getByTestId("limit-edit-button").textContent()) === "Set") return;
    await row.getByTestId("limit-edit-button").click();
    await page.getByTestId("limit-input-IKE").fill("");
    await page.getByTestId("limit-input-IKZE").fill("");
    await page.getByTestId("limit-save").click();
    await expect(page.getByTestId("limit-edit")).toHaveCount(0);
  }

  test("on a phone the Dashboard's IKE and IKZE rows line up, whatever the labels' widths", async ({ page }) => {
    const year = new Date().getFullYear();
    const kind = (paidIn: number, limit: number) => ({ paidIn, transfers: 0, limit, left: limit - paidIn });
    await page.route("**/limits", (route) =>
      route.fulfill({
        json: {
          years: [{ year, IKE: kind(28260, 28260), IKZE: kind(16956, 16956) }],
          accounts: { IKE: ["ike"], IKZE: ["ikze"] },
        },
      }),
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByTestId("limits-summary-IKZE")).toContainText(`IKZE ${year}`);
    const box = async (k: string, sel: string) =>
      (await page.getByTestId(`limits-summary-${k}`).locator(sel).first().boundingBox())!;
    for (const sel of [":scope > span", ".limit-bar"]) {
      const [ike, ikze] = [await box("IKE", sel), await box("IKZE", sel)];
      expect(Math.abs(ike.x - ikze.x)).toBeLessThan(1);
      expect(Math.abs(ike.width - ikze.width)).toBeLessThan(1);
    }
    // The bar as wide as the text column
    const [text, bar] = [await box("IKE", ":scope > span"), await box("IKE", ".limit-bar")];
    expect(Math.abs(text.x + text.width - (bar.x + bar.width))).toBeLessThan(1);
  });

  test("set in Cash flows per year; the Dashboard shows this year's; the form says what's left for an IKE deposit", async ({
    page,
  }) => {
    const year = new Date().getFullYear();
    await page.goto("/#/cash-flows");
    const panel = page.getByTestId("limits-panel");
    await expect(panel.locator(`[data-testid="limit-row"][data-year="${year}"]`)).toBeVisible();
    // Left by an interrupted run: start from no limits
    for (const y of [year + 1, year]) await clearYear(page, y);
    try {
      // This year's limit, typed in its row
      const row = panel.locator(`[data-testid="limit-row"][data-year="${year}"]`);
      await row.getByTestId("limit-edit-button").click();
      await panel.getByTestId("limit-input-IKE").fill("1000000");
      await panel.getByTestId("limit-input-IKZE").fill("");
      await panel.getByTestId("limit-save").click();
      await expect(row.getByTestId("limit-IKE")).toContainText("of 1 000 000,00 zł");
      await expect(row.getByTestId("limit-IKE-left")).toContainText("left");
      await expect(row.getByTestId("limit-IKZE")).toContainText("no limit set");
      // The coming year's, from the button under the table
      await panel.getByTestId("limit-next").click();
      await panel.getByTestId("limit-input-IKE").fill("5000");
      await panel.getByTestId("limit-save").click();
      await expect(
        panel.locator(`[data-testid="limit-row"][data-year="${year + 1}"]`).getByTestId("limit-IKE-left"),
      ).toHaveText("5 000,00 zł left");

      await page.goto("/");
      await expect(page.getByTestId("limits-summary-IKE")).toContainText(`IKE ${year}`);
      await expect(page.getByTestId("limits-summary-IKE")).toContainText("of 1 000 000,00 zł paid in");

      await page.goto("/#/transactions");
      await page.getByTestId("tx-add").click();
      await page.getByTestId("tx-account").selectOption("ike");
      await page.getByTestId("tx-type").selectOption("DEPOSIT");
      await expect(page.getByTestId("tx-limit-transfer")).toBeVisible();
      await page.getByTestId("tx-amount").fill("2000000");
      await expect(page.getByTestId("tx-limit-hint")).toContainText(`Over the IKE ${year} limit`);
      await page.getByTestId("tx-limit-transfer").locator("input").check();
      await expect(page.getByTestId("tx-limit-hint")).toHaveCount(0);
      await page.getByTestId("tx-account").selectOption("broker");
      await expect(page.getByTestId("tx-limit-transfer")).toHaveCount(0);
      await page.keyboard.press("Escape");
    } finally {
      await page.goto("/#/cash-flows");
      await expect(panel.locator(`[data-testid="limit-row"][data-year="${year}"]`)).toBeVisible();
      for (const y of [year + 1, year]) await clearYear(page, y);
    }
  });
});
