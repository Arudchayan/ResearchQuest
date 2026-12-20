import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("demo milestone progress shows the entire project even while completed rows are hidden", async ({ page, context }) => {
  await enableDemoMode(context);
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await gotoDemoView(page, "/topics");
  const projects = page.locator("details").filter({ has: page.getByText("Projects", { exact: true }) });
  await projects.getByText("Projects", { exact: true }).click();
  await projects.getByRole("textbox", { name: "New project" }).fill("Paper delivery");
  await projects.getByRole("button", { name: "Add project" }).click();
  const progress = projects.locator("progress");
  await expect(projects.getByText("No milestones yet.")).toBeVisible();
  await expect(progress).toHaveCount(0);
  const add = projects.getByRole("textbox", { name: "New milestone" });
  for (const name of ["Draft methods", "Submit"]) {
    await add.fill(name);
    await projects.getByRole("button", { name: "Add milestone" }).click();
    await expect(projects.getByRole("checkbox", { name, exact: true })).toBeVisible();
  }
  const count = projects.getByRole("status").filter({ hasText: /milestones complete/ });
  await expect(progress).toBeVisible();
  await expect(progress).toHaveAttribute("max", "2");
  await expect(progress).toHaveAttribute("value", "0");
  await expect(count).toHaveText("0 of 2 milestones complete");
  const first = projects.getByRole("checkbox", { name: "Draft methods" });
  await first.press("Space");
  await expect(count).toHaveText("1 of 2 milestones complete");
  await expect(progress).toHaveAttribute("value", "1");
  await projects.getByRole("checkbox", { name: "Hide completed milestones" }).check();
  await expect(first).toBeHidden();
  await expect(progress).toHaveAttribute("max", "2");
  await expect(progress).toHaveAttribute("value", "1");
  await projects.getByRole("checkbox", { name: "Hide completed milestones" }).uncheck();
  await first.press("Space");
  await expect(count).toHaveText("0 of 2 milestones complete");
  await expect(progress).toHaveAttribute("value", "0");
});
