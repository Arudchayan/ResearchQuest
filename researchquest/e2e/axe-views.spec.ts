import { expect, test } from "@playwright/test";
import {
  AXE_LAYOUTS,
  AXE_THEMES,
  MAIN_VIEW_ROUTES,
  expectAxeTheme,
  enableDemoMode,
  expectNoAxeViolations,
  gotoDemoView,
} from "./a11y";

/**
 * Item 95 — systematic axe sweep over every main view.
 *
 * Replaces the previous ad-hoc coverage (six unit-level a11y tests) with a
 * repeatable WCAG 2.1 AA scan of each shipped route in the demo workspace.
 * Runs on chromium in CI; the nightly matrix (RQ_E2E_MATRIX=1) re-runs this
 * file on Firefox/WebKit/mobile via the extra Playwright projects.
 */
const routeHeadings = {
  "/topics": "Topics",
  "/topics/topic-ai-agents": "AI Agents for Research",
  "/notes": "Notes",
  "/papers": "Research Library",
  "/ideas": "Idea Board",
  "/tasks": "Task Manager",
  "/focus": "Focus Studio",
  "/feeds": "Feeds",
} satisfies Record<typeof MAIN_VIEW_ROUTES[number], string>;

for (const theme of AXE_THEMES) {
  for (const { name, viewport } of AXE_LAYOUTS) {
    test.describe(`systematic axe sweep · ${theme} · ${name}`, () => {
      test.use({ colorScheme: theme, viewport });
      test.beforeEach(async ({ context }) => {
        await enableDemoMode(context);
      });

      for (const route of MAIN_VIEW_ROUTES) {
        test(`no WCAG 2.1 AA violations on ${route}`, async ({ page }, testInfo) => {
          await gotoDemoView(page, route);
          await expect(page.locator("#main-content").getByRole("heading", {
            name: routeHeadings[route], exact: true,
          }).first()).toBeVisible();
          await expectAxeTheme(page, theme);
          await expectNoAxeViolations(page, { testInfo });
        });
      }
    });
  }
}
