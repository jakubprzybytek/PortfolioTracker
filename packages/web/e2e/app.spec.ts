// The frame: the menu, and data kept between views.

import { expect, test } from "@playwright/test";

test.describe("navigation", () => {
  test("the side menu switches views and keeps the URL in sync", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("nav-dashboard")).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("total-all")).toBeVisible();

    await page.getByTestId("nav-holdings").click();
    await expect(page).toHaveURL(/#\/holdings$/);
    await expect(page.getByTestId("nav-holdings")).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { name: "Holdings", level: 2 })).toBeVisible();

    await page.getByTestId("nav-transactions").click();
    await expect(page).toHaveURL(/#\/transactions$/);
    await expect(page.getByTestId("transactions-table")).toBeVisible();

    await page.goBack();
    await expect(page.getByTestId("nav-holdings")).toHaveAttribute("aria-current", "page");
  });
});

test.describe("cached data", () => {
  const slow = (ms: number) => async (route: import("@playwright/test").Route) => {
    await new Promise((r) => setTimeout(r, ms));
    await route.continue();
  };

  test("a view visited before shows its data at once and refetches it in the background", async ({ page }) => {
    await page.goto("/#/transactions");
    const rows = page.getByTestId("transaction-row");
    await expect(rows).toHaveCount(30);
    await page.getByTestId("nav-dashboard").click();
    await expect(page.getByTestId("total-all")).toBeVisible();
    await page.waitForTimeout(2500); // within 2 s of the last fetch SWR wouldn't fetch again

    await page.route("**/transactions", slow(3000));
    const refetch = page.waitForRequest("**/transactions");
    await page.getByTestId("nav-transactions").click();
    await expect(rows).toHaveCount(30, { timeout: 1000 }); // from the cache, while the request is held back
    await refetch;
    await page.waitForResponse("**/transactions", { timeout: 10_000 });
    await expect(rows).toHaveCount(30);
  });

  test("a tablet in landscape: the cards' values fit, the whole menu is in view", async ({ page }) => {
    // A 10" tablet in Chrome (1333 × 657 CSS px): the cards in two rows of three, a short window.
    await page.setViewportSize({ width: 1333, height: 657 });
    await page.goto("/");
    await expect(page.getByTestId("total-all")).toBeVisible();
    // A wide font (DejaVu Sans, as in CI; much wider than Segoe UI or Roboto; Liberation Mono, wider still, where it's
    // missing), so the test means the same everywhere.
    await page.addStyleTag({ content: "* { font-family: 'DejaVu Sans', 'Liberation Mono', monospace !important; }" });
    // Values as long as a real portfolio's: none overflows its card.
    const overflowing = await page.evaluate(
      () =>
        [...document.querySelectorAll<HTMLElement>(".card .value")]
          .map((v) => {
            v.textContent = "1 562 317,43 zł";
            return (
              v.scrollWidth > v.clientWidth + 1 ||
              v.getBoundingClientRect().right > v.closest(".card")!.getBoundingClientRect().right
            );
          })
          .filter(Boolean).length,
    );
    expect(overflowing).toBe(0);
    // The menu's last link and the footer fit without scrolling.
    const status = await page.getByTestId("nav-status").boundingBox();
    expect(status!.y + status!.height).toBeLessThanOrEqual(657);
  });

  test("the menu frame has no Reload: 'Update prices' in the view header is the one refresh button", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByTestId("refresh-prices")).toHaveText("Update prices");
    await expect(page.getByRole("button", { name: "Reload" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /refresh/i })).toHaveCount(0);
  });
});
