import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("an active demo project shows its saved target status and updates at local midnight", async ({ page, context }) => {
  await enableDemoMode(context);
  await context.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await page.clock.install({ time: new Date(2027, 1, 28, 23, 55) });
  await gotoDemoView(page, "/topics");
  await page.getByText("Projects", { exact: true }).click();
  await page.getByRole("textbox", { name: "New project" }).fill("Prepare thesis outline");
  await page.getByRole("button", { name: "Add project" }).click();

  const status = page.getByLabel("Project status", { exact: true });
  const target = page.getByLabel("Target date", { exact: true });
  const due = page.getByText("Project target is today.", { exact: true });
  const overdue = page.getByText("Project target date has passed.", { exact: true });
  const save = page.getByRole("button", { name: "Save dates" });
  const saveStatus = page.getByRole("button", { name: "Save status" });
  await status.selectOption("active");
  if (await saveStatus.isEnabled()) {
    await saveStatus.press("Enter");
    await expect(page.getByText("Project status saved.")).toBeVisible();
  }
  await expect(due).toHaveCount(0);
  await target.fill("2027-02-28");
  await expect(due).toHaveCount(0);
  await save.press("Enter");
  await expect(due).toBeVisible();

  const nextMorning = new Date(2027, 2, 1, 8);
  await page.clock.fastForward(nextMorning.getTime() - await page.evaluate(() => Date.now()));
  await expect(overdue).toBeVisible();
  await expect(due).toHaveCount(0);

  await target.fill("2027-03-02");
  await expect(overdue).toBeVisible();
  await save.press("Enter");
  await expect(overdue).toHaveCount(0);
  await target.fill("2027-03-01");
  await save.press("Enter");
  await expect(due).toBeVisible();

  await status.selectOption("completed");
  await saveStatus.press("Enter");
  await expect(page.getByText("Project status saved.")).toBeVisible();
  await expect(due).toHaveCount(0);
  await expect(overdue).toHaveCount(0);
  await expect(target).toHaveValue("2027-03-01");
});
