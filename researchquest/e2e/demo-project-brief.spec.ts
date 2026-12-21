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

test("a stale milestone completion preserves the newer project brief, dates, and status", async ({ page, context }) => {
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

  await page.getByLabel("Start date", { exact: true }).fill("2027-01-08");
  await page.getByLabel("Target date", { exact: true }).fill("2027-02-08");
  await page.getByRole("button", { name: "Save dates" }).click();
  await expect(page.getByText("Project dates saved.")).toBeVisible();
  await page.getByRole("textbox", { name: "Project brief (optional)" }).fill("Compare the results before writing.");
  await page.getByRole("button", { name: "Save brief" }).click();
  await expect(page.getByText("Project brief saved.")).toBeVisible();

  await stale.getByRole("checkbox", { name: milestone }).check();
  await expect(stale.getByText("1 of 1 milestones complete")).toBeVisible();
  await stale.reload();
  await stale.getByText("Projects", { exact: true }).click();
  await stale.getByLabel("Research project").selectOption({ label: title });
  await expect(stale.getByLabel("Project status")).toHaveValue("completed");
  await expect(stale.getByLabel("Start date", { exact: true })).toHaveValue("2027-01-08");
  await expect(stale.getByLabel("Target date", { exact: true })).toHaveValue("2027-02-08");
  await expect(stale.getByRole("textbox", { name: "Project brief (optional)" })).toHaveValue("Compare the results before writing.");
  await expect(stale.getByRole("checkbox", { name: milestone })).toBeChecked();
});

test("renaming a demo project keeps unsaved fields open without saving them", async ({ page, context }) => {
  await enableDemoMode(context);
  await context.route("**/*", (route) => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await gotoDemoView(page, "/topics");
  await page.getByText("Projects", { exact: true }).click();
  for (const title of ["Zebra", "Équipe", "Project before rename"]) {
    await page.getByRole("textbox", { name: "New project" }).fill(title);
    await page.getByRole("button", { name: "Add project" }).click();
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  }
  const picker = page.getByLabel("Research project", { exact: true });
  const options = picker.getByRole("option", { name: /^(Zebra|apple|Équipe)$/ });
  const order = ["Zebra", "apple", "Équipe"];
  const brief = page.getByRole("textbox", { name: "Project brief (optional)" });
  const milestone = page.getByRole("textbox", { name: "New milestone" });
  await brief.fill("Unsaved project context");
  await milestone.fill("Unsaved milestone");
  const rename = page.getByRole("button", { name: "Rename project" });
  await rename.press("Enter");
  await page.getByRole("textbox", { name: "Project name" }).fill("apple");
  await page.getByRole("button", { name: "Save name" }).press("Enter");
  await expect(page.getByRole("heading", { name: "apple" })).toBeVisible();
  await expect(rename).toBeFocused();
  await expect(options).toHaveText(order);
  await expect(brief).toHaveValue("Unsaved project context");
  await expect(milestone).toHaveValue("Unsaved milestone");

  await page.reload();
  await page.getByText("Projects", { exact: true }).click();
  await expect(options).toHaveText(order);
  await picker.selectOption({ label: "apple" });
  await expect(brief).toHaveValue("");
  await expect(milestone).toHaveValue("");
  await expect(page.getByText("No milestones yet.")).toBeVisible();
});
