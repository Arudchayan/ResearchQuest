import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("manages goals by keyboard and round-trips both goal sources through Data & Backup", async ({ context, page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await enableDemoMode(context);
  await gotoDemoView(page, "/");
  await page.getByRole("button", { name: "Go to full workspace" }).click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  const goals = page.getByRole("region", { name: "Research Goals" });
  await expect(goals.locator("progress").first()).toBeVisible();
  await goals.getByRole("button", { name: "Add goal" }).press("Enter");
  const form = page.getByRole("dialog", { name: "Add research goal" });
  await expect(form.getByLabel("Title")).toBeFocused();
  expect((await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations).toEqual([]);
  await form.getByLabel("Title").fill("Fixture reading plan");
  await form.getByLabel("Target", { exact: true }).fill("20");
  await form.getByLabel("Progress", { exact: true }).fill("2");
  await form.getByRole("button", { name: "Save goal" }).press("Enter");
  await expect(goals.getByRole("heading", { name: "Fixture reading plan" })).toBeVisible();
  await expect(goals.getByRole("button", { name: "Add goal" })).toBeFocused();

  await goals.getByRole("button", { name: "Manage goals" }).press("Enter");
  const edit = goals.getByRole("button", { name: "Edit Fixture reading plan" });
  await edit.press("Enter");
  const editing = page.getByRole("dialog", { name: "Edit research goal" });
  await editing.getByLabel("Progress source").selectOption("papers_added");
  await editing.getByRole("button", { name: "Save goal" }).press("Enter");
  await expect(edit).toBeFocused();
  await expect(goals.getByText("Papers added since goal creation")).toBeVisible();

  await goals.getByRole("button", { name: "Complete Fixture reading plan" }).press("Enter");
  await expect(goals.getByRole("button", { name: "Reopen Fixture reading plan" })).toBeVisible();
  await goals.getByRole("button", { name: "Archive Fixture reading plan" }).press("Enter");
  await expect(goals.getByText(/Archived · Papers added/)).toBeVisible();

  // Open the dashboard's backup entry from the phone navigation.
  const openNav = page.getByRole("button", { name: /open sidebar/i });
  const backupButton = page.getByRole("button", { name: "Data & Backup" });
  const closeNav = page.getByRole("button", { name: "Close sidebar" });
  if (await openNav.isVisible()) await openNav.click();
  await backupButton.click();
  const data = page.getByRole("dialog", { name: "Data Management" });
  const [download] = await Promise.all([page.waitForEvent("download"), data.getByRole("button", { name: /Download Backup/ }).press("Enter")]);
  const json = await readFile((await download.path())!);
  const backup = JSON.parse(json.toString());
  expect(backup.researchGoals).toEqual(expect.arrayContaining([
    expect.objectContaining({ title: "Fixture reading plan", progress_source: "papers_added", target_value: 20, status: "archived" }),
    expect.objectContaining({ progress_source: "manual" }),
  ]));
  await data.getByRole("button", { name: "Close data management" }).click();
  await expect(data).toBeHidden();
  if (await closeNav.isVisible()) {
    await page.keyboard.press("Escape");
    await expect(closeNav).toBeHidden();
  }

  await goals.getByRole("button", { name: "Delete Fixture reading plan" }).click();
  await expect(goals.getByRole("heading", { name: "Fixture reading plan" })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(goals.getByRole("heading", { name: "Fixture reading plan" })).toBeVisible();
  await goals.getByRole("button", { name: "Delete Fixture reading plan" }).click();
  await expect(goals.getByRole("heading", { name: "Fixture reading plan" })).toHaveCount(0);

  if (await openNav.isVisible()) await openNav.click();
  await backupButton.click();
  await data.getByRole("tab", { name: "Import Data" }).press("Enter");
  await data.getByLabel("Select a ResearchQuest JSON backup").setInputFiles({ name: "goals.json", mimeType: "application/json", buffer: json });
  await expect(data.getByRole("heading", { name: "Import preview" })).toBeVisible();
  await expect(data.getByRole("checkbox", { name: /Research goals.*2 found/ })).toBeChecked();
  await data.getByRole("checkbox", { name: /Projects and Milestones/ }).uncheck();
  await data.getByRole("button", { name: /Import 1 new record/ }).press("Enter");
  await expect(data.getByText("Import complete")).toBeVisible();
  await data.getByRole("button", { name: "Done" }).click();
  await expect(data).toBeHidden();
  if (await closeNav.isVisible()) {
    await page.keyboard.press("Escape");
    await expect(closeNav).toBeHidden();
  }
  await expect(goals.getByRole("heading", { name: "Fixture reading plan" })).toHaveCount(1);
});

test("palette quick export includes the same persisted owner goals", async ({ context, page }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/");
  await page.getByRole("button", { name: "Go to full workspace" }).click();
  const goals = page.getByRole("region", { name: "Research Goals" });
  await expect(goals.getByRole("heading", { name: "Summarize my reading list" })).toBeVisible();
  const search = page.getByRole("button", { name: "Search or type a command", exact: true });
  await search.click();
  const input = page.getByRole("combobox", { name: "Command Menu" });
  await input.fill("Quick Export All Data");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("option", { name: "Quick Export All Data", exact: true }).click(),
  ]);
  const payload = JSON.parse(await readFile((await download.path())!, "utf8"));
  expect(payload.researchGoals).toMatchObject([{
    id: "8269ac33-87c9-4b0a-8e5d-4b4110f3384e", progress_source: "manual", progress: 4,
  }]);
});

test("a goal whose ID belongs to another account is restored as a copy, and theirs stays untouched", async ({ context, page }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/");
  await page.getByRole("button", { name: "Go to full workspace" }).click();
  const alreadyUsedId = "2734c7db-c8f4-47d7-b800-fe44b0c43315";
  const newId = "a67ab316-2e2b-40eb-aaf7-ba93ed0262b6";
  const record = (id: string, title: string) => ({
    id, user_id: "synthetic-other-owner", title, description: null, target_date: null,
    target_value: 10, progress: 2, progress_source: "manual", status: "active",
    created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z",
  });
  await page.evaluate(async (fixture) => {
    const modulePath = "/src/lib/demoSupabase.ts";
    const { demoSupabase } = await import(modulePath);
    await demoSupabase.from("research_goals").insert(fixture);
  }, record(alreadyUsedId, "Other owner's untouched goal"));
  await page.getByRole("button", { name: "Data & Backup" }).click();
  const data = page.getByRole("dialog", { name: "Data Management" });
  await data.getByRole("tab", { name: "Import Data" }).click();
  await data.getByLabel("Select a ResearchQuest JSON backup").setInputFiles({
    name: "goals.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({
      metadata: { appName: "ResearchQuest", version: "1.0" }, notes: [], ideas: [], papers: [], tasks: [], topics: [],
      researchGoals: [record(alreadyUsedId, "Goal restored as a copy"), record(newId, "New imported goal")],
    })),
  });
  await data.getByRole("button", { name: "Import 2 new records" }).click();
  await expect(data.getByText("Added 2 records. Skipped 0 records with IDs already in use.")).toBeVisible();
  await data.getByRole("button", { name: "Done" }).click();
  const goals = page.getByRole("region", { name: "Research Goals" });
  await expect(goals.getByRole("heading", { name: "New imported goal" })).toBeVisible();
  await expect(goals.getByRole("heading", { name: "Goal restored as a copy" })).toBeVisible();
  await expect(goals.getByRole("heading", { name: "Other owner's untouched goal" })).toHaveCount(0);
  expect(await page.evaluate(async (id) => {
    const modulePath = "/src/lib/demoSupabase.ts";
    const { demoSupabase } = await import(modulePath);
    const { data: rows } = await demoSupabase.from("research_goals").select("id,user_id,title").eq("id", id);
    return rows;
  }, alreadyUsedId)).toEqual([
    { id: alreadyUsedId, user_id: "synthetic-other-owner", title: "Other owner's untouched goal" },
  ]);
});
