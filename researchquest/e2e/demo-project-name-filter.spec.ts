import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("demo Projects combines name and status filters without losing an open draft", async ({ page, context }) => {
  await enableDemoMode(context);
  await context.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await gotoDemoView(page, "/topics");
  await page.getByText("Projects", { exact: true }).click();

  const name = page.getByRole("searchbox", { name: "Filter projects by name" });
  const status = page.getByLabel("Filter projects by status");
  const picker = page.getByLabel("Research project", { exact: true });
  const brief = page.getByRole("textbox", { name: "Project brief (optional)" });
  const add = page.getByRole("textbox", { name: "New project" });
  async function create(title: string, state: "active" | "archived") {
    await add.fill(title);
    await page.getByRole("button", { name: "Add project" }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await page.getByLabel("Project status", { exact: true }).selectOption(state);
    await page.getByRole("button", { name: "Save status" }).click();
    await expect(page.getByText("Project status saved.")).toBeVisible();
  }

  await create("Seagrass winter", "archived");
  await create("Seagrass spring", "active");
  await create("Oyster survey", "active");
  await brief.fill("Unsaved context");

  await name.fill("  SEAgrass ");
  await expect(name).toBeFocused();
  await expect(picker.getByRole("option", { name: "Seagrass winter" })).toHaveCount(1);
  await expect(picker.getByRole("option", { name: "Seagrass spring" })).toHaveCount(1);
  await expect(picker.locator("optgroup")).toHaveAttribute("label", "Open project outside the filter");
  await expect(brief).toHaveValue("Unsaved context");

  await status.selectOption("archived");
  await expect(picker.getByRole("option", { name: "Seagrass spring" })).toHaveCount(0);
  await expect(picker.getByRole("option", { name: "Seagrass winter" })).toHaveCount(1);

  await name.fill("no such project");
  await expect(page.getByText("No matches in this list.")).toBeVisible();
  await expect(brief).toHaveValue("Unsaved context");

  await name.clear();
  await status.selectOption("");
  await expect(page.getByText("No matches in this list.")).toHaveCount(0);
  await expect(picker.locator("optgroup")).toHaveCount(0);
  await expect(picker.getByRole("option", { name: "Oyster survey" })).toHaveJSProperty("selected", true);
  await expect(brief).toHaveValue("Unsaved context");
});
