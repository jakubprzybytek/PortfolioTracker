// Transactions: the list and the form.

import { expect, test } from "@playwright/test";

test.describe("transactions view", () => {
  test("lists all transactions, newest first", async ({ page }) => {
    await page.goto("/#/transactions");
    const rows = page.getByTestId("transaction-row");
    await expect(rows).toHaveCount(30);
    const dates = await rows.locator("td:first-child").allTextContents();
    expect(dates).toEqual([...dates].sort().reverse());
    await expect(rows.first()).toContainText("2026-09-30");
    await expect(page.getByTestId("filters-summary")).toHaveText("30 of 30 transactions");
  });

  test("rows of one date share a background; the next date has the other one", async ({ page }) => {
    await page.goto("/#/transactions");
    const rows = page.getByTestId("transaction-row");
    await expect(rows).toHaveCount(30);
    const list = await rows.evaluateAll((trs) =>
      trs.map((tr) => ({ date: tr.querySelector("td")!.textContent, band: tr.className.match(/band-(a|b)/)?.[1] })),
    );
    expect(list[0]!.band).toBe("a");
    for (let i = 1; i < list.length; i++) {
      const same = list[i]!.date === list[i - 1]!.date;
      expect(list[i]!.band === list[i - 1]!.band, `${list[i]!.date} after ${list[i - 1]!.date}`).toBe(same);
    }
    const colors = await rows.evaluateAll((trs) =>
      trs.slice(0, 2).map((tr) => getComputedStyle(tr.querySelector("td")!).backgroundColor),
    );
    expect(colors[0]).not.toBe(colors[1]); // different dates (2026-09-30, 2026-06-01): visibly different
  });

  test("on a phone, a list of two-line rows instead of the table; a row opens the form", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/transactions");
    await expect(page.getByTestId("transactions-table")).toHaveCount(0);
    const rows = page.getByTestId("transactions-list").getByTestId("transaction-row");
    await expect(rows).toHaveCount(30);
    // A buy: date, type and account, the amount; then the instrument, quantity × price.
    const buy = rows.filter({ hasText: "2025-02-05" });
    await expect(buy).toContainText("Buy · broker");
    await expect(buy.getByTestId("tx-amount-cell")).toHaveText(/-15\s?900,00\s*zł/);
    await expect(buy).toContainText("DS0432");
    await expect(buy).toContainText("20 × 79,5");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390); // nothing sideways
    await buy.click();
    await expect(page.getByTestId("tx-form")).toBeVisible();
    await expect(page.getByTestId("tx-date")).toHaveValue("2025-02-05");
    await page.keyboard.press("Escape");

    // Filters: the search and a "Filters" button on one line; the dropdowns fold out below (two a row, the instrument
    // on its own); "Clear" by the count only while something is set.
    const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
    const [search, toggle] = [await box("filter-text"), await box("filters-toggle")];
    expect(Math.abs(search.y + search.height / 2 - (toggle.y + toggle.height / 2))).toBeLessThan(3);
    await expect(page.getByTestId("filter-account")).toHaveCount(0);
    await page.getByTestId("filters-toggle").click();
    const [acc, txType, type, instr] = [
      await box("filter-account"),
      await box("filter-tx-type"),
      await box("filter-type"),
      await box("filter-instrument"),
    ];
    expect(Math.abs(acc.y - txType.y)).toBeLessThan(2);
    expect(type.y).toBeGreaterThan(acc.y + acc.height);
    expect(instr.y).toBeGreaterThan(type.y + type.height - 1);
    expect(instr.width).toBeGreaterThan(300);
    await expect(page.getByTestId("filters-reset")).toHaveCount(0);
    await page.getByTestId("filter-account").selectOption("ike");
    await expect(page.getByTestId("filters-reset")).toHaveText("Clear");
    await page.getByTestId("filters-toggle").click(); // folded again: the button says how many are set
    await expect(page.getByTestId("filters-panel")).toHaveCount(0);
    await expect(page.getByTestId("filters-toggle")).toHaveText("Filters · 1");
    expect((await box("filters-reset")).y).toBeGreaterThan(search.y + search.height); // on the count's line
    await page.getByTestId("filters-reset").click();
    await expect(rows).toHaveCount(30);
    await expect(page.getByTestId("filters-reset")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    // Scrolled: the filters stay under the top bar; month rows in the list too.
    await expect(page.getByTestId("transactions-list").getByTestId("month-row").first()).toHaveText(
      /^September 2026\s*1$/,
    );
    await page.evaluate(() => window.scrollTo(0, 1500));
    const bar = (await page.locator(".sidebar").boundingBox())!;
    const tools = (await box("tx-toolbar"))!;
    expect(Math.abs(tools.y - (bar.y + bar.height))).toBeLessThan(3);
    expect(tools.height).toBeLessThan(100); // two short lines, not the whole set of dropdowns
  });

  test("a long history is drawn 200 rows at a time, the next ones as you scroll to the end", async ({ page }) => {
    // Made up: 450 deposits, a day apart, in two accounts.
    const long = Array.from({ length: 450 }, (_, i) => {
      const d = new Date(Date.UTC(2020, 0, 1) + (449 - i) * 864e5).toISOString().slice(0, 10);
      return {
        id: `long-${i}`,
        date: d,
        account: i % 2 ? "long-a" : "long-b",
        type: "DEPOSIT",
        amount: 100 + i,
        currency: "PLN",
        source: "e2e",
      };
    });
    await page.route("**/transactions", (route) =>
      route.request().method() === "GET" ? route.fulfill({ json: long }) : route.continue(),
    );
    await page.goto("/#/transactions");
    const rows = page.getByTestId("transaction-row");
    await expect(rows).toHaveCount(200);
    await expect(page.getByTestId("filters-summary")).toHaveText("450 of 450 transactions");
    await expect(page.getByTestId("transactions-more")).toHaveText("250 more…");
    await page.getByTestId("transactions-more").scrollIntoViewIfNeeded();
    await expect(rows).toHaveCount(400);
    await page.getByTestId("transactions-more").scrollIntoViewIfNeeded();
    await expect(rows).toHaveCount(450);
    await expect(page.getByTestId("transactions-more")).toHaveCount(0);
    // A filter starts from the first rows again (seen from the top of the page).
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByTestId("filter-account").selectOption("long-a");
    await expect(page.getByTestId("filters-summary")).toHaveText("225 of 450 transactions");
    await expect(rows).toHaveCount(200);
    await expect(page.getByTestId("transactions-more")).toHaveText("25 more…");
  });

  test("filters by instrument, account and asset type, and keeps filters in the URL", async ({ page }) => {
    await page.goto("/#/transactions");
    const rows = page.getByTestId("transaction-row");
    await expect(rows).toHaveCount(30);
    // Account first, the search last.
    expect(
      await page
        .locator(".filters select, .filters input")
        .evaluateAll((ss) => ss.map((s) => s.getAttribute("data-testid"))),
    ).toEqual(["filter-account", "filter-tx-type", "filter-instrument", "filter-type", "filter-text"]);

    await page.getByTestId("filter-instrument").selectOption({ label: "DS0432" });
    await expect(rows).toHaveCount(4); // broker: buy + 2 coupons, ike: buy
    await page.getByTestId("filter-account").selectOption("ike");
    await expect(rows).toHaveCount(1);
    await expect(page).toHaveURL(/instrument=PL0000113783/);
    await expect(page).toHaveURL(/account=ike/);

    await page.reload();
    await expect(rows).toHaveCount(1);

    await page.getByTestId("filters-reset").click();
    await expect(rows).toHaveCount(30);
    await page.getByTestId("filter-type").selectOption({ label: "Cash" });
    await expect(rows).toHaveCount(13); // the 9 deposits, the closed account's interest and withdrawal, eur's 2 exchanges
    await expect(rows.first()).toContainText("Deposit");
    // A currency exchange shows both sides
    await page.getByTestId("filter-account").selectOption("eur");
    const exchange = rows.filter({ hasText: "Currency exchange" }).filter({ hasText: "2025-11-03" });
    await expect(exchange.getByTestId("tx-amount-cell")).toHaveText(/^-4\s?300,00\s*zł\s*→\s*1\s?000,00 EUR$/);
  });

  test("filters by transaction type and free text (instrument, ISIN, account, type, note), kept in the URL", async ({
    page,
  }) => {
    await page.goto("/#/transactions");
    const rows = page.getByTestId("transaction-row");
    await expect(rows).toHaveCount(30);
    await page.getByTestId("filter-tx-type").selectOption({ label: "Buy" });
    await expect(rows).toHaveCount(10);
    await expect(page).toHaveURL(/tx=BUY/);
    await page.getByTestId("filter-tx-type").selectOption("");
    await page.getByTestId("filter-text").fill("ds0432"); // the code, any case
    await expect(rows).toHaveCount(4);
    await page.getByTestId("filter-tx-type").selectOption({ label: "Coupon" });
    await expect(rows).toHaveCount(2);
    await expect(page).toHaveURL(/q=ds0432/);
    await page.reload();
    await expect(rows).toHaveCount(2);
    await page.getByTestId("filters-reset").click();
    await page.getByTestId("filter-text").fill("broker's rate"); // a note
    await expect(rows).toHaveCount(2);
    await page.getByTestId("filter-text").fill("nothing like this");
    await expect(rows).toHaveCount(0);
    await expect(page.getByTestId("transactions-table")).toContainText("No transactions match the filters.");
  });

  test("a row per month; the filters and the header stay at the top while scrolling; tinted rows keep their divider", async ({
    page,
  }) => {
    await page.goto("/#/transactions");
    const rows = page.getByTestId("transaction-row");
    await expect(rows).toHaveCount(30);
    const months = page.getByTestId("transactions-table").getByTestId("month-row");
    await expect(months).toHaveCount(15);
    await expect(months.first()).toHaveText(/^September 2026\s*· 1$/);
    await expect(months.nth(2)).toHaveText(/^May 2026\s*· 3$/);
    // The month row comes right before its first transaction.
    const kinds = await page
      .locator("[data-testid=transactions-table] tbody tr")
      .evaluateAll((trs) => trs.slice(0, 4).map((tr) => tr.getAttribute("data-testid")));
    expect(kinds).toEqual(["month-row", "transaction-row", "month-row", "transaction-row"]);

    // A divider between rows of one date on the tint: not the colour of the tint itself.
    const band = page.locator("tr.band-b[data-testid=transaction-row] td").first();
    const [line, fill] = await band.evaluate((td) => [
      getComputedStyle(td).borderBottomColor,
      getComputedStyle(td).backgroundColor,
    ]);
    expect(line).not.toBe(fill);

    // Scrolled down: the filters at the top edge, the header right under them.
    await page.setViewportSize({ width: 1280, height: 500 });
    await page.evaluate(() => window.scrollTo(0, 1200));
    const tools = (await page.getByTestId("tx-toolbar").boundingBox())!;
    const head = (await page.locator("[data-testid=transactions-table] thead th").first().boundingBox())!;
    expect(Math.abs(tools.y)).toBeLessThan(2);
    expect(Math.abs(head.y - (tools.y + tools.height))).toBeLessThan(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280);
  });

  test("a wide screen gets a wider list; a narrower one drops the least needed columns, then becomes a list, instead of scrolling sideways", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1900, height: 900 });
    await page.goto("/#/transactions");
    await expect(page.getByTestId("transaction-row")).toHaveCount(30);
    expect((await page.getByTestId("transactions-table").boundingBox())!.width).toBeGreaterThan(1450);
    await expect(page.locator("thead th.col-asset")).toBeVisible();
    // Never wider than its box (it would be cut: the box doesn't scroll, so the header can stick).
    for (const width of [1900, 1440, 1280, 1160]) {
      await page.setViewportSize({ width, height: 900 });
      const fits = await page
        .getByTestId("transactions-table")
        .evaluate((t) => t.offsetWidth <= t.parentElement!.clientWidth + 1);
      expect(fits, `at ${width} px`).toBe(true);
    }
    await page.setViewportSize({ width: 1200, height: 900 });
    await expect(page.locator("thead th.col-asset")).toBeHidden();
    await expect(page.locator("thead th.col-note")).toBeHidden();
    // Narrower still: the list of two-line rows, as on a phone (the filters stay as on a computer).
    await page.setViewportSize({ width: 1000, height: 900 });
    await expect(page.getByTestId("transactions-table")).toHaveCount(0);
    await expect(page.getByTestId("transactions-list").getByTestId("transaction-row")).toHaveCount(30);
    await expect(page.getByTestId("filter-account")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1000);
  });
});

test.describe("adding transactions", () => {
  test("a write-off takes the instrument and the quantity, no amount", async ({ page }) => {
    await page.goto("/#/transactions");
    await page.getByTestId("tx-add").click();
    await page.getByTestId("tx-type").selectOption("WRITE_OFF");
    await expect(page.getByTestId("tx-instrument")).toBeVisible();
    await expect(page.getByTestId("tx-quantity")).toBeVisible();
    await expect(page.getByTestId("tx-amount")).toHaveCount(0);
    await expect(page.getByTestId("tx-price")).toHaveCount(0);
    await expect(page.getByTestId("tx-summary")).toContainText("No cash moves");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("tx-form")).toBeHidden();
  });

  test("the instrument list shows the account's own; tax paid takes the gross and keeps the net", async ({ page }) => {
    await page.goto("/#/transactions");
    await expect(page.getByTestId("transaction-row").first()).toBeVisible();
    await page.getByTestId("tx-add").click();
    await page.getByTestId("tx-type").selectOption("COUPON");
    await page.getByTestId("tx-account").selectOption("broker");
    const select = page.getByTestId("tx-instrument");
    // broker has had DS0432 and IZ0836, not the Kruk bond of "bonds".
    await expect(select.locator("option", { hasText: "DS0432" })).toBeAttached();
    await expect(select.locator('option[value="PLKRK0000713"]')).toHaveCount(0);
    await select.selectOption("__other__");
    await expect(select.locator('option[value="PLKRK0000713"]')).toHaveCount(1);
    await expect(select.locator('option[value="__other__"]')).toHaveCount(0);
    await expect(select.locator('option[value="__new__"]')).toHaveCount(1);

    await page.getByTestId("tx-amount").fill("100");
    await page.getByTestId("tx-tax").fill("19");
    await expect(page.getByTestId("tx-summary")).toContainText("81,00 zł");
    await expect(page.getByTestId("tx-summary")).toContainText("100,00 gross − 19,00 tax");
    await page.keyboard.press("Escape");
  });

  test("a listed bond's buy suggests the clean value plus accrued interest to settlement, and checks a typed amount", async ({
    page,
  }) => {
    await page.goto("/#/transactions");
    await expect(page.getByTestId("transaction-row").first()).toBeVisible();
    await page.getByTestId("tx-add").click();
    await page.getByTestId("tx-date").fill("2026-11-16");
    await page.getByTestId("tx-account").selectOption("broker");
    await page.getByTestId("tx-instrument").selectOption("PL0000113783");
    await page.getByTestId("tx-quantity").fill("18");
    await page.getByTestId("tx-price").fill("81,47");
    // A broker's note: 18 × (814,70 + 9,92 accrued to the settlement on 18 Nov) = 14 843,16.
    await expect(page.getByTestId("tx-amount")).toHaveValue("14843,16");
    const hint = page.getByTestId("tx-accrued-hint");
    await expect(hint).toContainText("accrued interest 9,92 a bond to the settlement on 2026-11-18");
    await page.getByTestId("tx-amount").fill("14664,60"); // the clean value only
    await expect(hint).toContainText("Implies 0,00 accrued interest a bond; the app calculates 9,92");
    await page.keyboard.press("Escape");
  });

  test("the instrument list waits for the account's transactions instead of showing every instrument first", async ({
    page,
  }) => {
    // Hold back the transactions (which instruments the account has had) until released.
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    await page.route(
      (url) => url.pathname.endsWith("/transactions"),
      async (route) => {
        await held;
        await route.continue();
      },
    );
    await page.goto("/#/holdings");
    await page.getByTestId("tx-add").click();
    await page.getByTestId("tx-account").selectOption("broker");
    const select = page.getByTestId("tx-instrument");
    await expect(select).toBeDisabled();
    await expect(select.locator("option").first()).toHaveText("Loading…");
    release();
    await expect(select).toBeEnabled();
    await expect(select.locator('option[value="PLKRK0000713"]')).toHaveCount(0); // broker's own only
    await expect(select.locator("option", { hasText: "DS0432" })).toBeAttached();
    await page.keyboard.press("Escape");
  });

  test("on a phone the instrument is chosen in a sheet: only the account's own, 'Other instrument…' for the rest, a search, Escape closes the sheet only", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/transactions");
    await page.getByTestId("tx-add").click();
    await page.getByTestId("tx-add-type-COUPON").click(); // "+" opens the sheet of types
    await expect(page.getByTestId("tx-type")).toHaveValue("COUPON");
    await page.getByTestId("tx-account").selectOption("broker");
    await expect(page.getByTestId("tx-instrument")).toHaveCount(0); // no native dropdown
    const trigger = page.getByTestId("tx-instrument-picker");
    await expect(trigger).toBeEnabled();
    await expect(trigger).toHaveText(/Choose/);
    await trigger.click();
    const sheet = page.getByTestId("instrument-sheet");
    await expect(sheet).toBeVisible();
    // Only broker's own (DS0432, IZ0836), not the Kruk bond of "bonds".
    await expect(sheet.locator("legend").first()).toHaveText("In broker");
    await expect(sheet.getByTestId("instrument-option")).toHaveCount(2);
    await expect(sheet.getByTestId("instrument-option").filter({ hasText: "DS0432" })).toHaveCount(1);
    await expect(sheet.locator('[data-isin="PLKRK0000713"]')).toHaveCount(0);
    await expect(sheet.getByTestId("instrument-new")).toBeVisible();
    // Every row is one line of code and one of name, however long the name.
    const heights = await sheet
      .getByTestId("instrument-option")
      .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    expect(new Set(heights).size).toBe(1);
    // Search: code, name or ISIN, accents ignored; within the account's own.
    await page.getByTestId("instrument-search").fill("kru0827");
    await expect(sheet.getByTestId("instrument-empty")).toContainText("in broker");
    // "Other instrument…": every one, the sheet stays open, the search kept.
    await sheet.getByTestId("instrument-other").click();
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('[data-isin="PLKRK0000713"]')).toHaveCount(1);
    await expect(sheet.getByTestId("instrument-other")).toHaveCount(0);
    await page.getByTestId("instrument-search").fill("ds0432");
    await expect(sheet.getByTestId("instrument-option")).toHaveCount(1);
    // Escape closes the sheet, not the form.
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(page.getByTestId("tx-form")).toBeVisible();
    // Choosing one closes the sheet and shows it in the field.
    await trigger.click();
    await sheet.getByTestId("instrument-option").filter({ hasText: "DS0432" }).click();
    await expect(sheet).toBeHidden();
    await expect(trigger).toContainText("DS0432");
    await expect(page.locator("small.one-line")).toContainText("· PLN"); // the info line: type · ISIN · currency
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("tx-form")).toBeHidden();
  });

  test("tax paid is saved with the transaction: the net as the amount, the tax in the note column, gross and tax again on edit", async ({
    page,
  }) => {
    // Dated far ahead in its own account, as the other saving tests.
    await page.goto("/#/transactions");
    await expect(page.getByTestId("transaction-row").first()).toBeVisible();
    await page.getByTestId("tx-add").click();
    await page.getByTestId("tx-date").fill("2099-04-05");
    await page.getByTestId("tx-type").selectOption("COUPON");
    await page.getByTestId("tx-account").selectOption("__new_account__");
    await page.getByTestId("tx-new-account").fill("e2e-tax");
    // A new account has had no instruments: none listed, only "Choose…", "Other instrument…" and "New instrument…".
    const select = page.getByTestId("tx-instrument");
    await expect(select.locator("option")).toHaveCount(3);
    await select.selectOption("__other__");
    await select.selectOption("PLKRK0000713");
    await page.getByTestId("tx-amount").fill("100");
    await page.getByTestId("tx-tax").fill("19");
    await page.getByTestId("tx-note").fill("E2E coupon");
    await page.getByTestId("tx-save").click();
    await expect(page.getByTestId("tx-toast")).toContainText("Transaction added.");

    const row = page.locator('tr[data-testid="transaction-row"]').filter({ hasText: "e2e-tax" });
    await expect(row).toHaveCount(1);
    await expect(row.getByTestId("tx-amount-cell")).toHaveText(/81,00\s*zł/);
    await expect(row.getByTestId("tx-note-cell")).toHaveText(/^E2E coupon · Tax paid: 19,00\s*zł$/);

    await row.click();
    await expect(page.getByTestId("tx-amount")).toHaveValue("100");
    await expect(page.getByTestId("tx-tax")).toHaveValue("19");
    await expect(page.getByTestId("tx-note")).toHaveValue("E2E coupon");
    await page.getByTestId("tx-tax").fill("20");
    await page.getByTestId("tx-save").click();
    await expect(page.getByTestId("tx-toast")).toContainText("Transaction updated.");
    await expect(row.getByTestId("tx-amount-cell")).toHaveText(/80,00\s*zł/);
    await expect(row.getByTestId("tx-note-cell")).toHaveText(/Tax paid: 20,00\s*zł$/);

    await row.click();
    await page.getByTestId("tx-delete").click();
    await page.getByTestId("tx-delete-confirm").click();
    await expect(row).toHaveCount(0);
  });

  test("Add transaction's ▾ lists every type, grouped; a type opens the form with it chosen", async ({ page }) => {
    await page.goto("/#/transactions");
    await page.getByTestId("tx-add-menu").click();
    const menu = page.getByTestId("tx-type-menu");
    await expect(menu).toBeVisible();
    expect(await menu.getByRole("group").evaluateAll((gs) => gs.map((g) => g.getAttribute("aria-label")))).toEqual([
      "Trades",
      "Income",
      "Cash",
      "Costs",
      "Corporate events",
    ]);
    await expect(menu.getByRole("menuitem")).toHaveCount(13);
    await page.getByTestId("tx-add-type-DIVIDEND").click();
    await expect(menu).toHaveCount(0);
    await expect(page.getByTestId("tx-type")).toHaveValue("DIVIDEND");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("tx-form")).toBeHidden();

    // The keyboard: the first type has the focus, arrows move, Enter picks; Escape closes the menu only
    await page.getByTestId("tx-add-menu").click();
    await expect(page.getByTestId("tx-add-type-BUY")).toBeFocused();
    await page.keyboard.press("ArrowUp"); // wraps to the last
    await expect(page.getByTestId("tx-add-type-WRITE_OFF")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(page.getByTestId("tx-add-menu")).toBeFocused();
    await expect(page.getByTestId("tx-form")).toHaveCount(0);
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("tx-type")).toHaveValue("SELL");
    await page.keyboard.press("Escape");

    // A click outside closes it; the main part still opens a buy
    await page.getByTestId("tx-add-menu").click();
    await page.locator("main").click({ position: { x: 5, y: 5 } });
    await expect(menu).toHaveCount(0);
    await page.getByTestId("tx-add").click();
    await expect(page.getByTestId("tx-type")).toHaveValue("BUY");
    await page.keyboard.press("Escape");
  });

  test("on a phone '+' opens a sheet of types; a type opens the form with it chosen, Escape or a tap outside closes it", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#/transactions");
    await expect(page.getByTestId("tx-add-menu")).toHaveCount(0);
    await page.getByTestId("tx-add").click();
    const sheet = page.getByTestId("tx-type-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet.locator("button.type-tile")).toHaveCount(13);
    // Fits the screen: the last type visible without scrolling
    await expect(page.getByTestId("tx-add-type-WRITE_OFF")).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await page.getByTestId("tx-add").click();
    await page.mouse.click(195, 20); // the backdrop above the sheet
    await expect(sheet).toHaveCount(0);
    await page.getByTestId("tx-add").click();
    await page.getByTestId("tx-add-type-DEPOSIT").click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByTestId("tx-type")).toHaveValue("DEPOSIT");
    await page.keyboard.press("Escape");
  });

  test("the form groups the types and offers only accounts in use (a closed one when editing its transaction)", async ({
    page,
  }) => {
    await page.goto("/#/transactions");
    await expect(page.getByTestId("transaction-row").first()).toBeVisible();
    await page.getByTestId("tx-add").click();
    const type = page.getByTestId("tx-type");
    expect(await type.locator("optgroup").evaluateAll((gs) => gs.map((g) => g.getAttribute("label")))).toEqual([
      "Trades",
      "Income",
      "Cash",
      "Costs",
      "Corporate events",
    ]);
    await expect(type.locator("option").first()).toHaveText("Buy");
    await expect(type.locator("option")).toHaveCount(13);
    const account = page.getByTestId("tx-account");
    await expect(account.locator("option", { hasText: "broker" })).toHaveCount(1);
    await expect(account.locator('option[value="closed"]')).toHaveCount(0);
    await page.keyboard.press("Escape");

    await page.getByTestId("transaction-row").filter({ hasText: "2025-07-01" }).filter({ hasText: "closed" }).click();
    await expect(account).toHaveValue("closed");
    await expect(account.locator('option[value="closed"]')).toHaveCount(1);
    await page.keyboard.press("Escape");
  });

  test("editing shows the transaction's account while the accounts are still loading", async ({ page }) => {
    await page.goto("/#/transactions");
    const row = page.getByTestId("transaction-row").filter({ hasText: "2025-02-05" }).filter({ hasText: "broker" });
    await expect(row).toHaveCount(1);
    // A fresh page: /accounts answers late (as with a long history).
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/accounts", async (route) => {
      await held;
      await route.continue();
    });
    await page.reload();
    await row.click();
    const select = page.getByTestId("tx-account");
    await expect(select).toHaveValue("broker");
    await expect(select.locator("option:checked")).toHaveText("broker"); // not "New account…"
    release();
    await expect(select.locator("option")).not.toHaveCount(2);
    await expect(select.locator("option:checked")).toHaveText("broker");
    await page.keyboard.press("Escape");
  });

  test("adds, edits and deletes a transaction from the form", async ({ page }) => {
    // Dated far ahead in its own account, so no valuation day (and no other test) sees it meanwhile.
    await page.goto("/#/transactions");
    await expect(page.getByTestId("transaction-row").first()).toBeVisible();
    await page.getByTestId("tx-add").click();
    const form = page.getByTestId("tx-form");
    await expect(form).toBeVisible();
    await page.getByTestId("tx-date").fill("2099-03-04");
    await page.getByTestId("tx-type").selectOption("DEPOSIT");
    await page.getByTestId("tx-account").selectOption("__new_account__");
    await page.getByTestId("tx-new-account").fill("e2e-test");
    await page.getByTestId("tx-amount").fill("250");
    await expect(page.getByTestId("tx-summary")).toContainText("Cash in e2e-test: 250,00 zł");
    // A long note on two lines: the field takes several lines.
    const note =
      "E2E test\nA second line, long enough to wrap in the table if it were shown in full: it isn't, only its start.";
    await expect(page.getByTestId("tx-note")).toHaveJSProperty("tagName", "TEXTAREA");
    await page.getByTestId("tx-note").fill(note);
    await page.getByTestId("tx-save").click();
    await expect(form).toBeHidden();
    await expect(page.getByTestId("tx-toast")).toContainText("Transaction added.");
    const row = page.locator('tr[data-testid="transaction-row"]').filter({ hasText: "e2e-test" });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("2099-03-04");
    await expect(row).toContainText("250,00 zł");
    // The note: one line, cut short; all of it on hover.
    const noteCell = row.getByTestId("tx-note-cell");
    await expect(noteCell).toHaveAttribute("title", note);
    const dateCell = (await row.locator("td").first().boundingBox())!;
    expect((await noteCell.boundingBox())!.height).toBeLessThanOrEqual(dateCell.height + 1);
    expect(await noteCell.evaluate((td) => td.scrollWidth > td.clientWidth)).toBe(true);

    // Edit: the form opens with its values; a new amount replaces the old.
    await row.click();
    await expect(page.getByTestId("tx-amount")).toHaveValue("250");
    await expect(page.getByTestId("tx-note")).toHaveValue(note);
    await page.getByTestId("tx-amount").fill("300");
    await page.getByTestId("tx-save").click();
    await expect(page.getByTestId("tx-toast")).toContainText("Transaction updated.");
    await expect(row).toContainText("300,00 zł");

    // Delete, after confirming.
    await row.click();
    await page.getByTestId("tx-delete").click();
    await page.getByTestId("tx-delete-confirm").click();
    await expect(page.getByTestId("tx-toast")).toContainText("Transaction deleted.");
    await expect(row).toHaveCount(0);
  });

  test("a retail bond buy has 'Interest from': it follows the date until set, and editing the row keeps it", async ({
    page,
  }) => {
    // Dated far ahead in its own account, as above.
    await page.goto("/#/transactions");
    await expect(page.getByTestId("transaction-row").first()).toBeVisible();
    await page.getByTestId("tx-add").click();
    await page.getByTestId("tx-type").selectOption("BUY");
    await page.getByTestId("tx-account").selectOption("ike"); // has had DS0432 and EDO0935 (the list shows the account's own)
    await page
      .getByTestId("tx-instrument")
      .selectOption({ label: "DS0432 · Obligacje skarbowe DS0432 (stałe 1,75 %)" });
    await expect(page.getByTestId("tx-interest-from")).toHaveCount(0); // a listed bond: its coupon periods decide
    await page.getByTestId("tx-instrument").selectOption("PL0000118402"); // EDO0935
    const from = page.getByTestId("tx-interest-from");
    await page.getByTestId("tx-date").fill("2099-03-15");
    await expect(from).toHaveValue("2099-03-15");
    await page.getByTestId("tx-date").fill("2099-03-14");
    await expect(from).toHaveValue("2099-03-14"); // follows the date
    await from.fill("2099-03-16");
    await page.getByTestId("tx-date").fill("2099-03-15");
    await expect(from).toHaveValue("2099-03-16"); // set by hand: stays
    await page.getByTestId("tx-account").selectOption("__new_account__");
    await page.getByTestId("tx-new-account").fill("e2e-interest");
    await page.getByTestId("tx-quantity").fill("5");
    await page.getByTestId("tx-save").click();
    await expect(page.getByTestId("tx-toast")).toContainText("Transaction added.");

    const row = page.locator('tr[data-testid="transaction-row"]').filter({ hasText: "e2e-interest" });
    await expect(row).toHaveCount(1);
    await expect(row.locator("td").first()).toHaveAttribute("title", "Interest from 2099-03-16");
    await expect(row.getByTestId("tx-interest-mark")).toBeVisible();

    // Editing only the note keeps the interest start (it used to be reset to the date).
    await row.click();
    await expect(page.getByTestId("tx-interest-from")).toHaveValue("2099-03-16");
    await page.getByTestId("tx-note").fill("E2E interest start");
    await page.getByTestId("tx-save").click();
    await expect(page.getByTestId("tx-toast")).toContainText("Transaction updated.");
    await expect(row.locator("td").first()).toHaveAttribute("title", "Interest from 2099-03-16");

    // Back to the date: no mark.
    await row.click();
    await page.getByTestId("tx-interest-from").fill("2099-03-15");
    await page.getByTestId("tx-save").click();
    await expect(page.getByTestId("tx-toast")).toContainText("Transaction updated.");
    await expect(row.getByTestId("tx-interest-mark")).toHaveCount(0);

    await row.click();
    await page.getByTestId("tx-delete").click();
    await page.getByTestId("tx-delete-confirm").click();
    await expect(row).toHaveCount(0);
  });

  test("suggests a bond buy's amount and finds a new treasury series by code; the server's objections show", async ({
    page,
  }) => {
    await page.goto("/#/transactions");
    await page.getByTestId("tx-add").click();
    await page.getByTestId("tx-date").fill("2026-11-16"); // accrued interest to the settlement on 18 Nov: 9,92 a bond
    await page.getByTestId("tx-type").selectOption("BUY");
    await page.getByTestId("tx-account").selectOption("ike"); // has had DS0432 and EDO0935 (the list shows the account's own)
    await page
      .getByTestId("tx-instrument")
      .selectOption({ label: "DS0432 · Obligacje skarbowe DS0432 (stałe 1,75 %)" });
    await page.getByTestId("tx-quantity").fill("10");
    await page.getByTestId("tx-price").fill("80,5");
    await expect(page.getByTestId("tx-amount")).toHaveValue("8149,2"); // 10 × (80.5% × 1000 + 9.92)
    await page.getByTestId("tx-fee").fill("16,10");
    await expect(page.getByTestId("tx-summary")).toContainText("8 165,30 zł");

    await page.getByTestId("tx-instrument").selectOption("__new__");
    await page.getByTestId("tx-new-code").fill("EDO1036");
    await page.getByTestId("tx-lookup").click();
    await expect(page.getByTestId("tx-new-instrument")).toContainText(
      "Obligacje skarbowe EDO1036 (emerytalne 10-letnie)",
    );
    // The series found (not saved yet) prices the buy as a tracked one would: a rollover at 99,90 a bond.
    await expect(page.getByTestId("tx-interest-from")).toBeVisible();
    await page.getByTestId("tx-quantity").fill("243");
    await page.getByTestId("tx-price").fill("99,9");
    await expect(page.getByTestId("tx-amount")).toHaveValue("24275,7");
    // An amount typed by hand gives way when the quantity or price changes again.
    await page.getByTestId("tx-amount").fill("24000");
    await page.getByTestId("tx-quantity").fill("10");
    await expect(page.getByTestId("tx-amount")).toHaveValue("999");

    // A redemption with its last interest: the principal, plus the interest less the tax (saved as a coupon).
    await page.getByTestId("tx-type").selectOption("REDEMPTION");
    await expect(page.getByTestId("info-redemption")).toBeVisible();
    await page.getByTestId("tx-quantity").fill("236");
    await page.getByTestId("tx-price").fill("100");
    await expect(page.getByTestId("tx-amount")).toHaveValue("23600");
    await page.getByTestId("tx-interest").fill("920,40");
    await page.getByTestId("tx-tax").fill("174,88");
    await expect(page.getByTestId("tx-summary")).toContainText("24 345,52 zł");
    await expect(page.getByTestId("tx-summary")).toContainText("23 600,00 principal + 920,40 interest − 174,88 tax");
    // An early redemption of a retail bond (a sale) takes its interest the same way; a listed bond's sale doesn't.
    await page.getByTestId("tx-type").selectOption("SELL");
    await expect(page.getByTestId("tx-interest")).toBeVisible();
    await expect(page.getByTestId("info-redemption")).toBeVisible();
    await page
      .getByTestId("tx-instrument")
      .selectOption({ label: "DS0432 · Obligacje skarbowe DS0432 (stałe 1,75 %)" });
    await expect(page.getByTestId("tx-interest")).toHaveCount(0);

    // Server-side check: a deposit with nothing in it.
    await page.getByTestId("tx-type").selectOption("DEPOSIT");
    await page.getByTestId("tx-amount").fill("0");
    await page.getByTestId("tx-amount").fill("");
    await page.getByTestId("tx-save").click();
    await expect(page.getByTestId("tx-error")).toHaveText("Enter the amount");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("tx-form")).toBeHidden();
  });
});

test.describe("adding transactions in other currencies", () => {
  test("in an account kept in EUR the form starts in EUR, a trade in its instrument's currency; an exchange shows both sides", async ({
    page,
  }) => {
    await page.goto("/#/transactions");
    await expect(page.getByTestId("transaction-row").first()).toBeVisible();
    await page.getByTestId("tx-add").click();
    await page.getByTestId("tx-account").selectOption("eur");
    await page.getByTestId("tx-type").selectOption("BUY");
    await page
      .getByTestId("tx-instrument")
      .selectOption({ label: "DE0001102523 · DE Govt 0.0 Nov15'27 (sample holding)" });
    await expect(page.getByTestId("tx-currency")).toHaveValue("EUR");
    await expect(page.getByTestId("tx-fx")).toHaveCount(0); // paid in the bond's own currency: no rate
    await page.getByTestId("tx-quantity").fill("2");
    await page.getByTestId("tx-price").fill("96");
    await expect(page.getByTestId("tx-amount")).toHaveValue("1920"); // 2 × 96% × 1000 EUR
    await expect(page.getByTestId("tx-summary")).toContainText("1 920,00 EUR");

    await page.getByTestId("tx-type").selectOption("EXCHANGE");
    await expect(page.getByTestId("tx-currency")).toHaveValue("EUR");
    await page.getByTestId("tx-amount").fill("100");
    await page.getByTestId("tx-to-currency").selectOption("USD");
    await page.getByTestId("tx-to-amount").fill("116");
    await expect(page.getByTestId("tx-summary")).toContainText("100,00 EUR");
    await expect(page.getByTestId("tx-summary")).toContainText("+116,00 USD");
    await page.getByTestId("tx-to-currency").selectOption("EUR");
    await page.getByTestId("tx-save").click();
    await expect(page.getByTestId("tx-error")).toHaveText("Choose two different currencies");
    await page.keyboard.press("Escape");
  });
});
