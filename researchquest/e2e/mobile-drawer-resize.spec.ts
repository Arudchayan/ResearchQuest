import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("Growing past the desktop breakpoint releases the open mobile drawer", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enableDemoMode(context);
  await gotoDemoView(page, "/notes");

  await page.getByRole("button", { name: "Open sidebar" }).click();
  await expect(page.getByRole("dialog", { name: "Main navigation" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe("hidden");

  await page.setViewportSize({ width: 1280, height: 800 });

  await expect(page.getByRole("dialog", { name: "Main navigation" })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");
  await expect(page.getByTestId("app-shell-content")).not.toHaveAttribute("inert", /.*/);
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Papers", exact: true }).click();
  await expect(page).toHaveURL(/\/papers/);
  await page.locator("#main-content").click({ position: { x: 5, y: 5 } });
});
