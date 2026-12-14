import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("opening a promoted idea after reload reuses its task", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/ideas");
  const title = "One task for this idea";
  await page.getByRole("button", { name: "Create a new idea" }).click();
  const dialog = page.getByRole("dialog", { name: "Capture New Idea" });
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByRole("button", { name: "Create Idea" }).click();

  const card = page.locator("div.group").filter({
    has: page.getByRole("button", { name: `Open idea: ${title}`, exact: true }),
  });
  await card.getByRole("button", { name: "Promote to task", exact: true }).click();
  const open = card.getByRole("button", { name: "Open task", exact: true });
  await expect(open).toBeEnabled();
  await page.reload();
  await expect(open).toBeEnabled();
  await open.click();

  await expect(page).toHaveURL(/\/tasks\/[^/]+$/);
  await expect(page.getByText(title, { exact: true })).toHaveCount(1);
  await page.reload();
  await expect(page.getByText(title, { exact: true })).toHaveCount(1);
});
