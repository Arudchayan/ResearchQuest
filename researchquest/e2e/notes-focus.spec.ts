import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { notePage } from "./inspector";

const noteTitle = "RAG design notes";

async function tabToNote(page: Page) {
  const note = page.getByRole("button", { name: `Open note: ${noteTitle}` });
  await expect(note).toBeVisible();
  await page.getByRole("searchbox", { name: "Search notes" }).focus();
  for (let i = 0; i < 50; i++) {
    await page.keyboard.press("Tab");
    if (await note.evaluate((button) => button === document.activeElement)) return;
  }
  await expect(note).toBeFocused();
}

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

test("mobile keyboard selection focuses the note and Back restores focus to its row", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoDemoView(page, "/notes");
  await tabToNote(page);
  await page.keyboard.press("Enter");

  const title = notePage(page).getByRole("textbox", { name: "Note title" });
  await expect(title).toHaveValue(noteTitle);
  await expect(title).toBeFocused();
  await notePage(page).getByRole("button", { name: "Back to notes" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: `Open note: ${noteTitle}` })).toBeFocused();
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("tapping a row does not put the cursor in the text", async ({ page }) => {
    await gotoDemoView(page, "/notes");
    await page.getByRole("button", { name: `Open note: ${noteTitle}` }).tap();
    await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue(noteTitle);
    await expect(page.getByRole("textbox", { name: "Note editor" })).not.toBeFocused();
    await expect(page.getByRole("textbox", { name: "Note title" })).not.toBeFocused();
  });
});

test("a mouse click on a row puts the cursor in the text", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await gotoDemoView(page, "/notes");
  await page.getByRole("button", { name: `Open note: ${noteTitle}` }).click();
  await expect(page.getByRole("textbox", { name: "Note editor" })).toBeFocused();
  // Escape then Tab leaves the text rather than closing the note.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("textbox", { name: "Note editor" })).not.toBeFocused();
  await expect(notePage(page)).toBeVisible();
});

test("keyboard selection beside the list moves focus to the note's title", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await gotoDemoView(page, "/notes");
  await tabToNote(page);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Note title" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: `Open note: ${noteTitle}` })).toBeFocused();
});
