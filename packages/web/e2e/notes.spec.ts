// Notes.

import { expect, test } from "@playwright/test";

test.describe("notes view", () => {
  test("opens the first note when you come to Notes, and the one open last time when you come back", async ({
    page,
  }) => {
    const stamp = Date.now();
    const ids: string[] = [];
    await page.goto("/#/notes");
    for (const title of [`E2E older ${stamp}`, `E2E newer ${stamp}`]) {
      await page.getByTestId("note-new").click();
      await page.getByTestId("note-title-input").fill(title);
      await page.getByTestId("note-body-input").fill("text");
      await page.getByTestId("note-save").click();
      await expect(page.getByTestId("note-title")).toHaveText(title);
      ids.push(new URL(page.url()).hash.match(/note=([a-f0-9]+)/)![1]!);
    }
    const [older, newer] = ids as [string, string];

    // A fresh page: nothing remembered, so the first note (the last changed) opens
    await page.goto("/#/");
    await page.reload();
    await page.getByTestId("nav-notes").click();
    await expect(page).toHaveURL(new RegExp(`#/notes\\?note=${newer}$`));
    await expect(page.getByTestId("note-title")).toHaveText(`E2E newer ${stamp}`);

    // Another view and back: the note open when leaving
    await page
      .getByTestId("note-item")
      .filter({ hasText: `E2E older ${stamp}` })
      .click();
    await page.getByTestId("nav-holdings").click();
    await page.getByTestId("nav-notes").click();
    await expect(page).toHaveURL(new RegExp(`#/notes\\?note=${older}$`));
    await expect(page.getByTestId("note-title")).toHaveText(`E2E older ${stamp}`);

    for (const id of [older, newer]) {
      await page.goto(`/#/notes?note=${id}`);
      await page.getByTestId("note-delete").click();
      await page.getByTestId("note-delete-confirm").click();
      await expect(page).toHaveURL(/#\/notes$/);
    }
  });

  test("writes a note in Markdown with a live preview, shows it rendered, edits and deletes it", async ({ page }) => {
    const title = `E2E note ${Date.now()}`;
    await page.goto("/#/notes");
    await expect(page.getByTestId("nav-notes")).toHaveAttribute("aria-current", "page");
    await page.getByTestId("note-new").click();
    await expect(page).toHaveURL(/#\/notes\?note=new$/);
    await page.getByTestId("note-title-input").fill(title);
    await page
      .getByTestId("note-body-input")
      .fill(
        "## Checklist\n\n- **bold** item\n- [x] done\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n<script>window.hacked = 1</script>",
      );
    await expect(page.getByLabel("Preview").getByRole("heading", { name: "Checklist" })).toBeVisible();
    await page.getByTestId("note-save").click();

    await expect(page).toHaveURL(/#\/notes\?note=[a-f0-9]+$/);
    await expect(page.getByTestId("note-title")).toHaveText(title);
    const rendered = page.getByTestId("note-rendered");
    await expect(rendered.getByRole("heading", { name: "Checklist", level: 2 })).toBeVisible();
    await expect(rendered.locator("strong")).toHaveText("bold");
    await expect(rendered.locator("table td")).toHaveText(["1", "2"]);
    await expect(rendered.locator('input[type="checkbox"]')).toBeChecked();
    expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined(); // raw HTML isn't run
    await expect(page.getByTestId("note-item").filter({ hasText: title })).toHaveAttribute("aria-current", "page");

    await page.getByTestId("note-edit").click();
    await page.getByTestId("note-body-input").fill("Just *text* now");
    await page.getByTestId("note-save").click();
    await expect(page.getByTestId("note-body-input")).toBeHidden(); // saved: the editor (with its own preview) closed
    await expect(page.getByTestId("note-rendered")).toHaveText("Just text now"); // the saved text at once, not the old one
    await expect(page.getByTestId("note-rendered").locator("em")).toHaveText("text");
    await page.reload();
    await expect(page.getByTestId("note-rendered")).toHaveText("Just text now");

    await page.getByTestId("note-delete").click();
    await page.getByTestId("note-delete-confirm").click();
    await expect(page).toHaveURL(/#\/notes$/);
    await expect(page.getByTestId("note-item").filter({ hasText: title })).toHaveCount(0);
  });
});
