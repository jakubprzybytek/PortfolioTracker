// Buy, hold or sell, its risk rules, and what's coming up.

import { expect, test } from "@playwright/test";

test.describe("buy, hold or sell", () => {
  test("every bond against the alternative if held and if bought, a verdict each; a row opens its breakdown; Holdings links to it", async ({
    page,
  }) => {
    await page.goto("/#/");
    const nav = page.getByTestId("nav-holdsell");
    await expect(nav).toContainText("Buy, hold or sell");
    await nav.click();
    await expect(page).toHaveURL(/#\/hold-sell/);
    await expect(page.getByRole("heading", { name: "Buy, hold or sell" })).toBeVisible();
    await expect(page.getByTestId("hs-mode")).toHaveCount(0); // one table, no switch
    const rows = page.getByTestId("hs-row");
    // The sample's bonds: DS0432 and the Bund in two accounts each, IZ0836, EDO0935, KRU0827.
    await expect(rows).toHaveCount(7);
    await expect(page.getByTestId("hs-cpi")).toHaveValue(/^\d+,\d{2}$/);
    for (const v of await rows.getByTestId("hs-verdict").allTextContents())
      expect(["buy more", "hold", "sell", "matures soon"]).toContain(v);
    // Sells first, then buys, holds, maturing soon.
    const order = ["SELL", "BUY", "HOLD", "MATURES"];
    const decisions = await rows.evaluateAll((trs) => trs.map((tr) => tr.getAttribute("data-decision")));
    expect(decisions.map((d) => order.indexOf(d!))).toEqual(
      [...decisions.map((d) => order.indexOf(d!))].sort((x, y) => x - y),
    );
    await expect(page.getByTestId("hs-summary")).toContainText("7 bond positions");
    // Both yields on a listed bond's row
    const ds = page.locator('[data-testid="hs-row"][data-code="DS0432"]').first();
    await expect(ds.getByTestId("hs-yield")).toHaveText(/\d%/);
    await expect(ds.getByTestId("hs-bought")).toHaveText(/\d%/);
    // A row's breakdown, in the URL: the sale today, the flows kept, one more bought today, the notes
    const iz = page.locator('[data-testid="hs-row"][data-code="IZ0836"]');
    await iz.click();
    await expect(page).toHaveURL(/row=broker/);
    const flows = page.getByTestId("hs-flows");
    await expect(flows).toContainText("2036-08-25");
    await expect(flows.locator("tbody tr").nth(-2)).toContainText("redemption");
    await expect(page.getByTestId("bm-cost")).toContainText("Accrued interest");
    await expect(page.getByTestId("bm-cost")).toContainText("Over the alternative");
    await expect(page.getByTestId("hs-breakdown")).toContainText("IZ indexation at CPI");
    expect(
      await page
        .getByTestId("hs-breakdown")
        .locator(".hs-notes")
        .evaluate((ul) => parseFloat(getComputedStyle(ul).paddingLeft)),
    ).toBeLessThan(24);
    await iz.click();
    await expect(page.getByTestId("hs-breakdown")).toHaveCount(0);
    // A retail row: if bought = the series of its kind on offer
    await page.locator('[data-testid="hs-row"][data-code="EDO0935"]').click();
    await expect(page.getByTestId("bm-bought")).toContainText("on offer");
    // Holdings: a badge on bond rows, linking to the row here.
    await page.goto("/#/holdings");
    const badge = page.locator('[data-testid="holding-row"][data-isin="PL0000117024"]').getByTestId("hs-badge");
    await expect(badge).toHaveText(/^(buy more|hold|sell|matures soon)$/);
    await badge.click();
    await expect(page).toHaveURL(/#\/hold-sell\?row=broker%23PL0000117024/);
    await expect(page.getByTestId("hs-breakdown")).toBeVisible();
  });
});

test.describe("risk in the verdicts, and what's coming up", () => {
  test("a corporate or foreign bond shows its risk and why it isn't 'buy more'; Holdings' badge agrees", async ({
    page,
  }) => {
    await page.goto("/#/hold-sell");
    await expect(page.getByTestId("hs-corporateExtra")).toHaveValue("1,00");
    await expect(page.getByTestId("hs-maxIssuer")).toHaveValue("5,00");
    const bund = page.locator('[data-testid="hs-row"][data-code="DE0001102523"]').first();
    await expect(bund.getByTestId("hs-risk")).toContainText("currency risk");
    const kruk = page.locator('[data-testid="hs-row"][data-code="KRU0827"]');
    await expect(kruk).not.toHaveAttribute("data-decision", "BUY"); // 5,6% of the sample portfolio, over one issuer's 5%
    await expect(kruk.getByTestId("hs-risk")).toContainText("large issuer share");
    await kruk.click();
    await expect(page.getByTestId("hs-cautions")).toContainText("of the portfolio");
    await expect(page.getByTestId("hs-cautions")).toContainText("5,0%");
    const verdict = await kruk.getByTestId("hs-verdict").textContent();
    await page.goto("/#/holdings");
    await expect(
      page.locator('[data-testid="holding-row"][data-isin="PLKRK0000713"]').getByTestId("hs-badge"),
    ).toHaveText(verdict!);
  });

  test("a verdict without Catalyst: corporate bonds aren't 'buy more', the rest still shows", async ({ page }) => {
    await page.route("**/catalyst/signals**", (r) =>
      r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"down"}' }),
    );
    await page.goto("/#/hold-sell");
    await expect(page.getByTestId("hs-row")).toHaveCount(7);
    const kruk = page.locator('[data-testid="hs-row"][data-code="KRU0827"]');
    await expect(kruk.getByTestId("hs-risk")).toContainText("issuer not scored");
    await expect(kruk).not.toHaveAttribute("data-decision", "BUY");
  });

  test("Dashboard: what needs you, then the main payments, then the cards; Coming up month by month", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByTestId("attention-skeleton")).toHaveCount(0);
    await expect(page.getByTestId("attention-item").or(page.getByTestId("attention-none")).first()).toBeVisible();
    const payments = page.getByTestId("now-upcoming").getByTestId("up-payment");
    await expect(payments).toHaveCount(4);
    await expect(payments.and(page.locator('[data-kind="redemption"]')).first()).toBeVisible(); // money back isn't lost behind the coupons
    const y = async (id: string) => (await page.getByTestId(id).boundingBox())!.y;
    expect(await y("attention")).toBeLessThan(await y("now-upcoming"));
    expect(await y("now-upcoming")).toBeLessThan(await y("total-all"));
    // No change since yesterday or last week
    await expect(page.getByRole("button", { name: /^(1 day|7 days|30 days)$/ })).toHaveCount(0);
    await page.getByTestId("upcoming-all").click();
    await expect(page).toHaveURL(/by=upcoming/);
    await expect(page.getByTestId("cf-by").getByRole("button", { name: "Coming up" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const all = page.getByTestId("upcoming").getByTestId("up-payment");
    await expect(all.first()).toBeVisible();
    const count = await all.count();
    await page.getByTestId("up-months").locator("button:enabled").first().click();
    await expect(page).toHaveURL(/month=\d{4}-\d{2}/);
    expect(await all.count()).toBeLessThan(count);
    await page.getByTestId("cf-by").getByRole("button", { name: "By account" }).click();
    await expect(page.getByTestId("upcoming")).toHaveCount(0);
    await expect(page.getByTestId("cf-years-chart")).toBeVisible(); // (not the year's total: none early in a new year)
  });

  test("Dashboard: a usual day says nothing needs you and when money comes back; a check that fails says so", async ({
    page,
  }) => {
    const json = (body: unknown) => ({ contentType: "application/json", body: JSON.stringify(body) });
    await page.route("**/api/quality", (r) => r.fulfill(json(null)));
    await page.route("**/api/limits", (r) => r.fulfill(json({ years: [], accounts: { IKE: [], IKZE: [] } })));
    await page.route("**/api/targets", (r) => r.fulfill(json({ targets: null })));
    await page.route("**/api/hold-sell", async (r) => {
      const res = await r.fetch();
      await r.fulfill({ response: res, json: { ...(await res.json()), rows: [] } });
    });
    const back = {
      date: "2099-08-12",
      kind: "redemption",
      account: "a",
      isin: "X",
      code: "AAA0899",
      name: "Aaa",
      gross: 4000,
      tax: 0,
      net: 4000,
    };
    await page.route("**/api/upcoming", (r) =>
      r.fulfill(
        json({
          from: "2099-01-01",
          months: [{ month: "2099-08", income: 0, back: 4000 }],
          payments: [back],
          unknown: [],
        }),
      ),
    );
    await page.goto("/");
    await expect(page.getByTestId("attention-none")).toContainText("Nothing needs you now");
    await expect(page.getByTestId("attention-next")).toHaveText(
      "Next: 12 August 2099, when AAA0899 repays 4 000 zł to reinvest.",
    );
    await page.unroute("**/api/targets");
    await page.route("**/api/targets", (r) =>
      r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"down"}' }),
    );
    await page.reload();
    await expect(page.getByTestId("attention")).toContainText("may be incomplete");
    await expect(page.getByTestId("attention")).not.toContainText("Nothing needs you now");
  });

  test("on a phone the Dashboard's top, Coming up and the verdicts fit the screen", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [url, id] of [
      ["/#/", "now-upcoming"],
      ["/#/cash-flows?by=upcoming", "upcoming"],
      ["/#/hold-sell", "hs-row"],
    ] as const) {
      await page.goto(url);
      await expect(page.getByTestId(id).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    }
  });
});
