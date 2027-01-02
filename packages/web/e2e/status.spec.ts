// Status: the jobs.

import { expect, test } from "@playwright/test";

test.describe("status", () => {
  test("a failed job's warning on the Dashboard links to the Status page", async ({ page }) => {
    await page.route("**/status", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          now: new Date().toISOString(),
          jobs: { valuation: { status: "failed", finishedAt: "2026-10-21T06:00:00Z", note: "test failure" } },
        }),
      }),
    );
    await page.goto("/");
    await expect(page.getByTestId("job-errors")).toContainText("valuation");
    await page.getByTestId("job-errors").getByRole("link", { name: "Status" }).click();
    await expect(page).toHaveURL(/#\/status$/);
    await expect(page.getByTestId("job-valuation")).toContainText("failed");
  });
});
