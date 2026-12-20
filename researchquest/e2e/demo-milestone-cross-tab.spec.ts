import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("a stale demo milestone completion preserves a newer project status", async ({ page, context }) => {
  await enableDemoMode(context);
  await context.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  const title = "Cross-tab milestone project";
  const milestone = "Submit first draft";

  await gotoDemoView(page, "/topics");
  await page.getByText("Projects", { exact: true }).click();
  await page.getByRole("textbox", { name: "New project" }).fill(title);
  await page.getByRole("button", { name: "Add project" }).click();
  await page.getByRole("textbox", { name: "New milestone" }).fill(milestone);
  await page.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("checkbox", { name: milestone })).not.toBeChecked();

  const stale = await context.newPage();
  await gotoDemoView(stale, "/topics");
  await stale.getByText("Projects", { exact: true }).click();
  await stale.getByLabel("Research project").selectOption({ label: title });
  await expect(stale.getByLabel("Project status")).toHaveValue("");

  await page.getByLabel("Project status").selectOption("completed");
  await page.getByRole("button", { name: "Save status" }).click();
  await expect(page.getByText("Project status saved.")).toBeVisible();

  await stale.getByRole("checkbox", { name: milestone }).check();
  await expect(stale.getByText("1 of 1 milestones complete")).toBeVisible();
  await stale.reload();
  await stale.getByText("Projects", { exact: true }).click();
  await stale.getByLabel("Research project").selectOption({ label: title });
  await expect(stale.getByLabel("Project status")).toHaveValue("completed");
  await expect(stale.getByRole("checkbox", { name: milestone })).toBeChecked();
});
