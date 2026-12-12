import { expect, test } from "@playwright/test";
import { AXE_THEMES, enableDemoMode, expectAxeTheme, expectNoAxeViolations, gotoDemoView } from "./a11y";

for (const theme of AXE_THEMES) {
  test.describe(`Insights · ${theme}`, () => {
    test.use({ colorScheme: theme, viewport: { width: theme === "light" ? 1280 : 360, height: 800 } });

    test("opens through navigation and shows the demo counts in accessible tables", async ({ page, context }, testInfo) => {
      await enableDemoMode(context);
      await gotoDemoView(page, "/tasks");
      if (theme === "dark") await page.getByRole("button", { name: "Library", exact: true }).click();
      await page.getByRole("link", { name: "Insights", exact: true }).click();
      await expect(page).toHaveURL(/\/insights$/);
      await expect(page).toHaveTitle("Insights | ResearchQuest");
      await expectAxeTheme(page, theme);
      const opening = async (name: string) => {
        const chart = page.getByRole("region", { name, exact: true });
        await chart.locator("summary").focus();
        await page.keyboard.press("Enter");
        return chart.getByRole("table", { name });
      };
      await expect((await opening("Paper reading status")).getByRole("row", { name: /^Read 2$/ })).toBeVisible();
      await expect((await opening("Focus time")).getByRole("row").last()).toContainText("125");
      await expect((await opening("Focus by topic")).getByRole("row", { name: /Memory.*60/ })).toBeVisible();
      await page.getByLabel("Weekly date range").selectOption("4");
      await expect((await opening("Notes created")).getByRole("row")).toHaveCount(5);
      await expect(page.getByRole("region", { name: "Focus time" })).toBeVisible();
      await expectNoAxeViolations(page, { testInfo });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    });
  });
}
