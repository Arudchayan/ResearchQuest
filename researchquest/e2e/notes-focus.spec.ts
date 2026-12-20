import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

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

test("mobile keyboard selection enters the editor and Back restores focus to the opened note", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoDemoView(page, "/notes");
  await tabToNote(page);
  await page.keyboard.press("Enter");

  const editor = page.getByRole("region", { name: "Note editor" });
  const back = editor.getByRole("button", { name: "Back to notes list" });
  const title = editor.getByRole("textbox", { name: "Note title" });
  await expect(title).toHaveValue(noteTitle);
  await expect(editor).toBeInViewport();
  await expect(editor).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(back).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(title).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: `Open note: ${noteTitle}` })).toBeFocused();
});

test("mobile pointer selection opens the note without focusing the editor region", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoDemoView(page, "/notes");
  await page.getByRole("button", { name: `Open note: ${noteTitle}` }).click();
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue(noteTitle);
  await expect(page.getByRole("region", { name: "Note editor" })).not.toBeFocused();
});

test("desktop keyboard selection keeps focus in the list", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await gotoDemoView(page, "/notes");
  await tabToNote(page);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue(noteTitle);
  await expect(page.getByRole("button", { name: `Open note: ${noteTitle}` })).toBeFocused();
});
