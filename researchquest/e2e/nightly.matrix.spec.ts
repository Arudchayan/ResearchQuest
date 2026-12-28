import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView, seededTopicDetailHeading } from "./a11y";

/**
 * Nightly-only cross-browser receipt (item 97).
 *
 * Skipped by default so CI chromium stays fast. Runs when RQ_E2E_MATRIX=1,
 * which enables the extra Playwright projects (firefox, webkit,
 * mobile-chrome) in `playwright.config.ts`:
 *
 *   RQ_E2E_MATRIX=1 pnpm exec playwright test
 *   RQ_E2E_MATRIX=1 pnpm run test:e2e:matrix
 */
const MATRIX_ENABLED = process.env.RQ_E2E_MATRIX === "1";

test.describe("nightly cross-browser matrix", () => {
  test.skip(
    !MATRIX_ENABLED,
    "Matrix runs nightly with RQ_E2E_MATRIX=1 (CI chromium stays fast).",
  );

  test.beforeEach(async ({ context }) => {
    await enableDemoMode(context);
  });

  test("demo first-run loop renders", async ({ page }) => {
    await gotoDemoView(page, "/topics/topic-ai-agents");
    await expect(seededTopicDetailHeading(page)).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText(/Attention Is All You Need/i)).toBeVisible();
  });

  test("tasks view is interactive", async ({ page }) => {
    await gotoDemoView(page, "/tasks");
    await expect(
      page.getByRole("heading", { name: "Tasks", exact: true }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByRole("button", { name: "New task" }).first(),
    ).toBeVisible();
  });

  test("a Today task hands off to Focus and its run can be finished", async ({ page }) => {
    await page.clock.install();
    await gotoDemoView(page, "/dashboard");
    const handoff = page.getByRole("button", { name: /^Open in Focus: / }).first();
    await expect(handoff).toBeVisible({ timeout: 30_000 });
    const title = (await handoff.getAttribute("aria-label"))!.replace("Open in Focus: ", "");
    await handoff.click();

    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await page.getByRole("button", { name: "Start focus", exact: true }).click();
    await page.clock.fastForward(2 * 60_000);
    await page.getByRole("button", { name: "Finish early" }).click();
    await page.getByRole("button", { name: "Finish and record" }).click();
    await expect(page.getByText("2 MIN of 25 · No XP under 25 min")).toBeVisible();
    await expect(page.getByText("Session recorded")).toBeVisible();
  });
});
