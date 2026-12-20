import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("completed demo milestone can be renamed by keyboard and keeps its progress after reload", async ({ page, context }) => {
  await enableDemoMode(context);
  await context.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await gotoDemoView(page, "/topics");
  const projects = page.getByText("Projects", { exact: true });
  await projects.click();
  await page.getByRole("textbox", { name: "New project" }).fill("Rename test project");
  await page.getByRole("button", { name: "Add project" }).click();
  await page.getByRole("textbox", { name: "New milestone" }).fill("Read sources");
  await page.getByRole("button", { name: "Add milestone" }).click();
  await page.getByRole("checkbox", { name: "Read sources" }).check();
  await expect(page.getByText("1 of 1 milestones complete")).toBeVisible();
  await page.getByRole("button", { name: "Rename milestone Read sources" }).press("Enter");
  const name = page.getByRole("textbox", { name: "Milestone name" });
  await expect(name).toBeFocused();
  await expect(page.getByRole("button", { name: "Save name" })).toBeDisabled();
  await name.fill("Discard this");
  await page.getByRole("button", { name: "Cancel" }).press("Enter");
  const original = page.getByRole("button", { name: "Rename milestone Read sources" });
  await expect(original).toBeFocused();
  await original.press("Enter");
  await name.fill("  Review sources  ");
  await name.press("Enter");
  await expect(page.getByRole("button", { name: "Rename milestone Review sources" })).toBeFocused();
  await expect(page.getByRole("checkbox", { name: "Review sources" })).toBeChecked();
  await page.reload();
  await projects.click();
  await page.getByLabel("Research project").selectOption({ label: "Rename test project" });
  await expect(page.getByRole("checkbox", { name: "Review sources" })).toBeChecked();
  await expect(page.getByText("1 of 1 milestones complete")).toBeVisible();
});
