import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("Topics opens the demo project and reads its milestone progress with the keyboard", async ({ context, page }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/topics");
  const disclosure = page.getByText("Projects", { exact: true });
  await expect(page.getByLabel("Research project")).toHaveCount(0);
  await disclosure.focus();
  await page.keyboard.press("Enter");
  const project = page.getByLabel("Research project");
  await expect(project).toBeVisible();
  await project.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("heading", { name: "Literature review" })).toBeVisible();
  await expect(page.getByText("1 of 2 milestones complete")).toBeVisible();
  await expect(page.getByRole("list", { name: "Milestones" })).toContainText("Screen candidate papers · Pending");
});
