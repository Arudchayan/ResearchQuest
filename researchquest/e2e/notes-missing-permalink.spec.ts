import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

test("a note permalink for a removed ID shows an explicit unavailable state", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await gotoDemoView(page, "/notes/note-removed-long-ago");
  const alert = page.getByRole("alert").filter({ hasText: "Note unavailable" });
  await expect(alert).toBeVisible();

  // Choosing another note leaves the unavailable state.
  await page.getByRole("button", { name: /^Open note:/ }).first().click();
  await expect(page.getByRole("textbox", { name: "Note title" })).toBeVisible();
  await expect(alert).toHaveCount(0);
});

test("a valid note permalink still opens the note", async ({ page }) => {
  await gotoDemoView(page, "/notes/note-0001");
  await expect(page.getByRole("textbox", { name: "Note title" })).toBeVisible();
  await expect(page.getByText("Note unavailable")).toHaveCount(0);
});

test("an unresolved permalink on a phone offers the way back to the list", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoDemoView(page, "/notes/note-removed-long-ago");
  await page.getByRole("button", { name: "Back to notes" }).press("Enter");
  await expect(page).toHaveURL(/\/notes$/);
  await expect(page.getByText("Note unavailable")).toHaveCount(0);
});
