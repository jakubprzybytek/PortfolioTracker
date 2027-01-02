// Tax.

import { expect, test } from "@playwright/test";
import { fetchFresh } from "./fresh.ts";

// The sample's accounts are at Polish brokers: the report's years are made up (one US bond sold, its redemption, dollars spent).
const usd = (amount: number, rate: number, rateDate: string) => ({
  amount,
  currency: "USD",
  rate,
  rateDate,
  pln: Math.round(amount * rate * 100) / 100,
});
const taxYear = {
  year: 2026,
  sales: [
    {
      id: "x1",
      account: "ibkr",
      isin: "US91282CMZ15",
      code: "T 4¼ 35",
      name: "US Treasury (made up)",
      country: "US",
      tradeDate: "2026-03-05",
      settleDate: "2026-03-06",
      quantity: 2,
      proceeds: usd(2032.5, 3.9, "2026-03-05"),
      accruedInterest: 12.5,
      fee: usd(2, 3.9, "2026-03-05"),
      lots: [
        { buyDate: "2026-01-06", settleDate: "2026-01-07", quantity: 2, fee: 2, cost: usd(2022, 4.1, "2026-01-06") },
      ],
      cost: 8298,
      income: -371.25,
      problems: [],
    },
  ],
  sectionC: { proceeds: 7926.75, costs: 8298, income: 0, loss: 371.25, base: 0, tax: 0 },
  countries: [{ country: "US", proceeds: 7926.75, costs: 8298, income: -371.25 }],
  income: [
    {
      id: "x2",
      kind: "REDEMPTION",
      account: "ibkr",
      isin: "US91282CMZ15",
      code: "T 4¼ 35",
      name: "US Treasury (made up)",
      country: "US",
      date: "2026-11-16",
      quantity: 3,
      parts: [
        { label: "Redeemed", value: usd(3000, 3.6, "2026-11-13") },
        { label: "Last coupon (2026-11-15)", value: usd(63.75, 3.6, "2026-11-13") },
      ],
      proceeds: 11029.5,
      costs: 12435.3,
      lots: [
        {
          buyDate: "2026-01-06",
          settleDate: "2026-01-07",
          quantity: 3,
          fee: 3,
          accrued: 12,
          price: 100.5,
          cost: usd(3033, 4.1, "2026-01-06"),
        },
      ],
      income: 0,
      loss: -1405.8,
      tax: 0,
      foreignTax: 0,
      credit: 0,
      problems: [],
    },
    {
      id: "x4",
      kind: "DISCOUNT",
      account: "ibkr",
      isin: "US912797ZZ10",
      code: "B 05/01/26",
      name: "US T-bill (made up)",
      country: "US",
      date: "2026-05-01",
      quantity: 1,
      parts: [{ label: "Redeemed", value: usd(1000, 3.8, "2026-04-30") }],
      proceeds: 3800,
      costs: 3727.8,
      lots: [
        {
          buyDate: "2026-02-02",
          settleDate: "2026-02-03",
          quantity: 1,
          fee: 1,
          accrued: 0,
          price: 98,
          cost: usd(981, 3.95, "2026-02-02"),
        },
      ],
      discount: usd(19, 3.8, "2026-04-30"),
      income: 72.2,
      tax: 13.72,
      foreignTax: 0,
      credit: 0,
      problems: [],
    },
  ],
  sectionG: { abroad: { income: 72.2, tax: 13.72, credit: 0, due: 13.72 }, poland: { income: 0, tax: 0 } },
  currency: [
    {
      id: "x3",
      account: "ibkr",
      date: "2026-01-07",
      currency: "USD",
      amount: 5055,
      what: "paid for T 4¼ 35",
      proceeds: 20725.5,
      value: { rate: 4.1, rateDate: "2026-01-06" },
      sources: [{ date: "2026-01-05", what: "deposit", amount: 5055, cost: 20220, rate: 4, rateDate: "2026-01-02" }],
      cost: 20220,
      result: 505.5,
    },
  ],
  currencyTotals: { proceeds: 20725.5, costs: 20220, income: 505.5 },
};

test.describe("tax", () => {
  test("who settles each account's tax; per year sections C and G and the currency result, folding out into their rates", async ({
    page,
  }) => {
    let put: unknown = null;
    await page.route("**/tax", async (route) => {
      const res = await fetchFresh(route);
      const real = (await res.json()) as { accounts: { account: string; taxMode: string }[]; years: unknown[] };
      expect(real.accounts.find((a) => a.account === "ike")?.taxMode).toBe("TAX_FREE"); // by the rule
      expect(real.accounts.find((a) => a.account === "ibkr")?.taxMode).toBe("BROKER");
      await route.fulfill({
        response: res,
        json: {
          accounts: real.accounts.map((a) => (a.account === "ibkr" ? { ...a, taxMode: "SELF", set: true } : a)),
          years: [taxYear],
          problems: [],
        },
      });
    });
    await page.route("**/accounts/*/tax-mode", async (route) => {
      put = route.request().postDataJSON();
      await route.fulfill({ json: { account: "broker", taxMode: "SELF", set: true } });
    });
    await page.goto("/");
    await page.getByTestId("nav-tax").click();
    await expect(page).toHaveURL(/#\/tax$/);
    await expect(page.getByRole("heading", { name: "Tax", level: 2 })).toBeVisible();
    await expect(
      page.locator('[data-testid="tax-account"][data-account="ibkr"]').getByTestId("tax-mode-select"),
    ).toHaveValue("SELF");
    await expect(page.locator('[data-testid="tax-account"][data-account="ike"] option:checked')).toHaveText(
      "Tax-free (IKE/IKZE) (rule)",
    );
    await page
      .locator('[data-testid="tax-account"][data-account="broker"]')
      .getByTestId("tax-mode-select")
      .selectOption("SELF");
    await expect.poll(() => put).toEqual({ taxMode: "SELF" });

    const c = page.getByTestId("tax-section-c");
    await expect(c).toContainText("Strata (loss)");
    await expect(c).toContainText("371,25 zł");
    await expect(page.getByTestId("tax-zg")).toContainText("no PIT/ZG needed");
    await expect(page.getByTestId("tax-sale")).toContainText("incl. 12,50 USD accrued interest");
    await page.getByTestId("tax-sale").click();
    await expect(c).toContainText("bought 2026-01-06 (settled 2026-01-07)");

    // Section G: a row per income in złoty, folding out into its amounts in their own currency.
    const g = page.getByTestId("tax-section-g");
    const r = g.locator('[data-kind="REDEMPTION"]');
    await expect(r).toContainText(/11\s029,50/); // proceeds: 10 800 + 229,50, each at its own rate
    await expect(r).toContainText(/loss -1\s405,80/);
    await r.click();
    const details = g.locator("tr.sale-pair");
    await expect(details).toContainText("Last coupon (2026-11-15)");
    // One row per purchase: its total, what it is made of under it, at its own rate.
    const lot = details.locator("tr", { hasText: "Bought 2026-01-06, 3 at 100,5%" });
    await expect(lot).toContainText(
      /settled 2026-01-07 · price 3\s018,00 \+ accrued interest 12,00 \+ commission 3,00/,
    );
    await expect(lot).toContainText(/3\s033,00/);
    await expect(details.locator("tr.head", { hasText: "Cost" })).toContainText(/12\s435,30/);
    await expect(details.locator("tr.result")).toContainText("30,75"); // in USD: 3 063,75 − 3 033,00
    await expect(details.locator("tr.result")).toContainText("a loss counts as 0");
    const bill = g.locator('[data-kind="DISCOUNT"]');
    await expect(bill).toContainText("72,20 zł");
    await bill.click();
    await expect(details.locator("tr.head", { hasText: "Cost" })).toContainText("981,00"); // price and commission: both deducted
    await expect(details.locator("tr", { hasText: "Bought 2026-02-02" })).toContainText(
      "price 980,00 + commission 1,00",
    );
    await expect(details.locator("tr.result")).toContainText("Discount");
    await expect(details.locator("tr.result")).toContainText("3,8000");
    await expect(g.locator("tfoot")).toContainText("13,72 zł");
    // PIT-36: how the value was set and where the dollars came from.
    const cur = page.getByTestId("tax-currency");
    await expect(cur).toContainText("505,50 zł");
    await cur.getByTestId("tax-currency-row").click();
    await expect(cur.locator(".tax-breakdown tr", { hasText: "deposit, 2026-01-05" })).toContainText("4,0000");
    await page.getByRole("link", { name: "Tax on foreign bonds" }).first().click();
    await expect(page.getByTestId("wiki-title")).toHaveText("Tax on foreign bonds");
  });

  test("on a phone: the page fits, wide tables scroll on their own", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.route("**/tax", (route) =>
      route.fulfill({
        json: {
          accounts: [{ account: "ibkr", taxMode: "SELF", set: true }],
          years: [taxYear],
          problems: ["Something to check (made up)."],
        },
      }),
    );
    await page.goto("/#/tax");
    await expect(page.getByTestId("tax-problems")).toContainText("Something to check");
    await expect(page.getByTestId("tax-sale")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // Section G and PIT-36 fit without scrolling: proceeds, costs, value and cost move into the rows' details.
    await page.locator('[data-kind="DISCOUNT"]').click();
    await page.getByTestId("tax-currency-row").click();
    await expect(page.locator("tr.sale-pair").first()).toBeVisible();
    for (const id of ["tax-income", "tax-currency-table"]) {
      const wrap = page.getByTestId(id).locator("xpath=..");
      expect(await wrap.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), id).toBe(true);
    }
  });
});
