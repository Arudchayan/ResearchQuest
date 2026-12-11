import { expect, test, type Locator } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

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
  });
}
