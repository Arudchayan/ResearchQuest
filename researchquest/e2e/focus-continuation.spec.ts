import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("Focus keeps counting when hidden and asks for Continue after a reload", async ({ page, context }) => {
  await enableDemoMode(context);
  await page.clock.install({ time: new Date("2026-06-15T12:00:00") });
  await gotoDemoView(page, "/focus");
  await expect(page.getByText(/keeps counting when you switch tabs or views\. Reloading or reopening/)).toBeVisible();
  await page.getByLabel("Focus without an entity").fill("Read one paper");
  await page.getByRole("button", { name: "Use", exact: true }).click();
  await page.getByRole("button", { name: "Start focus", exact: true }).click();

  const setHidden = (hidden: boolean) =>
    page.evaluate((value) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (value ? "hidden" : "visible") });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await setHidden(true);
  await page.clock.fastForward(5 * 60_000);
  await setHidden(false);
  await expect(page.getByText(/^(20:00|19:5\d)$/)).toBeVisible();
  await expect(page.getByText(/^Paused at/)).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeVisible();
  await expect(page.getByText(/^Paused at 12:05.*Press Continue to resume\.$/)).toBeVisible();
  const frozen = await page.getByText(/^(20:00|19:\d\d)$/).innerText();
  await page.clock.fastForward(10 * 60_000);
  await expect(page.getByText(frozen, { exact: true })).toBeVisible();
});
