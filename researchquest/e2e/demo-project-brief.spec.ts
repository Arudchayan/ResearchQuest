import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("a demo project brief saves, rejects stale edits, and clears after reload", async ({ page, context }) => {
  await enableDemoMode(context);
  await context.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await gotoDemoView(page, "/topics");
  await page.getByText("Projects", { exact: true }).click();
  await page.getByRole("textbox", { name: "New project" }).fill("Thesis brief project");
  await page.getByRole("button", { name: "Add project" }).click();
  const brief = page.getByRole("textbox", { name: "Project brief (optional)" });
  const save = page.getByRole("button", { name: "Save brief" });
  await expect(save).toBeDisabled();
  await brief.fill("  Compare the new results\nwith the baseline.  ");
  await save.press("Enter");
  await expect(page.getByText("Project brief saved.")).toBeVisible();
  await expect(brief).toBeFocused();

  const other = await context.newPage();
  await gotoDemoView(other, "/topics");
  await other.getByText("Projects", { exact: true }).click();
  await other.getByLabel("Research project").selectOption({ label: "Thesis brief project" });
  const staleBrief = other.getByRole("textbox", { name: "Project brief (optional)" });
  await expect(staleBrief).toHaveValue("Compare the new results\nwith the baseline.");
  await staleBrief.fill("Outdated edit");
  await brief.fill("");
  await save.press("Enter");
  await expect(page.getByText("Project brief saved.")).toBeVisible();
  await other.getByRole("button", { name: "Save brief" }).press("Enter");
  await expect(other.getByRole("alert")).toHaveText(/project changed/);
  await expect(other.getByText("Project brief saved.")).toHaveCount(0);
  await expect(staleBrief).toHaveValue("Outdated edit");
  await other.reload();
  await other.getByText("Projects", { exact: true }).click();
  await other.getByLabel("Research project").selectOption({ label: "Thesis brief project" });
  await expect(staleBrief).toHaveValue("");
});
