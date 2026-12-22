import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
});

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test(`a cold Today link scrolls and focuses after the lazy route mounts (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await gotoDemoView(page, "/dashboard#today-heading");

    const heading = page.getByRole("heading", { name: "Today", exact: true });
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport({ ratio: 0.99 });
    await expect.poll(() => page.locator("#main-content").evaluate((main) => Math.max(main.scrollTop, window.scrollY))).toBeGreaterThan(0);
    await page.keyboard.press("Tab");
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest('section[aria-labelledby="today-heading"]') !== null)).toBe(true);
  });
}

test("soft navigation resolves Today without a document reload", async ({ page }) => {
  await gotoDemoView(page, "/topics");
  await page.evaluate(() => {
    document.body.dataset.navigationProbe = "same-document";
    const link = document.createElement("a");
    link.href = "/dashboard#today-heading";
    link.textContent = "Open Today section";
    document.body.prepend(link);
  });
  const link = page.getByRole("link", { name: "Open Today section" });
  await link.focus();
  await link.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-navigation-probe", "same-document");
  await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeFocused();
});

test("an unknown hash on a cold load leaves the route usable without stealing focus", async ({ page }) => {
  await gotoDemoView(page, "/dashboard#missing-section");
  await expect(page).toHaveURL(/#missing-section$/);
  const heading = page.getByRole("heading", { name: "Today", exact: true });
  await expect(heading).toBeVisible();
  await expect(heading).not.toBeFocused();
  const input = page.getByRole("textbox", { name: "Add what you will do today" });
  await input.fill("Still usable");
  await expect(input).toHaveValue("Still usable");
});

test("a cold link to another section scrolls to its heading and focuses it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoDemoView(page, "/dashboard#progress-heading");
  const heading = page.locator("#progress-heading");
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport({ ratio: 0.99 });
});
