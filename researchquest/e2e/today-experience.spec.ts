import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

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

  const move = today.getByRole("button", { name: /^Move Update portfolio research narrative to tomorrow, .*12/ });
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
