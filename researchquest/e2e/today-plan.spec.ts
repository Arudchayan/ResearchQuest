import { expect, test } from "@playwright/test";
import { buildDemoTables } from "../src/lib/demoData";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.describe("Today plan smoke", () => {
  test.beforeEach(async ({ context }) => {
    await enableDemoMode(context);
  });

  test("adds Today items, keeps their new order after reload, and starts Focus", async ({ page }) => {
    await gotoDemoView(page, "/tasks");

    await page.getByRole("link", { name: "Today" }).click();
    const today = page.getByRole("region", { name: "Today" });
    await expect(today.getByRole("heading", { name: "Today" })).toBeVisible({
      timeout: 15_000,
    });

    const title = "Gym session";
    const secondTitle = "Review field notes";
    for (const task of [title, secondTitle]) {
      await today.getByLabel("Add what you will do today").fill(task);
      await today.getByRole("button", { name: "Add", exact: true }).click();
      await expect(today.getByRole("button", { name: `Open task: ${task}` })).toBeVisible();
    }

    const addedTasks = today.getByRole("button", { name: /^Open task: (Gym session|Review field notes)$/ });
    await expect(addedTasks).toHaveText([title, secondTitle]);
    const rows = today.locator("li[draggable]");
    const firstRow = rows.filter({ hasText: title });
    const secondRow = rows.filter({ hasText: secondTitle });
    await secondRow.dragTo(firstRow);
    await expect(addedTasks).toHaveText([secondTitle, title]);
    await today.getByRole("button", { name: `Move ${title} up` }).press("Enter");
    await expect(addedTasks).toHaveText([title, secondTitle]);
    await today.getByRole("button", { name: `Move ${title} down` }).press("Enter");
    await expect(addedTasks).toHaveText([secondTitle, title]);
    await page.reload();
    await expect(addedTasks).toHaveText([secondTitle, title]);

    await today.getByRole("button", { name: `Start focus: ${title}` }).click();
    await expect(page).toHaveURL(/\/focus/);
    await expect(page.getByRole("heading", { name: title })).toBeVisible({
      timeout: 15_000,
    });
    const focusTargets = page.getByTitle(/^Focus on (Gym session|Review field notes)$/);
    await expect(focusTargets).toHaveCount(2);
    await expect(focusTargets.first()).toHaveAttribute("title", `Focus on ${secondTitle}`);
    await expect(focusTargets.last()).toHaveAttribute("aria-pressed", "true");
  });

  test("can start a Today task on mobile without scrolling past instructions and settings", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await gotoDemoView(page, "/tasks");
    const nav = page.getByRole("navigation", { name: "Primary" });
    await nav.getByRole("link", { name: "Today", exact: true }).click();
    const today = page.getByRole("region", { name: "Today" });
    await today.getByRole("button", { name: "Start focus: Read RAG paper and capture three takeaways" }).click();

    const start = page.getByRole("button", { name: "Start focus", exact: true });
    await expect(start).toBeEnabled();
    await expect(start).toBeInViewport({ ratio: 1 });
    const startBounds = (await start.boundingBox())!;
    expect(startBounds.y + startBounds.height).toBeLessThan((await nav.boundingBox())!.y);

    const tips = page.getByRole("button", { name: "Tips", exact: true });
    await expect(tips).toHaveAttribute("aria-expanded", "true");
    await tips.click();
    await expect(page.locator("#focus-tips")).toBeHidden();
    await tips.click();
    await expect(page.locator("#focus-tips")).toBeVisible();

    await start.click();
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  });

  test("Focus pauses on reload and records background completion once", async ({ page }) => {
    await page.clock.install();
    await gotoDemoView(page, "/tasks");
    await expect(page.getByRole("heading", { name: "Task Manager" })).toBeVisible();
    const tasks = page.getByRole("link", { name: "Tasks", exact: true });
    const focus = page.getByRole("link", { name: /^Focus( Studio)?$/ });
    const title = "Read RAG paper and capture three takeaways";
    const pause = page.getByRole("button", { name: "Pause", exact: true });
    const resume = page.getByRole("button", { name: "Continue", exact: true });
    const countdown = page.getByText(/^\d+:\d{2}$/).first();

    await page.getByRole("link", { name: "Today", exact: true }).click();
    await page.getByRole("button", { name: `Start focus: ${title}` }).click();
    await page.getByRole("button", { name: "Start focus", exact: true }).click();
    await expect(pause).toBeVisible();
    await expect(countdown).not.toHaveText("25:00");
    await tasks.click();
    await focus.click();
    await expect(pause).toBeVisible();

    await page.reload();
    await expect(resume).toBeVisible();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    const frozenTime = await countdown.textContent();
    await page.clock.runFor(1_500);
    await expect(countdown).toHaveText(frozenTime!);
    await resume.click();
    await expect(pause).toBeVisible();

    const sessionCount = () => page.evaluate(() => {
      const tables = JSON.parse(localStorage.getItem("rq_demo_tables_v2") ?? "{}");
      return (tables.focus_sessions ?? []).length;
    });
    // Seed rows live in memory until the first demo write flushes them.
    const expectedCount = (buildDemoTables()["focus_sessions"]?.length ?? 0) + 1;
    await tasks.click();
    await page.clock.fastForward(25 * 60 * 1000);
    await expect.poll(sessionCount).toBe(expectedCount);
    await focus.click();
    const complete = page.getByText("Session complete", { exact: true });
    await expect(complete).toBeVisible();

    await page.reload();
    await expect(complete).toBeVisible();
    expect(await sessionCount()).toBe(expectedCount);
  });
});
