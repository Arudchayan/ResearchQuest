import { readFile } from "node:fs/promises";
import { expect, test } from "./demoNetwork";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { chooseAccount } from "./shell";

test("a demo backup restores a new project and its completed milestone after Reset demo", async ({ context, page }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/topics");
  const disclosure = page.getByText("Projects", { exact: true });
  await disclosure.click();
  await page.getByRole("textbox", { name: "New project" }).fill("Backup project");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByRole("heading", { name: "Backup project" })).toBeVisible();
  await page.getByRole("textbox", { name: "New milestone" }).fill("Backup milestone");
  await page.getByRole("button", { name: "Add milestone" }).click();
  const milestone = page.getByRole("checkbox", { name: "Backup milestone" });
  await milestone.check();
  await expect(page.getByText("1 of 1 milestones complete")).toBeVisible();

  const dialog = page.getByRole("dialog", { name: "Data Management" });
  await chooseAccount(page, "Data and backup");
  const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: /^Download Backup/ }).click()]);
  const file = await readFile((await download.path())!);
  const payload = JSON.parse(file.toString());
  const saved = payload.researchProjects.find((row: { name: string }) => row.name === "Backup project");
  expect(saved.id).toMatch(/^research_projects-/);
  expect(payload.researchMilestones).toEqual(expect.arrayContaining([
    expect.objectContaining({ project_id: saved.id, title: "Backup milestone", completed: true }),
  ]));

  await dialog.getByRole("tab", { name: /Clear data/i }).click();
  await dialog.getByRole("button", { name: "Reset demo", exact: true }).click();
  await page.getByRole("alertdialog", { name: "Reset demo workspace" }).getByRole("button", { name: "Reset demo" }).click();
  await gotoDemoView(page, "/topics");
  await disclosure.click();
  await expect(page.getByRole("option", { name: "Backup project" })).toHaveCount(0);

  await chooseAccount(page, "Data and backup");
  await dialog.getByRole("tab", { name: "Import Data" }).click();
  await dialog.getByLabel("Select a ResearchQuest JSON backup").setInputFiles({ name: "demo-data.json", mimeType: "application/json", buffer: file });
  await expect(dialog.getByRole("checkbox", { name: "Projects and Milestones (2 projects, 3 milestones)" })).toBeChecked();
  await dialog.getByRole("button", { name: "Import selected backup" }).click();
  await expect(dialog.getByText("Import complete")).toBeVisible();
  await expect(dialog.getByText(/Added 2 records/)).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();

  await page.reload();
  await disclosure.click();
  await page.getByLabel("Research project").selectOption({ label: "Backup project" });
  await expect(milestone).toBeChecked();
  await expect(page.getByText("1 of 1 milestones complete")).toBeVisible();
});

// Expected to fail: proves the guard catches a call and aborts it before it leaves.
test.fail("a demo test that calls the production backend fails", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => fetch("https://example.supabase.co/rest/v1/notes").catch(() => {}));
});
