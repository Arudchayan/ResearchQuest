import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("project status saves explicitly and preserves a completed milestone on reload", async ({ page, context }) => {
  await enableDemoMode(context);
  await context.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await gotoDemoView(page, "/topics");
  const projects = page.getByText("Projects", { exact: true });
  const picker = page.getByLabel("Research project");
  const status = page.getByLabel("Project status");
  const save = page.getByRole("button", { name: "Save status" });
  await projects.click();
  await page.getByRole("textbox", { name: "New project" }).fill("Status test project");
  await page.getByRole("button", { name: "Add project" }).click();
  await page.getByRole("textbox", { name: "New milestone" }).fill("Draft sent");
  await page.getByRole("button", { name: "Add milestone" }).click();
  const checked = page.getByRole("checkbox", { name: "Draft sent" });
  await checked.check();
  await expect(status).toHaveValue("active");
  await expect(save).toBeDisabled();

  await status.selectOption("archived");
  await page.reload();
  await projects.click();
  await picker.selectOption({ label: "Status test project" });
  await expect(status).toHaveValue("active");

  await status.focus();
  await status.press("ArrowDown");
  await expect(status).toHaveValue("completed");
  await save.press("Enter");
  await expect(page.getByText("Project status saved.")).toBeVisible();
  await expect(status).toBeFocused();
  await page.reload();
  await projects.click();
  await picker.selectOption({ label: "Status test project" });
  await expect(status).toHaveValue("completed");
  await status.selectOption("archived");
  await save.click();
  await expect(page.getByText("Project status saved.")).toBeVisible();
  await page.reload();
  await projects.click();
  await picker.selectOption({ label: "Status test project" });
  await expect(status).toHaveValue("archived");
  await expect(checked).toBeChecked();
  await expect(page.getByText("1 of 1 milestones complete")).toBeVisible();
});
