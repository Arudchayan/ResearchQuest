import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

const card = (page: Page, id: string) => page.locator(`[data-note-card="${id}"]`);

test("an archived note leaves the active list, stays reachable by link and returns with the same ID", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await gotoDemoView(page, "/notes/note-0001");
  const titleBox = page.getByRole("textbox", { name: "Note title" });
  const title = await titleBox.inputValue();
  expect(title).not.toBe("");

  // Archive from the card in the active list.
  const row = page.locator("div[data-index]", { has: card(page, "note-0001") });
  await row.hover();
  await row.getByRole("button", { name: "Archive note" }).click();
  await expect(page.getByText("Note archived")).toBeVisible();

  // The open note stays open at its link, the list now shows it under Archived.
  await expect(page).toHaveURL(/\/notes\/note-0001$/);
  await expect(page.getByRole("status").filter({ hasText: "This note is archived" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Archived \(\d+\)$/ })).toHaveAttribute("aria-pressed", "true");
  await expect(card(page, "note-0001")).toBeVisible();
  await page.getByRole("button", { name: "Active", exact: true }).click();
  await expect(card(page, "note-0001")).toHaveCount(0);

  // The archived state survives a reload and the link still resolves.
  await page.reload();
  await expect(titleBox).toHaveValue(title);
  await expect(page.getByRole("status").filter({ hasText: "This note is archived" })).toBeVisible();

  // Explicit Restore: same ID, same title, back in the active list.
  await page.getByRole("button", { name: "Restore note" }).first().click();
  await expect(page.getByText("This note is archived")).toHaveCount(0);
  await page.getByRole("button", { name: "Active", exact: true }).click();
  await expect(card(page, "note-0001")).toBeVisible();
  await expect(page).toHaveURL(/\/notes\/note-0001$/);
  await expect(titleBox).toHaveValue(title);
});
