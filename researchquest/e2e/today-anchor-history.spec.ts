import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

async function openLink(page: Page) {
  await page.evaluate(() => {
    const link = document.createElement("a");
    link.href = "/dashboard#today-heading";
    link.textContent = "Jump to Today";
    document.body.prepend(link);
  });
  const link = page.getByRole("link", { name: "Jump to Today" });
  await link.focus();
  await link.press("Enter");
}

test.beforeEach(async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 560 });
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
});

test("fresh focus and stable Back position on an anchored entry", async ({ page }) => {
  await gotoDemoView(page, "/feeds");
  await openLink(page);
  const heading = page.getByRole("heading", { name: "Today", exact: true });
  await expect(heading).toBeFocused();
  const main = page.locator("#main-content");
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));
  await main.evaluate(node => { node.scrollTop = 420; });
  await expect.poll(() => main.evaluate(node => Math.round(node.scrollTop))).toBe(420);
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Feeds", exact: true }).click();
  await expect(page).toHaveURL(/\/feeds$/);
  await page.goBack();
  await expect(heading).toBeVisible();
  await expect.poll(() => main.evaluate(node => Math.round(node.scrollTop))).toBe(420);
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));
  await expect.poll(() => main.evaluate(node => Math.round(node.scrollTop))).toBe(420);
  await expect(heading).not.toBeFocused();
});

test("wheel before the delayed Today chunk resolves cancels the automatic jump", async ({ page }) => {
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  let intercepted: () => void = () => {};
  const started = new Promise<void>(resolve => { intercepted = resolve; });
  // Built sites load the hashed chunk; the default dev-server run loads the source module.
  await page.route(/\/(assets\/Dashboard-[^/]*\.js|src\/components\/dashboard\/Dashboard\.tsx)(\?|$)/, async route => {
    intercepted();
    await gate;
    await route.continue();
  });
  await gotoDemoView(page, "/feeds");
  await openLink(page);
  await started;
  await expect(page.getByText("Loading view…", { exact: true })).toBeVisible();
  const main = page.locator("#main-content");
  const box = await main.boundingBox();
  if (!box) throw new Error("No main scroller");
  await page.mouse.move(box.x + 100, box.y + 150);
  await page.mouse.wheel(0, 160);
  // Flush the genuine browser wheel event before unblocking the route.
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  release();
  const heading = page.getByRole("heading", { name: "Today", exact: true });
  await expect(heading).toBeVisible();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));
  await expect(heading).not.toBeFocused();
  await expect.poll(() => main.evaluate(node => Math.round(node.scrollTop))).toBe(0);
});
