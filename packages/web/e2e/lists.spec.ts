// What the lists share: the text filter, "Show closed", sticky headers, sorting.

import { expect, test } from "@playwright/test";
import { fetchFresh } from "./fresh.ts";

test.describe("free-text filter", () => {
  test("holdings and prices: instruments whose name or code contains the text, case and accents ignored; in the URL", async ({
    page,
  }) => {
    await page.goto("/#/holdings");
    await expect(page.getByTestId("holding-row")).toHaveCount(10);
    await page.getByTestId("filter-text").fill("INFLACJA"); // IZ0836: "… indeksowane inflacją"
    await expect(page.getByTestId("holding-row")).toHaveCount(1);
    await expect(page.getByTestId("holding-row").locator("td:first-child strong")).toHaveText("IZ0836");
    await expect(page.getByTestId("cash-row")).toHaveCount(0); // cash isn't an instrument
    await expect(page.getByTestId("filters-summary")).toHaveText("1 of 10 holdings");
    await expect(page).toHaveURL(/q=INFLACJA/);
    await page.getByTestId("filters-reset").click();
    await expect(page.getByTestId("filter-text")).toHaveValue("");
    await expect(page.getByTestId("holding-row")).toHaveCount(10);

    await page.goto("/#/prices");
    await page.getByTestId("filter-text").fill("kruk");
    await expect(page.getByTestId("filters-summary")).toHaveText("1 of 7 instruments");
    await expect(page.getByTestId("price-KRU0827")).toBeVisible();
    await page.getByTestId("filter-text").fill("nothing like this");
    await expect(page.getByTestId("prices-table")).toContainText("No instruments match the filters.");
  });
});

// The sample has no closed position: the API's answer gets a made-up one (a bond written off in an old account).
const OLD_BOND = "PLZZOLDBOND1";
const closedPosition = {
  account: "old-broker",
  isin: OLD_BOND,
  code: "OLD0513",
  name: "Old bond (made up)",
  type: "BOND_CORPORATE",
  currency: "PLN",
  firstDate: "2012-03-01",
  closedDate: "2013-05-31",
  quantity: 7,
  proceeds: 0,
  cost: 700,
  peakQuantity: 7,
  peakCost: 700,
  gain: -700,
  gainPct: -100,
  couponsReceived: 50,
};
const withClosed = (path: string) => (url: URL) =>
  url.pathname.endsWith(path) && url.searchParams.get("closed") === "1";

test.describe("show closed", () => {
  test("holdings: closed positions greyed after the open ones, with the realised gain, not in the sums; their chart ranges count back from the close", async ({
    page,
  }) => {
    await page.route(withClosed("/holdings"), async (route) => {
      const res = await fetchFresh(route);
      const body = await res.json();
      expect(body.closed).toEqual([]); // the sample's own: none
      // Its flows: bought for 700, written off (nothing came back).
      const flows = {
        ...body.flows,
        [`old-broker|${OLD_BOND}`]: [
          ["2012-03-01", -700],
          ["2013-05-31", 0],
        ],
      };
      await route.fulfill({ response: res, json: { ...body, flows, closed: [closedPosition] } });
    });
    let historyAsked: URL | undefined;
    await page.route(
      (url) => url.pathname.endsWith("/holdings/history") && url.searchParams.get("isin") === OLD_BOND,
      async (route) => {
        historyAsked = new URL(route.request().url());
        await route.fulfill({
          json: [
            { date: "2012-03-01", value: 700, cost: 700, quantity: 7 },
            { date: "2013-05-30", value: 350, cost: 700, quantity: 7 },
          ],
        });
      },
    );
    await page.goto("/#/holdings");
    const totalBefore = await page.getByTestId("holdings-total").locator("td").nth(1).textContent();
    await expect(page.getByTestId("closed-row")).toHaveCount(0);
    const toggle = page.getByTestId("show-closed");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(toggle).toHaveClass(/active/);
    await expect(page.getByTestId("filters-summary")).toHaveText("10 of 10 holdings + 1 closed");
    const row = page.getByTestId("closed-row");
    await expect(row).toHaveCount(1);
    await expect(row).toHaveClass(/closed/);
    await expect(page.getByTestId("closed-old-broker")).toContainText("Closed · 1");
    await expect(page.getByTestId("closed-old-broker").locator("td").nth(2)).toHaveText(""); // no summed cost
    await expect(page.getByTestId("closed-old-broker").locator("td").nth(3)).toHaveText(/^[-−]700,00\s*zł$/);
    await expect(row.getByTestId("closed-date")).toHaveText("closed 2013-05-31");
    await expect(row.locator("td").nth(1)).toHaveText("Corporate bond");
    await expect(row.locator("td").nth(2)).toHaveText("7");
    await expect(row.locator("td").nth(6)).toHaveText("700,00 zł");
    await expect(row.locator("td").nth(7)).toHaveText(/^[-−]700,00\s*zł$/);
    await expect(row.getByTestId("xirr")).toHaveText(/^[-−]100(,0+)?\s*%$/); // written off
    await expect(page.getByTestId("closed-old-broker").getByTestId("xirr")).toHaveText(/^[-−]100(,0+)?\s*%$/);
    await expect(row.locator("td").nth(10)).toHaveText("50,00 zł");
    // The account with only a closed position is a group of its own, after the others; the total is unchanged.
    const groups = await page
      .getByTestId("holdings-by-account")
      .locator("tr.account-group")
      .evaluateAll((rows) => rows.map((r) => r.getAttribute("data-testid")));
    expect(groups.at(-2)).toBe("account-ike");
    expect(groups.at(-1)).toBe("account-old-broker");
    await expect(page.getByTestId("holdings-total").locator("td").nth(1)).toHaveText(totalBefore!);

    // Its chart: the ranges count back from the close; ALL is the time it was held.
    await row.click();
    await expect(page).toHaveURL(/chart=PLZZOLDBOND1&chartAccount=old-broker/);
    await expect(page.getByTestId("chart-panel-title")).toContainText("held 2012-03-01 – 2013-05-31");
    await expect(page.getByTestId("holding-chart").locator("path.recharts-area-area")).toHaveCount(2);
    await expect.poll(() => historyAsked?.searchParams.get("from")).toBe("2012-05-31"); // 1Y before the close
    expect(historyAsked?.searchParams.get("to")).toBe("2013-05-31");
    await page.getByTestId("holding-range").getByRole("button", { name: "ALL" }).click();
    await expect.poll(() => historyAsked?.searchParams.get("from")).toBe("2012-03-01");
    await page.getByTestId("holding-range").getByRole("button", { name: "1Y" }).click();
    await page.keyboard.press("Escape");

    // Grouped by instrument: at the end, with the account; filters apply.
    await page.getByTestId("group-by").getByRole("button", { name: "Instrument" }).click();
    await expect(page.getByTestId("closed-instruments")).toContainText("Closed · 1");
    await expect(row.locator("td").nth(1)).toHaveText("old-broker");
    await page.getByTestId("filter-type").selectOption("ETF");
    await expect(page.getByTestId("closed-row")).toHaveCount(0);
    await page.getByTestId("filters-reset").click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true"); // the toggle isn't a filter: it stays
    // Grouped by class: at the end of its class.
    await page.getByTestId("group-by").getByRole("button", { name: "Class" }).click();
    await expect(page.getByTestId("closed-class-BONDS")).toContainText("Closed · 1");
    await expect(row.locator("td").nth(1)).toHaveText("old-broker");

    // One switch for Holdings and Prices while the app is open; a reload resets it.
    await page.getByTestId("nav-prices").click();
    await expect(page.getByTestId("show-closed")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("nav-holdings").click();
    await expect(page.getByTestId("closed-row")).toHaveCount(1);
    await page.reload();
    await expect(page.getByTestId("show-closed")).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("closed-row")).toHaveCount(0);
  });

  test("prices: instruments held no more greyed after the others, with their last price; their chart ranges count back from the last trade", async ({
    page,
  }) => {
    const oldRow = {
      isin: OLD_BOND,
      code: "OLD0513",
      name: "Old bond (made up)",
      type: "BOND_CORPORATE",
      currency: "PLN",
      price: 48.5,
      priceDate: "2013-05-30",
      stale: false,
      manual: true,
      yearAgo: { date: "2012-05-30", price: 97 },
      change1y: -0.5,
      closed: { firstDate: "2012-03-01", lastDate: "2013-05-31" },
      assetClass: "BONDS",
    };
    await page.route(withClosed("/prices"), async (route) => {
      const res = await fetchFresh(route);
      const body = (await res.json()) as { code: string; closed?: unknown }[];
      expect(body.filter((r) => r.closed)).toEqual([]); // the sample's own: none
      await route.fulfill({ response: res, json: [...body, oldRow] });
    });
    let pricesAsked: URL | undefined;
    await page.route(`**/instruments/${OLD_BOND}/prices**`, async (route) => {
      pricesAsked = new URL(route.request().url());
      await route.fulfill({
        json: [
          { isin: OLD_BOND, venue: "MANUAL", date: "2012-03-01", close: 100, traded: true, currency: "PLN" },
          { isin: OLD_BOND, venue: "MANUAL", date: "2013-05-30", close: 48.5, traded: true, currency: "PLN" },
        ],
      });
    });
    await page.route(`**/instruments/${OLD_BOND}/transactions`, (route) => route.fulfill({ json: [] }));
    await page.goto("/#/prices");
    await expect(page.getByTestId("price-OLD0513")).toHaveCount(0);
    await page.getByTestId("show-closed").click();
    await expect(page.getByTestId("filters-summary")).toHaveText("7 of 7 instruments + 1 closed");
    const row = page.getByTestId("price-OLD0513");
    await expect(row).toHaveClass(/closed/);
    await expect(row.getByTestId("closed-flag")).toHaveText("closed 2013-05-31");
    await expect(row.locator("td").nth(4)).not.toContainText("stale");
    await expect(row.locator("td").nth(5)).toHaveText(/^[-−]50\s*%$/);
    const codes = await page
      .getByTestId("prices-table")
      .locator("tbody tr")
      .evaluateAll((rows) => rows.map((r) => r.getAttribute("data-testid")));
    expect(codes.at(-1)).toBe("price-OLD0513"); // after the held ones
    await expect(page.getByTestId("prices-date")).not.toContainText("2013"); // "as of" the held ones

    // The ranges count back from a month after the last trade; ALL from a month before the first.
    await row.click();
    await expect.poll(() => pricesAsked?.searchParams.get("from")).toBe("2012-07-01");
    expect(pricesAsked?.searchParams.get("to")).toBe("2013-07-01");
    await page.getByTestId("price-range").getByRole("button", { name: "ALL" }).click();
    await expect.poll(() => pricesAsked?.searchParams.get("from")).toBe("2012-01-30");
  });
});

test.describe("sticky filters and header (Holdings, Prices)", () => {
  // The table may scroll sideways (a phone, a narrow window): a copy of its header floats under the filters instead.
  for (const [view, id] of [
    ["holdings", "holdings-by-account"],
    ["prices", "prices-table"],
  ] as const)
    for (const width of [1280, 390])
      test(`${view} at ${width} px: scrolled down, the filters stay at the top and the header right under them, its columns over the table's`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 420 });
        await page.goto(`/#/${view}`);
        await expect(page.getByTestId(id).locator("tbody tr").nth(3)).toBeVisible();
        // Room to scroll whatever the sample's rows: 7 prices barely outgrow a 420 px window (the menu doesn't make
        // the page taller: it scrolls in its own column). Next to the table: its floating header sticks within the
        // table's box, the filters within the view's (which holds it).
        await page.getByTestId(`${id}-head`).evaluate((head) => {
          const room = document.createElement("div");
          room.style.height = "1000px";
          head.parentElement!.append(room);
          window.scrollTo(0, 400);
        });
        const tools = (await page.getByTestId(`${view}-toolbar`).boundingBox())!;
        const top = width < 720 ? (await page.locator(".sidebar").boundingBox())!.height : 0;
        expect(Math.abs(tools.y - top)).toBeLessThan(3);
        if (width < 720) expect(tools.height).toBeLessThan(100); // the search and a "Filters" button, not every dropdown
        const head = page.getByTestId(`${id}-head`);
        expect(Math.abs((await head.boundingBox())!.y - (tools.y + tools.height))).toBeLessThan(3);
        // Scrolled sideways: the header follows the table.
        await page.getByTestId(id).evaluate((t) => (t.parentElement!.scrollLeft = 150));
        const xs = (sel: string) =>
          page.locator(sel).evaluateAll((ths) => ths.map((th) => Math.round(th.getBoundingClientRect().x)));
        // Both read on every try: the table's columns can still change width while data arrives.
        await expect
          .poll(async () => {
            const [floating, table] = [
              await xs(`[data-testid=${id}-head] th`),
              await xs(`[data-testid=${id}] thead th`),
            ];
            return floating.join() === table.join() ? "aligned" : `header ${floating} vs table ${table}`;
          })
          .toBe("aligned");
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      });
});

test.describe("sorting by a column", () => {
  test("prices: a header click sorts, again reverses, a third goes back; kept in the URL; empty values last", async ({
    page,
  }) => {
    await page.goto("/#/prices");
    const codes = () => page.getByTestId("prices-table").locator("tbody tr td:first-child strong").allTextContents();
    const byCode = ["DE0001102523", "DS0432", "EDO0935", "IZ0836", "KRU0827", "SAMPLE-APARTMENT", "SPXS"];
    await expect(page.getByTestId("prices-table").locator("tbody tr")).toHaveCount(7);
    expect(await codes()).toEqual(byCode);

    await page.getByTestId("sort-instrument").click();
    await expect(page).toHaveURL(/#\/prices\?sort=instrument$/);
    await expect(page.getByTestId("prices-table").getByRole("columnheader", { name: /Instrument/ })).toHaveAttribute(
      "aria-sort",
      "ascending",
    );
    expect(await codes()).toEqual(byCode);

    await page.getByTestId("sort-instrument").click();
    await expect(page).toHaveURL(/#\/prices\?sort=-instrument$/);
    await expect.poll(codes).toEqual([...byCode].reverse());

    await page.getByTestId("sort-instrument").click();
    await expect(page).toHaveURL(/#\/prices$/);
    await expect.poll(codes).toEqual(byCode);

    // "1 year" starts with the highest; instruments without a year of history come last either way.
    await page.getByTestId("sort-change").click();
    await expect(page).toHaveURL(/#\/prices\?sort=-change$/);
    const changes = await page.getByTestId("prices-table").locator("tbody tr td:nth-child(6)").allTextContents();
    // A change reads "+1,23%"; "–" (none) and a retail bond's "6,00% before" (its rate, not a change) have no value.
    const values = changes.map((t) =>
      /^[+−-]?[\d\s]+,\d+\s%$/.test(t.trim())
        ? Number(
            t
              .replace(/[^\d,−-]/g, "")
              .replace(",", ".")
              .replace("−", "-"),
          )
        : null,
    );
    const known = values.filter((v): v is number => v !== null);
    expect(known).toEqual([...known].sort((a, b) => b - a));
    expect(values.slice(known.length).every((v) => v === null)).toBe(true);

    // The sort survives a reload and a filter.
    await page.goto("/#/prices?sort=-instrument&type=BOND_LISTED");
    await expect.poll(codes).toEqual(["IZ0836", "DS0432"]);
  });
});
