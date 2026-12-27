import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("Growing past the desktop breakpoint closes the open Library sheet", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enableDemoMode(context);
  await gotoDemoView(page, "/notes");

  await page.getByRole("button", { name: "Library", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Library" })).toBeVisible();

  await page.setViewportSize({ width: 1280, height: 800 });

  await expect(page.getByRole("dialog", { name: "Library" })).toHaveCount(0);
  await expect(page.getByTestId("app-shell-content")).not.toHaveAttribute("inert", /.*/);
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Papers", exact: true }).click();
  await expect(page).toHaveURL(/\/papers/);
  await page.locator("#main-content").click({ position: { x: 5, y: 5 } });
});
