import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.use({ viewport: { width: 390, height: 844 } });

test("search, preferences, daily target and repeat work on a phone (#1107 #1215 #1216 #1218)", async ({ page, context }) => {
  await enableDemoMode(context);
  await page.clock.install();
  await gotoDemoView(page, "/focus");

  await page.getByRole("searchbox").fill("rag");
  const task = page.getByRole("button", { name: /^Read RAG paper/ });
  await task.press("Enter");
  await expect(task).toHaveAttribute("aria-pressed", "true");

  await page.getByText("Timer preferences").press("Enter");
  await page.getByLabel("Daily target (minutes)").fill("600");
  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  await page.getByRole("button", { name: "Hide seconds" }).press("Space");
  await expect(page.getByText(/^Ends at /)).toBeVisible();

  await page.clock.fastForward("25:05");
  await expect(page.getByText("Session complete", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^15 min/ }).click();
  await page.getByLabel("Focus without an entity").fill("Something else");
  await page.getByRole("button", { name: "Use", exact: true }).click();

  await page.getByRole("button", { name: /^Repeat last: Read RAG paper.*25 min/ }).press("Enter");
  await expect(page.getByRole("button", { name: "Start focus", exact: true })).toBeFocused();
  await expect(page.getByRole("button", { name: /^25 min/ })).toHaveAttribute("aria-pressed", "true");

  await page.goto("/dashboard");
  await expect(page.getByText(/of 600 min left today/)).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});
