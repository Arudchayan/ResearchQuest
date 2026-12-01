import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const responsiveViewports = [
  { width: 320, height: 720 },
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 900 },
] as const;

test.describe("responsive reflow", () => {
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
      expect(paths).toHaveLength(8);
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
