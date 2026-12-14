import { expect, test } from "@playwright/test";
import { buildDemoTables } from "../src/lib/demoData";
import { enableDemoMode, gotoDemoView } from "./a11y";

for (const [xp, level, percent, width] of [
  [0, 1, 0, 0],
  [136, 1, 27, 27.2],
  [499, 1, 99, 99.8],
  [500, 2, 0, 0],
]) {
  test(`Today and sidebar expose level progress at ${xp} XP`, async ({ browserName, context, page }) => {
    const tables = buildDemoTables();
    Object.assign(tables.user_profiles[0], { total_xp: xp, current_level: level });
    await enableDemoMode(context);
    await context.addInitScript((seed) => {
      localStorage.setItem("rq_demo_tables_v1", JSON.stringify(seed));
    }, tables);
    await gotoDemoView(page, "/tasks");
    await page.getByRole("link", { name: "Today", exact: true }).click();

    const name = `Level ${level} progress`;
    for (const section of [
      page.getByRole("region", { name: "Progress", exact: true }),
      page.getByRole("complementary", { name: "Sidebar", exact: true }),
    ]) {
      const bar = section.getByRole("progressbar", { name, exact: true });
      await expect(bar).toBeVisible();
      await expect(bar).toHaveAttribute("aria-valuenow", String(percent));
      await expect(bar).toHaveAttribute("aria-valuemin", "0");
      await expect(bar).toHaveAttribute("aria-valuemax", "100");
      expect(await bar.locator("div").evaluate((fill) => fill.style.width)).toBe(`${width}%`);
    }

    // Chromium exposes the numeric accessibility-tree value through CDP.
    if (browserName !== "chromium") return;
    const session = await context.newCDPSession(page);
    const { nodes } = await session.send("Accessibility.getFullAXTree");
    const bars = nodes.filter((node) =>
      node.role?.value === "progressbar" && node.name?.value === name
    );
    expect(bars.map((bar) => bar.value?.value)).toEqual([percent, percent]);
  });
}
