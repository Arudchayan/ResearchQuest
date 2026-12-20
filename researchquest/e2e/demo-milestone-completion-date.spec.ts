import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.use({ locale: "en-GB", timezoneId: "Pacific/Honolulu" });

test("demo milestone completion date uses the reader's day, survives reload, and disappears on reopen", async ({ page, context }) => {
  await enableDemoMode(context);
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await page.clock.setFixedTime(new Date("2026-12-21T01:35:00.000Z"));
  await gotoDemoView(page, "/topics");
  await page.getByText("Projects", { exact: true }).click();
  await page.getByRole("textbox", { name: "New project" }).fill("Thesis checkpoints");
  await page.getByRole("button", { name: "Add project" }).click();
  await page.getByRole("textbox", { name: "New milestone" }).fill("Send chapter");
  await page.getByRole("button", { name: "Add milestone" }).click();
  const checkbox = page.getByRole("checkbox", { name: "Send chapter" });
  const date = page.getByRole("list", { name: "Milestones" }).locator("time");
  await expect(checkbox).toBeVisible();
  await expect(date).toHaveCount(0);
  await checkbox.press("Space");
  await expect(date).toHaveText("Completed 20 Dec 2026");
  await expect(date).toHaveAttribute("datetime", "2026-12-21T01:35:00.000Z");

  await page.reload();
  await page.getByText("Projects", { exact: true }).click();
  await page.getByLabel("Research project").selectOption({ label: "Thesis checkpoints" });
  await expect(checkbox).toBeChecked();
  await expect(date).toHaveText("Completed 20 Dec 2026");
  await checkbox.press("Space");
  await expect(date).toHaveCount(0);
  await expect(page.getByText("0 of 1 milestones complete")).toBeVisible();
});
