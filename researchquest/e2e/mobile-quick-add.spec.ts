import { expect, test } from "@playwright/test";

import { enableDemoMode, gotoDemoView } from "./a11y";

test.use({ hasTouch: true });

test.beforeEach(async ({ context, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enableDemoMode(context);
  await gotoDemoView(page, "/focus");
});

async function openQuickAdd(page: import("@playwright/test").Page, item: string) {
  await page.getByRole("button", { name: "Quick add" }).tap();
  await page.getByRole("dialog", { name: "Quick add" }).getByRole("button", { name: item }).tap();
}

test("Quick add New Task opens a composer that can be cancelled without saving", async ({ page }) => {
  await openQuickAdd(page, "New Task");
  const dialog = page.getByRole("dialog", { name: "New Task" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).tap();
  await expect(dialog).toBeHidden();
  expect(new URL(page.url()).search).toBe("");

  await page.reload();
  await expect(page.locator("#main-content")).toBeVisible();
  await expect(page.getByText("Untitled Task")).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "New Task" })).toHaveCount(0);
});

test("Quick add New Task saves one named task that survives reload", async ({ page }) => {
  await openQuickAdd(page, "New Task");
  const dialog = page.getByRole("dialog", { name: "New Task" });
  await dialog.getByRole("textbox", { name: "Title", exact: true }).fill("Named from quick add");
  await dialog.getByRole("button", { name: "Create" }).tap();
  await expect(dialog).toBeHidden();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Named from quick add", exact: true })).toHaveCount(1);
  await expect(page.getByText("Untitled Task")).toHaveCount(0);
});

test("Quick add New Idea opens the idea composer without saving a placeholder", async ({ page }) => {
  await openQuickAdd(page, "New Idea");
  const dialog = page.getByRole("dialog", { name: "New idea" });
  await expect(dialog).toBeVisible();
  // A finger opens the keyboard by choosing a field, not by opening the dialog.
  await expect(dialog).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.getByText("Untitled Idea")).toHaveCount(0);
});
