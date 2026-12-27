import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { noteMenu, notePage } from "./inspector";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

const card = (page: Page, id: string) => page.locator(`[data-row-key="${id}"]`);

async function show(page: Page, side: RegExp) {
  await page.getByRole("button", { name: /^Filter/ }).click();
  await page.getByRole("dialog").getByText(side).click();
  await page.getByRole("button", { name: "Done" }).click();
}

test("an archived note leaves the active list, stays reachable by link and returns with the same ID", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await gotoDemoView(page, "/notes/note-0001");
  const titleBox = page.getByRole("textbox", { name: "Note title" });
  const title = await titleBox.inputValue();
  expect(title).not.toBe("");

  // Archive from the row in the active list.
  await card(page, "note-0001").getByRole("button", { name: /^More actions/ }).click();
  await page.getByRole("menuitem", { name: "Archive note" }).click();
  await expect(page.getByText("Note archived")).toBeVisible();

  // The open note stays open at its link, the list now shows it under Archived.
  await expect(page).toHaveURL(/\/notes\/note-0001$/);
  await expect(page.getByRole("status").filter({ hasText: "This note is archived" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove filter: Archived" })).toBeVisible();
  await expect(card(page, "note-0001")).toBeVisible();
  await show(page, /^Active$/);
  await expect(card(page, "note-0001")).toHaveCount(0);

  // The archived state survives a reload and the link still resolves.
  await page.reload();
  await expect(titleBox).toHaveValue(title);
  await expect(page.getByRole("status").filter({ hasText: "This note is archived" })).toBeVisible();

  // Explicit Restore: same ID, same title, back in the active list.
  await page.getByRole("button", { name: "Restore note" }).first().click();
  await expect(page.getByText("This note is archived")).toHaveCount(0);
  await show(page, /^Active$/);
  await expect(card(page, "note-0001")).toBeVisible();
  await expect(page).toHaveURL(/\/notes\/note-0001$/);
  await expect(titleBox).toHaveValue(title);
});
