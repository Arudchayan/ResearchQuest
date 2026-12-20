import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("filtering and completing milestones keeps unsaved notes without saving them", async ({ page, context }) => {
  await enableDemoMode(context);
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await gotoDemoView(page, "/topics");
  await page.getByText("Projects", { exact: true }).click();
  await page.getByRole("textbox", { name: "New project" }).fill("Focus on open milestones");
  await page.getByRole("button", { name: "Add project" }).click();
  for (const title of ["Collect sources", "Write draft"]) {
    await page.getByRole("textbox", { name: "New milestone" }).fill(title);
    await page.getByRole("button", { name: "Add milestone" }).click();
    await expect(page.getByRole("checkbox", { name: title })).toBeVisible();
  }

  const first = page.getByRole("checkbox", { name: "Collect sources" });
  const second = page.getByRole("checkbox", { name: "Write draft" });
  const filter = page.getByRole("checkbox", { name: "Hide completed milestones" });
  await first.check();
  await expect(page.getByText("1 of 2 milestones complete")).toBeVisible();
  await page.getByLabel("Milestone note for Collect sources").click();
  const draftFor = (milestone: string) => page.getByRole("listitem").filter({
    has: page.getByRole("checkbox", { name: milestone, exact: true }),
  }).getByRole("textbox", { name: "Milestone note (optional)" });
  await draftFor("Collect sources").fill("First unsaved note");
  await filter.press("Space");
  await expect(first).toHaveCount(0);
  await expect(second).toBeVisible();
  await expect(page.getByText("1 of 2 milestones complete")).toBeVisible();

  await page.getByLabel("Milestone note for Write draft").click();
  await draftFor("Write draft").fill("Second unsaved note");
  await second.press("Space");
  await expect(page.getByText("No open milestones.", { exact: true })).toBeVisible();
  await expect(page.getByText("2 of 2 milestones complete")).toBeVisible();
  await expect(filter).toBeFocused();
  await filter.press("Space");
  await expect(first).toBeChecked();
  await expect(second).toBeChecked();
  await expect(draftFor("Collect sources")).toHaveValue("First unsaved note");
  await expect(draftFor("Write draft")).toHaveValue("Second unsaved note");

  await page.reload();
  await page.getByText("Projects", { exact: true }).click();
  await page.getByLabel("Research project").selectOption({ label: "Focus on open milestones" });
  await expect(filter).not.toBeChecked();
  await page.getByLabel("Milestone note for Collect sources").click();
  await page.getByLabel("Milestone note for Write draft").click();
  await expect(draftFor("Collect sources")).toHaveValue("");
  await expect(draftFor("Write draft")).toHaveValue("");
  await expect(first).toBeChecked();
  await expect(second).toBeChecked();
});
