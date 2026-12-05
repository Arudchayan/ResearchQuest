import { expect, test } from "@playwright/test";
import { buildDemoTables } from "../src/lib/demoData";
import { enableDemoMode, gotoDemoView } from "./a11y";

const responsiveViewports = [
  { width: 320, height: 720 },
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 900 },
] as const;

test.describe("responsive reflow", () => {
  for (const viewport of [
    { width: 1357, height: 936 },
    { width: 1280, height: 540 },
  ]) {
    test(`keeps desktop account controls in view at ${viewport.width}×${viewport.height}`, async ({ page, context }) => {
      await enableDemoMode(context);
      const tables = buildDemoTables();
      const papers = tables.papers ?? [];
      const paper = papers[0];
      if (!paper) throw new Error("The sidebar regression needs a seeded paper");
      tables.papers = [
        ...papers,
        ...Array.from({ length: 24 }, (_, i) => ({
          ...paper,
          id: `sidebar-fixture-paper-${i}`,
          title: `Sidebar fixture paper ${i}`,
        })),
      ];
      await context.addInitScript((seed) => {
        localStorage.setItem("rq_demo_tables_v1", seed);
      }, JSON.stringify(tables));
      await page.setViewportSize(viewport);
      await gotoDemoView(page, "/papers");
      await expect(page.getByRole("heading", { name: "Research Library" })).toBeVisible();

      const sidebar = page.getByRole("complementary", { name: "Sidebar", exact: true });
      const profile = sidebar.getByRole("button", { name: "User profile", exact: true });
      const data = sidebar.getByRole("button", { name: "Data & Backup", exact: true });
      const signOut = sidebar.getByRole("button", { name: "Sign Out", exact: true });
      for (const control of [profile, data, signOut]) {
        await expect(control).toBeInViewport({ ratio: 1 });
      }
      const main = page.getByRole("main");
      await expect(main).toHaveJSProperty("scrollTop", 0);
      if (viewport.height === 936) {
        // Use a real pointer at the visible control; locator.click may scroll it into view.
        const box = await profile.boundingBox();
        expect(box).not.toBeNull();
        await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
      } else {
        await profile.focus();
        await page.keyboard.press("Enter");
      }
      await expect(page.getByRole("dialog", { name: "Researcher profile" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(main).toHaveJSProperty("scrollTop", 0);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      await data.click();
      await expect(page.getByRole("dialog", { name: "Data Management" })).toBeVisible();
      await page.getByRole("button", { name: "Close data management" }).click();

      await sidebar.getByRole("link", { name: "Notes", exact: true }).click();
      const notesList = main.getByRole("complementary", { name: "Notes list", exact: true });
      await expect(notesList.getByRole("searchbox", { name: "Search notes", exact: true })).toBeVisible();
      await expect(profile).toBeInViewport({ ratio: 1 });

      await sidebar.getByRole("link", { name: "Today", exact: true }).click();
      await expect(page.getByRole("region", { name: "Today", exact: true })).toBeVisible();
      if (viewport.height === 540) {
        await expect.poll(() => page.getByRole("main").evaluate((element) => {
          element.scrollTop = element.scrollHeight;
          return element.scrollTop;
        })).toBeGreaterThan(0);
      }
      await expect(profile).toBeInViewport({ ratio: 1 });
      await expect(data).toBeInViewport({ ratio: 1 });
      await expect(signOut).toBeInViewport({ ratio: 1 });
    });
  }

  for (const viewport of responsiveViewports) {
    test(`does not horizontally overflow at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto("/");

      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    });
  }

  test("does not horizontally overflow at 200%-zoom-equivalent width", async ({
    page,
    context,
  }) => {
    await enableDemoMode(context);
    // 200% browser zoom on a 1280px screen == a 640 CSS-px layout viewport,
    // emulated with viewport width instead of the non-standard style.zoom.
    await page.setViewportSize({ width: 640, height: 900 });
    await gotoDemoView(page, "/tasks");
    await expect(
      page.getByRole("heading", { name: "Task Manager" }),
    ).toBeVisible({ timeout: 15_000 });

    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(640);
  });
});
