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
  await expect(status).toHaveValue("");
  await expect(save).toBeDisabled();

  await status.selectOption("archived");
  await page.reload();
  await projects.click();
  await picker.selectOption({ label: "Status test project" });
  await expect(status).toHaveValue("");

  await status.selectOption("completed");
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

test("an already-open demo tab cannot overwrite a newer project status", async ({ page, context }) => {
  await enableDemoMode(context);
  await context.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await gotoDemoView(page, "/topics");
  await page.getByText("Projects", { exact: true }).click();
  await page.getByRole("textbox", { name: "New project" }).fill("Shared status project");
  await page.getByRole("button", { name: "Add project" }).click();
  const statusA = page.getByLabel("Project status");
  await expect(statusA).toHaveValue("");

  const stale = await context.newPage();
  await gotoDemoView(stale, "/topics");
  const projectsB = stale.getByText("Projects", { exact: true });
  const selectProjectB = stale.getByLabel("Research project");
  const statusB = stale.getByLabel("Project status");
  await projectsB.click();
  await selectProjectB.selectOption({ label: "Shared status project" });
  await expect(statusB).toHaveValue("");
  await statusB.selectOption("archived");

  await statusA.selectOption("completed");
  await page.getByRole("button", { name: "Save status" }).click();
  await expect(page.getByText("Project status saved.")).toBeVisible();
  await stale.getByRole("button", { name: "Save status" }).press("Enter");
  await expect(stale.getByRole("alert")).toHaveText(/The project changed.*Reload/);
  await expect(stale.getByText("Project status saved.")).toHaveCount(0);
  await expect(statusB).toBeFocused();

  await stale.reload();
  await projectsB.click();
  await selectProjectB.selectOption({ label: "Shared status project" });
  await expect(statusB).toHaveValue("completed");
  // A deliberate choice after a fresh read still works.
  await statusB.selectOption("archived");
  await stale.getByRole("button", { name: "Save status" }).click();
  await expect(stale.getByText("Project status saved.")).toBeVisible();
  await stale.reload();
  await projectsB.click();
  await selectProjectB.selectOption({ label: "Shared status project" });
  await expect(statusB).toHaveValue("archived");
});
