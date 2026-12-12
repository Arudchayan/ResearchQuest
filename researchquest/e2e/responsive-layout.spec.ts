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

test.describe("mobile workspace drawer", () => {
  test.use({ hasTouch: true });

  for (const [width, height] of [[844, 390], [667, 375], [844, 550], [320, 568]]) {
    test(`reaches every destination at ${width}×${height}`, async ({ page, context }) => {
      await enableDemoMode(context);
      await page.setViewportSize({ width, height });
      await gotoDemoView(page, "/topics/topic-ai-agents");
      await page.getByRole("button", { name: /Go to full workspace/i }).click();
      const open = page.getByRole("button", { name: "Open sidebar" });
      const drawer = page.getByRole("dialog", { name: "Main navigation" });
      const links = drawer.getByRole("navigation").getByRole("link");

      await open.tap();
      const paths = await links.evaluateAll(nodes => nodes.map(node => node.getAttribute("href")));
      expect(paths).toEqual(["/", "/tasks", "/focus", "/notes", "/papers", "/ideas", "/topics", "/feeds", "/insights"]);
      await page.keyboard.press("Escape");
      await expect(open).toBeFocused();
      await open.tap();
      await page.touchscreen.tap(width - 4, height / 2);
      await expect(drawer).toBeHidden();
      await expect(open).toBeFocused();

      for (const method of ["keyboard", "touch"]) {
        for (const [index, path] of paths.entries()) {
          await open.tap();
          const link = links.nth(index);
          if (method === "keyboard") {
            await expect(drawer.getByRole("button", { name: "Close sidebar" })).toBeFocused();
            await page.keyboard.press("Tab"); // Search
            for (let i = 0; i <= index; i++) await page.keyboard.press("Tab");
            await expect(link).toBeFocused();
            expect(await link.evaluate(node => {
              const { x, y, width, height } = node.getBoundingClientRect();
              return node.contains(document.elementFromPoint(x + width / 2, y + height / 2));
            })).toBe(true);
            await page.keyboard.press("Enter");
          } else {
            await link.tap();
          }
          await expect(drawer).toBeHidden();
          await expect(page).toHaveURL(url => url.pathname === path);
        }
      }
    });
  }
});
