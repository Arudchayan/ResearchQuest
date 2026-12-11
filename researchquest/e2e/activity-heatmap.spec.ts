import { expect, test, type Locator } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.use({ hasTouch: true });

async function expectGrid(region: Locator) {
  await expect(region.getByRole("button")).toHaveCount(84);
  await expect(region.getByText("Demo workspace activity")).toBeVisible();
  await expect(region.getByText(/7 days with XP/)).toHaveText(/Current activity streak: 7 days/);
  expect(await region.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  const today = region.locator('button[tabindex="0"]');
  await expect(today).toHaveAccessibleName(/45 XP, level 2 of 4/);
  const newest = region.getByRole("button", { name: /45 XP, level 2 of 4/ });
  await newest.focus();
  await newest.press("ArrowLeft");
  await expect(newest).not.toBeFocused();
  await expect(region.locator('button[tabindex="0"]')).toBeFocused();
  await newest.focus();
  const days = region.getByRole("button");
  await region.evaluate(async (el) => {
    await Promise.allSettled((el.closest('[role="dialog"]') ?? el).getAnimations({ subtree: true })
      .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
      .map((animation) => animation.finished));
  });
  const targetArea = region.locator("[data-activity-targets]");
  expect(await targetArea.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  const geometry = await days.evaluateAll((buttons) => {
    const rects = buttons.map((button) => button.getBoundingClientRect());
    return {
      width: Math.min(...rects.map((rect) => rect.width)),
      height: Math.min(...rects.map((rect) => rect.height)),
      columnPitch: Math.min(...rects.slice(7).map((rect, i) => rect.x - rects[i].x)),
      rowPitch: Math.min(...rects.flatMap((rect, i) => i % 7 ? [rect.y - rects[i - 1].y] : [])),
    };
  });
  const context = await region.evaluate((node) => node.closest('[role="dialog"]') ? "Profile" : "Dashboard");
  console.log(`${context}: ${JSON.stringify(geometry)}`);
  const neighbor = days.nth(76);
  await neighbor.tap();
  await expect(neighbor).toHaveAttribute("tabindex", "0");
  await expect(neighbor).toHaveAccessibleName(/0 XP, level 0 of 4/);
  expect.soft(geometry.width, context).toBeGreaterThanOrEqual(24);
  expect.soft(geometry.height, context).toBeGreaterThanOrEqual(24);
  expect.soft(geometry.columnPitch, context).toBeGreaterThanOrEqual(24);
  expect.soft(geometry.rowPitch, context).toBeGreaterThanOrEqual(24);
  await newest.focus();
}

for (const width of [360, 1280]) {
  test(`activity works on Dashboard and Profile at ${width}px without a backend`, async ({ context, page }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    await page.route("https://example.supabase.co/**", (route) => route.abort());
    await enableDemoMode(context);
    await gotoDemoView(page, "/tasks");
    await page.getByRole("link", { name: "Today", exact: true }).click();
    const dashboard = page.getByRole("region", { name: "Research activity", exact: true });
    await expectGrid(dashboard);
    const dashboardImage = testInfo.outputPath(`dashboard-${width}.png`);
    await dashboard.screenshot({ path: dashboardImage });
    await testInfo.attach(`dashboard-${width}.png`, { path: dashboardImage, contentType: "image/png" });
    const profileButton = page.getByRole("button", { name: "User profile", exact: true }).first();
    if (!(await profileButton.isVisible())) {
      await page.getByRole("button", { name: "Open sidebar" }).click();
    }
    await profileButton.click();
    const profile = page.getByRole("dialog", { name: "Researcher profile", exact: true });
    const profileGrid = profile.getByRole("region", { name: "Research activity", exact: true });
    await expectGrid(profileGrid);
    const profileImage = testInfo.outputPath(`profile-${width}.png`);
    await profileGrid.screenshot({ path: profileImage });
    await testInfo.attach(`profile-${width}.png`, { path: profileImage, contentType: "image/png" });
    await page.keyboard.press("Escape");
    await expect(profile).toBeHidden();
    if (width < 1024) {
      await page.getByRole("button", { name: "Open sidebar" }).click();
      await profileButton.click();
    } else {
      await expect(profileButton).toBeFocused();
      await page.keyboard.press("Enter");
    }
    await expect(profile).toBeVisible();
  });
}

test("a temporary refresh error preserves the focused day and retries without resetting it", async ({ context, page }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  await page.getByRole("link", { name: "Today", exact: true }).click();
  const region = page.getByRole("region", { name: "Research activity", exact: true });
  const newest = region.getByRole("button", { name: /45 XP, level 2 of 4/ });
  await newest.focus();
  await newest.press("ArrowLeft");
  const olderDay = region.getByRole("button").nth(76);
  await expect(olderDay).toBeFocused();

  // Fail only the next history read. A synthetic demo row update triggers
  // the existing realtime path; no live server or account is used.
  await page.evaluate(async (modulePath) => {
    const { demoSupabase } = await import(modulePath) as typeof import("../src/lib/demoSupabase");
    const originalFrom = demoSupabase.from.bind(demoSupabase);
    demoSupabase.from = (table) => {
      const query = originalFrom(table);
      if (table === "daily_logs") {
        const select = query.select.bind(query);
        query.select = (...args) => {
          const builder = select(...args);
          if (args[0] === "date,xp_earned") {
            demoSupabase.from = originalFrom;
            Object.assign(builder, {
              then: (resolve: (value: unknown) => unknown) =>
                Promise.resolve({ data: null, error: { message: "Temporary synthetic failure" } }).then(resolve),
            });
          }
          return builder;
        };
      }
      return query;
    };
    await originalFrom("daily_logs").update({ xp_earned: 70 }).eq("id", "daily-00");
  }, "/src/lib/demoSupabase.ts");

  await expect(region.getByRole("status")).toContainText("Showing the last loaded activity");
  await expect(region.getByRole("button")).toHaveCount(84);
  await expect(olderDay).toBeFocused();
  await expect(newest).toBeVisible();

  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(region.getByRole("button", { name: /70 XP, level 3 of 4/ })).toBeVisible();
  await expect(region.getByRole("status")).toHaveCount(0);
  await expect(olderDay).toBeFocused();
  await expect(olderDay).toHaveAttribute("tabindex", "0");
});
