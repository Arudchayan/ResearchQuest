import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

const cards = (page: Page) => page.locator("[data-note-card]");

test("canceling a blank compose stores nothing, and submitting creates one resolvable note", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await gotoDemoView(page, "/notes");
  await expect(cards(page).first()).toBeVisible();
  const before = await cards(page).count();

  await page.getByRole("button", { name: "Create new note" }).click();
  const draft = page.getByRole("form", { name: "New note draft" });
  await expect(draft).toBeVisible();
  // Nothing was written yet, and an empty draft cannot be created.
  await expect(page.getByRole("button", { name: "Create note", exact: true })).toBeDisabled();
  await expect(page).toHaveURL(/\/notes$/);
  await expect(cards(page)).toHaveCount(before);

  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(draft).toHaveCount(0);
  await expect(cards(page)).toHaveCount(before);
  await page.reload();
  await expect(cards(page).first()).toBeVisible();
  await expect(cards(page)).toHaveCount(before);

  await page.getByRole("button", { name: "Create new note" }).click();
  await page.getByRole("textbox", { name: "Title" }).fill("Compose draft note");
  await page.getByRole("textbox", { name: "Content (Markdown)" }).fill("Body from compose");
  await page.getByRole("button", { name: "Create note", exact: true }).click();

  await page.waitForURL((url) => /^\/notes\/[^/]+$/.test(url.pathname));
  const url = page.url();
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("Compose draft note");
  await expect(cards(page).filter({ hasText: "Compose draft note" })).toHaveCount(1);

  // The committed link resolves after a full reload.
  await page.goto(url);
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("Compose draft note");
});

test("a written draft asks before it is discarded", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await gotoDemoView(page, "/notes");
  await page.getByRole("button", { name: "Create new note" }).click();
  await page.getByRole("textbox", { name: "Content (Markdown)" }).fill("Unsaved thoughts");
  await page.getByRole("button", { name: "Cancel" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("has not been created");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("textbox", { name: "Content (Markdown)" })).toHaveValue("Unsaved thoughts");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Discard draft" }).click();
  await expect(page.getByRole("form", { name: "New note draft" })).toHaveCount(0);
});
