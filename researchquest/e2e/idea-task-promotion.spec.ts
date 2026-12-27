import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { createIdea, ideaRow, rowMenu } from "./ideas";

test("opening a promoted idea after reload reuses its task", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/ideas");
  const title = "One task for this idea";
  await createIdea(page, title);
  await rowMenu(page, title, "Make a task");
  await expect(page.locator("[data-sonner-toast]").getByRole("button", { name: "Open task" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ has: ideaRow(page, title) })).toContainText("Developing");
  await page.reload();
  await rowMenu(page, title, "Open task");

  await expect(page).toHaveURL(/\/tasks\/[^/]+$/);
  await expect(page.getByText(title, { exact: true })).toHaveCount(1);
  await page.reload();
  await expect(page.getByText(title, { exact: true })).toHaveCount(1);
});
