import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context, page }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  await expect(page.locator("[data-task-id]").first()).toBeVisible();
});

const card = (page: Page, title: string) =>
  page.locator("[data-task-id]").filter({ has: page.getByRole("heading", { name: title, exact: true }) });

async function createTask(page: Page, title: string, dueDate = "") {
  await page.getByRole("button", { name: "New Task", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "New Task" });
  await dialog.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  if (dueDate) await dialog.getByLabel("Due Date").fill(dueDate);
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(dialog).toBeHidden();
}

test("due filters and the view survive a reload until reset", async ({ page }) => {
  await createTask(page, "Range inside", "2031-03-31");
  await createTask(page, "Range outside", "2031-04-01");
  await createTask(page, "Range undated");

  const due = page.getByLabel("Filter by due date");
  await due.selectOption("range");
  await page.getByLabel("Due from").fill("2031-03-01");
  await page.getByLabel("Due to").fill("2031-03-31");
  await expect(page.locator("[data-task-id]")).toHaveCount(1);
  await expect(card(page, "Range inside")).toBeVisible();

  await page.getByLabel("Sort by").selectOption("priority");
  await page.getByRole("button", { name: "Compact layout" }).click();
  await page.reload();
  await expect(due).toHaveValue("range");
  await expect(page.getByLabel("Due to")).toHaveValue("2031-03-31");
  await expect(page.getByLabel("Sort by")).toHaveValue("priority");
  await expect(page.getByRole("button", { name: "Compact layout" })).toHaveAttribute("aria-pressed", "true");

  await due.selectOption("none");
  await expect(card(page, "Range undated")).toBeVisible();
  await expect(card(page, "Range inside")).toHaveCount(0);

  await page.getByRole("button", { name: "Reset view" }).press("Enter");
  await expect(page.getByLabel("Search tasks")).toBeFocused();
  await expect(due).toHaveValue("any");
  await page.reload();
  await expect(page.getByLabel("Sort by")).toHaveValue("due_date");
  await expect(page.getByRole("button", { name: "Reset view" })).toHaveCount(0);
});

test("the calendar file holds the dated tasks on their own days", async ({ page }) => {
  await createTask(page, "Exam; part 1", "2031-03-31");
  await createTask(page, "Essay, draft", "2031-12-31");
  await createTask(page, "Someday");
  await page.getByLabel("Search tasks").fill("2031-");
  await createTask(page, "Hidden by search", "2032-01-01");

  await page.getByRole("button", { name: "Export" }).click();
  await expect(page.getByRole("menuitemradio", { name: "Shown tasks (2)" })).toHaveAttribute("aria-checked", "true");
  const pending = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Calendar (.ics)" }).click();
  const file = await pending;
  expect(file.suggestedFilename()).toMatch(/^research-tasks-shown-.*\.ics$/);
  const text = await readFile(await file.path(), "utf8");
  expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  expect(text).toContain("SUMMARY:Exam\\; part 1\r\n");
  expect(text).toContain("DTSTART;VALUE=DATE:20311231\r\nDTEND;VALUE=DATE:20320101\r\n");

  await page.getByLabel("Search tasks").fill("");
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByRole("menuitemradio", { name: /^All tasks/ }).click();
  const all = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: "Calendar (.ics)" }).click();
  await all;
  await expect(page.getByText(/undated tasks? left out/).first()).toBeVisible();
});

test("an opened task hidden by filters can be revealed, by keyboard, at phone width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createTask(page, "Reveal fixture");
  const id = await card(page, "Reveal fixture").getAttribute("data-task-id");
  await page.goto(`/tasks/${id}`);
  await expect(card(page, "Reveal fixture")).toHaveClass(/ring-2/);

  await page.getByRole("button", { name: "completed", exact: true }).click();
  await page.getByLabel("Search tasks").fill("nothing matches");
  await expect(page.getByText("“Reveal fixture” is hidden by your filters.")).toBeVisible();
  await page.getByRole("button", { name: "Reveal selected task" }).press("Enter");
  await expect(card(page, "Reveal fixture")).toBeVisible();
  await expect(page.getByLabel("Search tasks")).toHaveValue("nothing matches");
  await expect(page.getByRole("button", { name: "completed", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("a bulk edit changes only the tasks selected by keyboard, and can be undone", async ({ page }) => {
  for (const title of ["Bulk one", "Bulk two", "Bulk three"]) await createTask(page, title);
  await page.getByLabel("Search tasks").fill("Bulk ");
  await expect(page.locator("[data-task-id]")).toHaveCount(3);

  await page.getByRole("button", { name: "Select tasks" }).press("Enter");
  await page.getByRole("checkbox", { name: "Select task: Bulk one" }).press("Space");
  await page.getByRole("checkbox", { name: "Select task: Bulk three" }).press("Space");
  await page.getByLabel("New priority").selectOption("high");
  await page.getByRole("button", { name: "Review change" }).press("Enter");
  const preview = page.getByRole("alertdialog", { name: "Change priority on 2 tasks?" });
  await expect(preview).toContainText("Bulk one");
  await preview.getByRole("button", { name: "Apply change" }).press("Enter");

  await expect(page.getByRole("alert").filter({ hasText: "2 tasks updated." })).toBeVisible();
  await expect(card(page, "Bulk one").getByText("high", { exact: true })).toBeVisible();
  await expect(card(page, "Bulk two").getByText("medium", { exact: true })).toBeVisible();
  await expect(card(page, "Bulk three").getByText("high", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(card(page, "Bulk one").getByText("medium", { exact: true })).toBeVisible();
  await expect(card(page, "Bulk three").getByText("medium", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Done selecting" }).press("Enter");
  await expect(page.getByRole("button", { name: "Select tasks" })).toBeFocused();
});

test("a large backlog lists a page at a time and still opens a distant task", async ({ page }) => {
  await createTask(page, "Backlog seed");
  await page.waitForFunction(() => localStorage.getItem("rq_demo_tables_v1")?.includes("Backlog seed"));
  await page.evaluate(() => {
    const tables = JSON.parse(localStorage.getItem("rq_demo_tables_v1")!);
    const seed = tables.tasks.find((task: { title: string }) => task.title === "Backlog seed");
    for (let i = 0; i < 300; i++) {
      const number = String(i).padStart(4, "0");
      tables.tasks.push({ ...seed, id: `00000000-0000-4000-8000-00000000${number}`, title: `Backlog ${number}`, due_date: "2040-01-01" });
    }
    localStorage.setItem("rq_demo_tables_v1", JSON.stringify(tables));
  });
  await page.goto("/tasks/00000000-0000-4000-8000-000000000250");
  await expect(card(page, "Backlog 0250")).toBeInViewport();
  await expect(page.locator("[data-task-id]")).toHaveCount(101);
  await expect(page.getByText(/^Showing 100 of 3\d\d tasks$/)).toBeVisible();

  await page.getByRole("button", { name: "Show 100 more" }).press("Enter");
  await expect(page.locator("[data-task-id]")).toHaveCount(201);
  await expect(page.locator('[data-task-list] [data-task-action="toggle"]').nth(100)).toBeFocused();
});

test("an old completed task opens from its link, and older ones load on demand", async ({ page }) => {
  await createTask(page, "History seed");
  await page.waitForFunction(() => localStorage.getItem("rq_demo_tables_v1")?.includes("History seed"));
  await page.evaluate(() => {
    const tables = JSON.parse(localStorage.getItem("rq_demo_tables_v1")!);
    const seed = tables.tasks.find((task: { title: string }) => task.title === "History seed");
    for (let i = 0; i < 150; i++) {
      const number = String(i).padStart(4, "0");
      tables.tasks.push({
        ...seed, id: `00000000-0000-4000-8000-00000000${number}`, title: `History ${number}`, completed: true,
        updated_at: new Date(Date.UTC(2020, 0, 1) - i * 1_000).toISOString(),
      });
    }
    localStorage.setItem("rq_demo_tables_v1", JSON.stringify(tables));
  });
  await page.goto("/tasks/00000000-0000-4000-8000-000000000149");
  await expect(card(page, "History 0149")).toBeInViewport();
  await expect(page.getByText(/^Overall: \d+ open, at least \d+ completed$/)).toBeVisible();

  const older = page.getByRole("button", { name: "Load older completed tasks" });
  await older.press("Enter");
  await expect(page.getByRole("button", { name: "All older items loaded" })).toBeFocused();
  await expect(page.getByText(/^Overall: 15\d of \d+ tasks completed$/)).toBeVisible();
});
