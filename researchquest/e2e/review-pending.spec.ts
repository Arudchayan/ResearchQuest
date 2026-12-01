import { expect, test } from "@playwright/test";
import { buildDemoTables } from "../src/lib/demoData";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

for (const activation of ["pointer", "keyboard"] as const) {
  test(`Review opens the counted pending queue via ${activation}`, async ({ page }) => {
    const tasks = buildDemoTables().tasks;
    const pending = tasks.filter((task) => !task.completed).length;
    const completed = tasks.length - pending;
    expect(pending).toBeGreaterThan(0);
    expect(completed).toBeGreaterThan(0);

    await gotoDemoView(page, "/tasks");
    await page.getByRole("link", { name: "Today", exact: true }).click();
    const todayUrl = page.url();
    const review = page.getByRole("button", { name: `Review ${pending} tasks`, exact: true });
    if (activation === "pointer") await review.click();
    else await review.press("Enter");

    const all = page.getByRole("button", { name: /^all$/i });
    const openRows = page.getByRole("button", { name: "Mark task as complete", exact: true });
    const doneRows = page.getByRole("button", { name: "Mark task as incomplete", exact: true });
    await expect(page.getByRole("button", { name: /^pending$/i })).toHaveAttribute("aria-pressed", "true");
    await expect(openRows).toHaveCount(pending);
    await expect(doneRows).toHaveCount(0);
    await all.click();
    await expect(all).toHaveAttribute("aria-pressed", "true");
    await expect(openRows).toHaveCount(pending);
    await expect(doneRows).toHaveCount(completed);
    await page.goBack();
    await expect(page).toHaveURL(todayUrl);
    await expect(review).toBeVisible();
    await page.getByRole("link", { name: "Tasks", exact: true }).click();
    await expect(all).toHaveAttribute("aria-pressed", "true");
    await expect(doneRows).toHaveCount(completed);
  });
}

test("Today disables review when all tasks are complete", async ({ context, page }) => {
  const tables = buildDemoTables();
  for (const task of tables.tasks) task.completed = true;
  await context.addInitScript((seed) => localStorage.setItem("rq_demo_tables_v1", seed), JSON.stringify(tables));
  await gotoDemoView(page, "/tasks");
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await expect(page.getByRole("button", { name: "No pending tasks" })).toBeDisabled();
});
