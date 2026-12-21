import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

test("a note permalink for a removed ID shows an explicit unavailable state", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await gotoDemoView(page, "/notes/note-removed-long-ago");
  const editor = page.getByRole("region", { name: "Note editor" });
  await expect(editor.getByRole("alert")).toContainText("Note unavailable");
  await expect(editor.getByText("Select a note")).toHaveCount(0);

  // Choosing another note leaves the unavailable state.
  await page.getByRole("button", { name: /^Open note:/ }).first().click();
  await expect(editor.getByRole("textbox", { name: "Note title" })).toBeVisible();
  await expect(editor.getByText("Note unavailable")).toHaveCount(0);
});

test("a valid note permalink still opens the note", async ({ page }) => {
  await gotoDemoView(page, "/notes/note-0001");
  await expect(page.getByRole("textbox", { name: "Note title" })).toBeVisible();
  await expect(page.getByText("Note unavailable")).toHaveCount(0);
});

test("Back from an unresolved permalink on mobile focuses Search notes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoDemoView(page, "/notes/note-removed-long-ago");
  const back = page.getByRole("button", { name: "Back to notes list" });
  await expect(back).toBeVisible();
  await back.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("searchbox", { name: "Search notes" })).toBeFocused();
});
