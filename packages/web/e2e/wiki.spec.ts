// Wiki.

import { expect, test } from "@playwright/test";

test.describe("wiki", () => {
  test("opens the first article, follows a link to another, and on a phone shows the list first", async ({ page }) => {
    await page.goto("/#/wiki");
    await expect(page).toHaveURL(/#\/wiki\?page=xirr$/);
    await expect(page.getByTestId("wiki-title")).toHaveText("XIRR and time-weighted return");
    await expect(page.getByTestId("wiki-article").locator("table").first()).toBeVisible();
    await page.getByTestId("wiki-item").filter({ hasText: "Tax on coupons" }).click();
    await expect(page.getByTestId("wiki-title")).toHaveText("Tax on coupons");
    await page.getByTestId("wiki-article").getByRole("link", { name: "accrued interest" }).first().click();
    await expect(page).toHaveURL(/page=accrued-interest$/);
    await expect(page.getByTestId("wiki-item").filter({ hasText: "Accrued interest" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await page.goBack();
    await expect(page.getByTestId("wiki-title")).toHaveText("Tax on coupons");

    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/#/");
    await page.goto("/#/wiki");
    await expect(page.getByTestId("wiki-item").first()).toBeVisible();
    await expect(page.getByTestId("wiki-article")).toBeHidden();
    await page.getByTestId("wiki-item").filter({ hasText: "Interest period" }).click();
    await expect(page.getByTestId("wiki-title")).toBeVisible();
    await expect(page.getByTestId("wiki-item").first()).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(
      0,
    );
  });

  test("the Dashboard's XIRR explains itself and links to its article", async ({ page }) => {
    await page.goto("/#/");
    await page.getByTestId("info-xirr").click();
    await expect(page.getByTestId("info-xirr-text")).toContainText("money-weighted");
    await page.getByTestId("info-xirr-more").click();
    await expect(page).toHaveURL(/#\/wiki\?page=xirr$/);
  });
});
