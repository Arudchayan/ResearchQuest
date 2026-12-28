import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

const cards = (page: Page) => page.locator("[data-row-key]");

test("canceling a blank compose stores nothing, and submitting creates one resolvable note", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await gotoDemoView(page, "/notes");
  await expect(cards(page).first()).toBeVisible();
  const before = await cards(page).count();

  await page.getByRole("button", { name: "New note", exact: true }).click();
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

  await page.getByRole("button", { name: "New note", exact: true }).click();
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
  await page.getByRole("button", { name: "New note", exact: true }).click();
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

const startTypedDraft = async (page: Page) => {
  await gotoDemoView(page, "/notes");
  await page.getByRole("button", { name: "New note", exact: true }).click();
  await page.getByRole("textbox", { name: "Title" }).fill("Unfinished thought");
  await page.getByRole("textbox", { name: "Content (Markdown)" }).fill("Do not lose this");
};

test("an edited draft is still there after going to Papers and back", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await startTypedDraft(page);
  const sidebar = page.getByRole("navigation", { name: "Primary" });
  await sidebar.getByRole("link", { name: "Papers", exact: true }).click();
  await page.waitForURL(/\/papers/);
  await sidebar.getByRole("link", { name: "Notes", exact: true }).click();
  await page.waitForURL(/\/notes/);
  await expect(page.getByRole("textbox", { name: "Content (Markdown)" })).toHaveValue("Do not lose this");

  await page.goBack();
  await page.waitForURL(/\/papers/);
  await page.goForward();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Unfinished thought");
});

test("an edited draft survives a reload and is offered back, until discarded", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await startTypedDraft(page);
  await page.reload();
  await page.getByRole("button", { name: "Resume draft" }).filter({ visible: true }).click();
  await expect(page.getByRole("textbox", { name: "Content (Markdown)" })).toHaveValue("Do not lose this");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Discard draft" }).click();
  await page.reload();
  await expect(page.locator("[data-row-key]").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Resume draft" })).toHaveCount(0);
});
