import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("demo project filtering keeps the open project's draft and tracks confirmed status changes", async ({ page, context }) => {
  await enableDemoMode(context);
  await context.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await gotoDemoView(page, "/topics");
  await page.getByText("Projects", { exact: true }).click();

  const add = page.getByRole("textbox", { name: "New project" });
  const status = page.getByLabel("Project status", { exact: true });
  const filter = page.getByLabel("Filter projects by status");
  const picker = page.getByLabel("Research project", { exact: true });
  const brief = page.getByRole("textbox", { name: "Project brief (optional)" });
  async function create(name: string, value: "active" | "archived") {
    await add.fill(name);
    await page.getByRole("button", { name: "Add project" }).click();
    await expect(page.getByRole("heading", { name })).toBeVisible();
    await status.selectOption(value);
    await page.getByRole("button", { name: "Save status" }).click();
    await expect(page.getByText("Project status saved.")).toBeVisible();
  }

  await create("Sample parked experiment", "archived");
  await create("Sample active experiment", "active");
  await brief.fill("Unsaved context");
  await filter.focus();
  await filter.selectOption("completed");
  await expect(filter).toBeFocused();
  await expect(page.getByText("No matches in this list.")).toBeVisible();
  await expect(picker.locator("optgroup")).toHaveAttribute("label", "Open project outside the filter");
  await expect(picker.getByRole("option", { name: "Sample parked experiment" })).toHaveCount(0);
  await expect(brief).toHaveValue("Unsaved context");

  await status.selectOption("completed");
  await expect(picker.locator("optgroup")).toHaveCount(1);
  await page.getByRole("button", { name: "Save status" }).click();
  await expect(page.getByText("No matches in this list.")).toHaveCount(0);
  await expect(picker.locator("optgroup")).toHaveCount(0);
  await expect(brief).toHaveValue("Unsaved context");

  await filter.selectOption("archived");
  await picker.selectOption({ label: "Sample parked experiment" });
  await expect(status).toHaveValue("archived");
  await expect(picker.locator("optgroup")).toHaveCount(0);

  await filter.selectOption("completed");
  await picker.selectOption({ label: "Sample active experiment" });
  await expect(status).toHaveValue("completed");
  await status.selectOption("active");
  await page.getByRole("button", { name: "Save status" }).click();
  await expect(page.getByText("Project status saved.")).toBeVisible();
  await expect(page.getByText("No matches in this list.")).toBeVisible();
});
