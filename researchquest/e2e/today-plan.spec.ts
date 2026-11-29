import { expect, test } from "@playwright/test";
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
});
