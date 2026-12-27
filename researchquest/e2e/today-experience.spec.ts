import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { buildDemoTables } from "../src/lib/demoData";

async function openToday(page: Page) {
  await gotoDemoView(page, "/tasks");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Today", exact: true }).click();
  return page.getByRole("region", { name: "Today" });
}

async function add(today: ReturnType<Page["getByRole"]>, title: string) {
  await today.getByLabel("Add what you will do today").fill(title);
  await today.getByRole("button", { name: "Add", exact: true }).click();
  await expect(today.getByRole("button", { name: `Open task: ${title}` })).toBeVisible();
}

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

for (const width of [320, 390]) {
  test(`completion checkboxes have a 44px hit region clear of neighbours at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    const today = await openToday(page);
    await add(today, "A fairly long task title that has to share its row");
    const rows = today.locator("ol > li");
    for (const row of await rows.all()) {
      const hit = (await row.locator("label").boundingBox())!;
      expect(hit.width).toBeGreaterThanOrEqual(44);
      expect(hit.height).toBeGreaterThanOrEqual(44);
      for (const other of await row.locator("button, [draggable]").all()) {
        const box = (await other.boundingBox())!;
        const overlaps = box.x < hit.x + hit.width && hit.x < box.x + box.width &&
          box.y < hit.y + hit.height && hit.y < box.y + box.height;
        expect(overlaps).toBe(false);
      }
      const bounds = (await row.boundingBox())!;
      for (const button of await row.locator("button").all()) {
        const box = (await button.boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width);
      }
      expect((await row.getByRole("button", { name: /^Open task:/ }).boundingBox())!.width).toBeGreaterThan(60);
    }
  });
}

test("undoing a completion returns the task to its place", async ({ page }) => {
  const today = await openToday(page);
  for (const title of ["First pin", "Second pin", "Third pin"]) await add(today, title);
  const rows = today.getByRole("button", { name: /^Open task: (First|Second|Third) pin$/ });
  await today.getByRole("checkbox", { name: "Mark complete: Second pin" }).click();
  await expect(rows).toHaveText(["First pin", "Third pin"]);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(rows).toHaveText(["First pin", "Second pin", "Third pin"]);
  await expect(today.getByRole("checkbox", { name: "Mark complete: Second pin" })).not.toBeChecked();
});

test("an overdue task can move to tomorrow and back", async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 5, 10, 9, 0) });
  const today = await openToday(page);
  await add(today, "Persist the seeded tasks");
  await page.clock.setSystemTime(new Date(2026, 5, 11, 9, 0));
  await page.reload();
  // The first write persisted the seeded tasks, which are now overdue.

  const move = today.getByRole("button", { name: /^Move Read RAG paper and capture three takeaways to tomorrow, .*12/ });
  await move.click();
  await expect(move).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(move).toBeVisible();
});

test("a pin-only capture is offered for review the next day, not overdue", async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 5, 10, 9, 0) });
  const today = await openToday(page);
  await today.getByRole("checkbox", { name: "Set due date to today" }).uncheck();
  await add(today, "Sketch an idea");
  await page.clock.setSystemTime(new Date(2026, 5, 11, 9, 0));
  await page.reload();

  await expect(today.getByRole("button", { name: "Move Sketch an idea to tomorrow", exact: false })).toHaveCount(0);
  await today.getByText("Unfinished from an earlier day (1)").click();
  await today.getByRole("button", { name: "Add Sketch an idea to Today" }).click();
  await expect(today.getByRole("button", { name: "Open task: Sketch an idea" })).toBeVisible();
  await expect(today.getByRole("button", { name: "Open overdue task: Sketch an idea" })).toHaveCount(0);
});

test("a completed future-due pin stays out of the next morning, including after reload", async ({ page, context }) => {
  const title = "Finish Tuesday deliverable early";
  const tables = buildDemoTables();
  tables.tasks = [{ ...tables.tasks[0], id: "rollover-future", title, completed: false, due_date: "2026-06-09" }];
  await context.addInitScript((seed) => {
    if (!localStorage.getItem("rq_demo_tables_v1")) localStorage.setItem("rq_demo_tables_v1", seed);
  }, JSON.stringify(tables));
  await page.clock.install({ time: new Date(2026, 5, 8, 23, 55) });

  await gotoDemoView(page, "/tasks");
  await page.getByRole("button", { name: `Add to Today: ${title}` }).click();
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Today", exact: true }).click();
  const today = page.getByRole("region", { name: "Today" });
  const complete = today.getByRole("checkbox", { name: `Mark complete: ${title}` });
  const history = today.getByText(/^Completed today /);
  const finished = today.getByText(/Today's plan is finished/);
  await complete.click();
  await expect(history).toHaveText("Completed today (1)");
  await expect(finished).toBeVisible();

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(complete).not.toBeChecked();
  await expect(history).toHaveCount(0);
  await complete.click();
  await expect(history).toHaveText("Completed today (1)");
  await page.reload();
  await expect(history).toHaveText("Completed today (1)");

  const tomorrow = new Date(2026, 5, 9, 8, 0);
  await page.clock.fastForward(tomorrow.getTime() - await page.evaluate(() => Date.now()));
  await expect(history).toHaveCount(0);
  await expect(finished).toHaveCount(0);
  await expect(today.getByText(/Add what you'll do today/)).toBeVisible();

  await page.reload();
  await expect(today.getByText(/Add what you'll do today/)).toBeVisible();
  await expect(history).toHaveCount(0);
  await expect(finished).toHaveCount(0);
  await expect(complete).toHaveCount(0);
});

test("different Today completions survive a two-tab reload before receipt events arrive", async ({ page: first, context }) => {
  const alpha = "Compare the first sample";
  const beta = "Compare the second sample";
  const day = new Date(2026, 5, 8, 10);
  const tables = buildDemoTables();
  tables.tasks = [alpha, beta].map((title, index) => ({
    ...tables.tasks[0], id: `receipt-${index}`, title, completed: false, due_date: "2026-06-08",
  }));
  await context.addInitScript((seed) => {
    if (!localStorage.getItem("rq_demo_tables_v1")) localStorage.setItem("rq_demo_tables_v1", seed);
  }, JSON.stringify(tables));
  const second = await context.newPage();
  await Promise.all([first.clock.install({ time: day }), second.clock.install({ time: day })]);
  await second.addInitScript(() => {
    // Delay only the Today storage notifications; demo task writes still reconcile.
    window.addEventListener("storage", (event) => {
      if (event.key?.startsWith("researchquest-today-")) event.stopImmediatePropagation();
    }, { capture: true });
  });
  const [todayA, todayB] = await Promise.all([openToday(first), openToday(second)]);
  const mark = (today: typeof todayA, title: string) => today.getByRole("checkbox", { name: `Mark complete: ${title}` });
  await expect(mark(todayA, alpha)).toBeVisible();
  await expect(mark(todayB, beta)).toBeVisible();

  await mark(todayA, alpha).click();
  await expect(todayA.getByText("Completed today (1)")).toBeVisible();
  await mark(todayB, beta).click();
  await expect(mark(todayB, beta)).toHaveCount(0);
  await expect(todayB.getByText(/^Completed today /)).toBeVisible();
  await second.reload();
  await expect(todayB.getByText("Completed today (2)")).toBeVisible();
  await todayB.getByText("Completed today (2)").click();
  await expect(todayB.getByRole("button", { name: `Reopen ${alpha}` })).toBeVisible();
  await todayB.getByRole("button", { name: `Reopen ${beta}` }).click();
  await expect(mark(todayB, beta)).not.toBeChecked();
  await expect(todayB.getByText("Completed today (1)")).toBeVisible();
  await second.reload();
  await todayB.getByText("Completed today (1)").click();
  await expect(todayB.getByRole("button", { name: `Reopen ${alpha}` })).toBeVisible();
  await expect(todayB.getByRole("button", { name: `Reopen ${beta}` })).toHaveCount(0);
});
