import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

test("duplicating a note makes an independent copy and says the original is unchanged", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await gotoDemoView(page, "/notes/note-0001");
  const titleBox = page.getByRole("textbox", { name: "Note title" });
  const originalTitle = await titleBox.inputValue();

  const row = page.locator("div[data-index]", { has: page.locator('[data-note-card="note-0001"]') });
  await row.hover();
  await row.getByRole("button", { name: "Duplicate note" }).click();

  await page.waitForURL((url) => /^\/notes\/(?!note-0001$)[^/]+$/.test(url.pathname));
  const copyId = new URL(page.url()).pathname.split("/").pop()!;
  await expect(titleBox).toHaveValue(`${originalTitle} (copy)`);
  const notice = page.getByRole("status").filter({ hasText: "You are editing a copy" });
  await expect(notice).toContainText("the original, which is unchanged");
  // The editor still fits the pane under the notice.
  const footerBottom = await page.getByTitle("Word count").evaluate((el) => el.getBoundingClientRect().bottom);
  expect(footerBottom).toBeLessThanOrEqual(844);

  // Editing the copy leaves the original alone.
  await titleBox.fill("Alternate synthesis");
  await expect(page.getByText("Saved")).toBeVisible({ timeout: 15_000 });
  await notice.getByRole("button", { name: "Open original" }).click();
  await expect(page).toHaveURL(/\/notes\/note-0001$/);
  await expect(titleBox).toHaveValue(originalTitle);
  await expect(page.locator(`[data-note-card="${copyId}"]`)).toBeVisible();
});
