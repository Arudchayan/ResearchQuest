import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context, page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
});

const newTask = (page: Page) => page.getByRole("button", { name: "New Task", exact: true }).first();
const card = (page: Page, title: string) =>
  page.locator("[data-task-id]").filter({ has: page.getByRole("heading", { name: title, exact: true }) });

async function createTask(page: Page, title: string) {
  await newTask(page).click();
  const dialog = page.getByRole("dialog", { name: "New Task" });
  await dialog.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(dialog).toBeHidden();
}

test("save and add another keeps the composer open for the next task", async ({ page }) => {
  await newTask(page).click();
  const dialog = page.getByRole("dialog", { name: "New Task" });
  const title = dialog.getByRole("textbox", { name: "Title", exact: true });
  for (const name of ["Batch one", "Batch two"]) {
    await title.fill(name);
    await dialog.getByRole("button", { name: "Save and add another" }).click();
    await expect(title).toHaveValue("");
    await expect(title).toBeFocused();
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(card(page, "Batch one")).toHaveCount(1);
  await expect(card(page, "Batch two")).toHaveCount(1);
});

test("a duplicate is unsaved until created, and its link opens it in another tab", async ({ context, page }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await createTask(page, "Link fixture");
  const more = page.getByRole("button", { name: "More actions: Link fixture" });

  await more.click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  const dialog = page.getByRole("dialog", { name: "Duplicate Task" });
  await expect(dialog.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Link fixture");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(more).toBeFocused();
  await expect(card(page, "Link fixture")).toHaveCount(1);

  await more.click();
  await page.getByRole("menuitem", { name: "Copy task link" }).click();
  await expect(page.getByText("Task link copied")).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const id = await card(page, "Link fixture").getAttribute("data-task-id");
  expect(new URL(link).pathname).toBe(`/tasks/${id}`);
  expect(link).not.toContain("fixture");

  const second = await context.newPage();
  await second.goto(link);
  await expect(card(second, "Link fixture")).toHaveClass(/ring-2/);
});

test("filters scope the totals and export, group the list, and clear in one step", async ({ page }) => {
  await expect(page.locator("[data-task-id]").first()).toBeVisible();
  const total = await page.locator("[data-task-id]").count();
  await createTask(page, "Scope fixture");
  await page.getByLabel("Search tasks").fill("Scope fixture");
  await expect(page.getByText("Shown by filters: 0 of 1 tasks completed")).toBeVisible();

  await page.getByRole("button", { name: "Export" }).click();
  await expect(page.getByRole("menuitemradio", { name: `All tasks (${total + 1})` })).toBeVisible();
  await page.getByRole("menuitemradio", { name: "Shown tasks (1)" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "JSON (.json)" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toContain("research-tasks-shown-");
  expect(JSON.parse(await readFile(await file.path(), "utf8"))).toHaveLength(1);

  await page.getByLabel("Group by").selectOption("category");
  await expect(page.getByRole("region", { name: "Unassigned" }).getByRole("heading", { name: "Scope fixture" })).toBeVisible();

  await page.getByLabel("Search tasks").fill("nothing matches this");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByLabel("Search tasks")).toBeFocused();
  await expect(page.locator("[data-task-id]")).toHaveCount(total + 1);
});

test("each new export defaults to shown tasks after an explicit All export", async ({ page }) => {
  await createTask(page, "Visible export fixture");
  await createTask(page, "Hidden export fixture");
  await page.getByLabel("Search tasks").fill("Visible export fixture");
  await expect(card(page, "Visible export fixture")).toBeVisible();
  await expect(card(page, "Hidden export fixture")).toHaveCount(0);
  const open = page.getByRole("button", { name: "Export", exact: true });
  const shown = page.getByRole("menuitemradio", { name: "Shown tasks (1)", exact: true });
  const all = page.getByRole("menuitemradio", { name: /^All tasks/ });
  const exportJson = async () => {
    const pending = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: "JSON (.json)" }).click();
    const file = await pending;
    return { name: file.suggestedFilename(), text: await readFile(await file.path(), "utf8") };
  };

  await open.click();
  await expect(shown).toHaveAttribute("aria-checked", "true");
  await all.click();
  await expect(all).toHaveAttribute("aria-checked", "true");
  const wide = await exportJson();
  expect(wide.name).toContain("research-tasks-all-");
  expect(wide.text).toContain("Hidden export fixture");

  await open.click();
  await expect(shown).toHaveAttribute("aria-checked", "true");
  const narrow = await exportJson();
  expect(narrow.name).toContain("research-tasks-shown-");
  expect(JSON.parse(narrow.text)).toHaveLength(1);
  expect(narrow.text).toContain("Visible export fixture");
  expect(narrow.text).not.toContain("Hidden export fixture");
});

test("keyboard focus follows the list as pending tasks are completed", async ({ page }) => {
  await createTask(page, "Zulu handoff one");
  await createTask(page, "Zulu handoff two");
  await page.getByRole("button", { name: "pending", exact: true }).click();
  await page.getByLabel("Search tasks").fill("Zulu handoff");
  const toggles = page.locator('[data-task-action="toggle"]');
  await expect(toggles).toHaveCount(2);

  await toggles.first().focus();
  await page.keyboard.press("Enter");
  await expect(toggles).toHaveCount(1);
  await expect(toggles.first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-empty-heading]")).toBeFocused();
});
