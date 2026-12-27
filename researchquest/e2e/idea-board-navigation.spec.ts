import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

const COMPANION = "Retrieval grounding reduces unsupported statements but does not remove them";
const ATTENTION = "Where a source sits in a long prompt changes whether a model uses it";
const card = (page: Page, title: string) =>
  page.getByRole("button", { name: `Open idea: ${title}`, exact: true });
const details = (page: Page) => page.getByRole("dialog", { name: "Idea Details" });

for (const [name, viewport] of [
  ["desktop", { width: 1280, height: 800 }],
  ["phone", { width: 390, height: 844 }],
] as const) {
  test.describe(name, () => {
    test.use({ viewport });

    test("the open idea has an address that survives Back and Forward", async ({ page, context }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await gotoDemoView(page, "/ideas");
      await card(page, COMPANION).focus();
      await page.keyboard.press("Enter");
      await expect(details(page)).toBeVisible();
      await expect(page).toHaveURL(/\/ideas\/[^/]+$/);
      const url = page.url();

      await page.goBack();
      await expect(details(page)).toHaveCount(0);
      await expect(page).toHaveURL(/\/ideas$/);
      await page.goForward();
      await expect(details(page).getByRole("heading", { name: COMPANION })).toBeVisible();

      await details(page).getByRole("button", { name: "Copy link to idea" }).click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(/\/ideas$/);
      await expect(card(page, COMPANION)).toBeFocused();
    });

    test("an idea link opens in a new session, and a missing one offers the board", async ({ page }) => {
      await gotoDemoView(page, "/ideas/demo-idea-none");
      await expect(page.getByRole("heading", { name: "Idea unavailable" })).toBeVisible();
      await page.getByRole("button", { name: "Back to ideas" }).click();
      await expect(page).toHaveURL(/\/ideas$/);

      await card(page, COMPANION).click();
      await expect(page).toHaveURL(/\/ideas\/[^/]+$/);
      const other = await page.context().browser()!.newContext({ viewport });
      await enableDemoMode(other);
      const link = await other.newPage();
      await link.goto(page.url());
      await expect(details(link).getByRole("heading", { name: COMPANION })).toBeVisible();
      await other.close();
    });

    test("Back from a note restores the search, sort and idea", async ({ page }) => {
      await gotoDemoView(page, "/ideas");
      await page.getByRole("textbox", { name: "Search ideas" }).fill("retrieval");
      await page.getByLabel("Sort ideas").selectOption("title_desc");
      await card(page, COMPANION).click();
      await details(page).getByRole("button", { name: "Create linked note" }).click();
      await expect(page).toHaveURL(/\/notes\/[^/]+$/);

      await page.goBack();
      await expect(details(page).getByRole("heading", { name: COMPANION })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("textbox", { name: "Search ideas" })).toHaveValue("retrieval");
      await expect(page.getByLabel("Sort ideas")).toHaveValue("title_desc");
      await expect(card(page, COMPANION)).toBeInViewport();
    });

    test("unsaved edits ask before closing, and survive Back", async ({ page }) => {
      await gotoDemoView(page, "/ideas");
      await card(page, ATTENTION).click();
      await details(page).getByRole("button", { name: "Edit idea" }).click();
      // Unchanged forms close directly.
      await page.keyboard.press("Escape");
      await expect(details(page)).toHaveCount(0);

      await card(page, ATTENTION).click();
      await details(page).getByRole("button", { name: "Edit idea" }).click();
      const title = details(page).getByLabel("Idea title", { exact: true });
      await title.fill("Typed but not saved");
      await page.keyboard.press("Escape");
      const ask = page.getByRole("alertdialog", { name: "Unsaved changes" });
      await ask.getByRole("button", { name: "Stay" }).click();
      await expect(title).toHaveValue("Typed but not saved");

      await page.goBack();
      await expect(details(page)).toHaveCount(0);
      await page.goForward();
      await expect(title).toHaveValue("Typed but not saved");

      await page.keyboard.press("Escape");
      await ask.getByRole("button", { name: "Discard" }).click();
      await expect(details(page)).toHaveCount(0);
      await expect(card(page, ATTENTION)).toBeVisible();

      await card(page, ATTENTION).click();
      await details(page).getByRole("button", { name: "Edit idea" }).click();
      await details(page).getByLabel("Idea title", { exact: true }).fill(`${ATTENTION} revised`);
      await page.keyboard.press("Escape");
      await ask.getByRole("button", { name: "Save and continue" }).click();
      await expect(details(page)).toHaveCount(0);
      await expect(card(page, `${ATTENTION} revised`)).toBeVisible();
    });
  });
}
