import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { ideaRow, openIdea, sortIdeas } from "./ideas";
import { chooseMore, inspector } from "./inspector";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

const COMPANION = "Retrieval makes a model invent less";
const ATTENTION = "Retrieving more passages makes an answer more accurate";

for (const [name, viewport] of [
  ["desktop", { width: 1280, height: 800 }],
  ["phone", { width: 390, height: 844 }],
] as const) {
  test.describe(name, () => {
    test.use({ viewport });

    test("the open idea has an address that survives Back and Forward", async ({ page, context }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await gotoDemoView(page, "/ideas");
      await ideaRow(page, COMPANION).focus();
      await page.keyboard.press("Enter");
      await expect(inspector(page)).toBeVisible();
      await expect(page).toHaveURL(/\/ideas\/[^/]+$/);
      const url = page.url();

      await page.goBack();
      await expect(inspector(page)).toHaveCount(0);
      await expect(page).toHaveURL(/\/ideas$/);
      await page.goForward();
      await expect(inspector(page).getByRole("heading", { name: COMPANION })).toBeVisible();

      await chooseMore(inspector(page), "Copy link");
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(/\/ideas$/);
      await expect(ideaRow(page, COMPANION)).toBeFocused();
    });

    test("an idea link opens in a new session, and a missing one offers the list", async ({ page }) => {
      await gotoDemoView(page, "/ideas/demo-idea-none");
      await expect(page.getByRole("heading", { name: "Idea unavailable" })).toBeVisible();
      await page.getByRole("button", { name: "Back to ideas" }).click();
      await expect(page).toHaveURL(/\/ideas$/);

      await ideaRow(page, COMPANION).click();
      await expect(page).toHaveURL(/\/ideas\/[^/]+$/);
      const other = await page.context().browser()!.newContext({ viewport });
      await enableDemoMode(other);
      const link = await other.newPage();
      await link.goto(page.url());
      await expect(inspector(link).getByRole("heading", { name: COMPANION })).toBeVisible();
      await other.close();
    });

    test("Back from a note restores the search, sort and idea", async ({ page }) => {
      await gotoDemoView(page, "/ideas");
      await page.getByRole("searchbox", { name: "Search ideas" }).fill("retrieval");
      await sortIdeas(page, "Title, Z to A");
      await ideaRow(page, COMPANION).click();
      await inspector(page).getByRole("button", { name: "New note about this idea" }).click();
      await expect(page).toHaveURL(/\/notes\/[^/]+$/);

      await page.goBack();
      await expect(inspector(page).getByRole("heading", { name: COMPANION })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("searchbox", { name: "Search ideas" })).toHaveValue("retrieval");
      await expect(page.getByLabel("Sort ideas").first()).toHaveValue("title_desc");
      await expect(ideaRow(page, COMPANION)).toBeInViewport();
    });

    test("unsaved edits ask before closing, and are saved or dropped as told", async ({ page }) => {
      await gotoDemoView(page, "/ideas");
      const idea = await openIdea(page, ATTENTION);
      const title = idea.getByRole("textbox", { name: "Idea", exact: true });
      const question = page.getByRole("alertdialog", { name: "Save your changes?" });
      // The first Escape leaves the field, the second the idea. Nothing was typed, so nothing is asked.
      await idea.getByRole("button", { name: "Edit idea" }).click();
      await expect(title).toBeFocused();
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await expect(idea).toHaveCount(0);

      await ideaRow(page, ATTENTION).click();
      await idea.getByRole("button", { name: "Edit idea" }).click();
      await title.fill("Typed but not saved");
      await page.evaluate(() => window.history.back());
      await question.getByRole("button", { name: "Keep editing" }).click();
      await expect(title).toHaveValue("Typed but not saved");
      await page.evaluate(() => window.history.back());
      await question.getByRole("button", { name: "Discard" }).click();
      await expect(idea).toHaveCount(0);
      await expect(ideaRow(page, ATTENTION)).toBeVisible();

      await ideaRow(page, ATTENTION).click();
      await idea.getByRole("button", { name: "Edit idea" }).click();
      await title.fill(`${ATTENTION} revised`);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await question.getByRole("button", { name: "Save" }).click();
      await expect(idea).toHaveCount(0);
      await expect(ideaRow(page, `${ATTENTION} revised`)).toBeVisible();
    });
  });
}
