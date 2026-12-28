import { writeFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import type { BrowserContext, Page, TestInfo } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";

/**
 * Shared accessibility + demo-mode helpers for the systematic axe sweep
 * (plan item 95). All specs run against the in-memory demo workspace so CI
 * needs no Supabase credentials and never writes to production.
 */

/** localStorage flag read by `src/lib/supabase.ts` at module load. */
export const DEMO_MODE_KEY = "rq_demo_mode";

export const AXE_LAYOUTS = [
  { name: "desktop", viewport: { width: 1280, height: 800 } },
  { name: "mobile", viewport: { width: 390, height: 844 } },
] as const;

export const AXE_THEMES = ["light", "dark"] as const;

export async function expectAxeTheme(page: Page, theme: typeof AXE_THEMES[number]) {
  await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${theme}\\b`));
}

/** Main product views covered by the systematic axe sweep. */
export const MAIN_VIEW_ROUTES = [
  "/topics",
  "/topics/topic-ai-agents",
  "/notes",
  "/papers",
  "/ideas",
  "/tasks",
  "/focus",
  "/feeds",
] as const;

/**
 * Enable demo mode for every page in this context. Must run before the first
 * `page.goto` — the app reads the flag once at module load.
 */
export async function enableDemoMode(
  context: BrowserContext,
): Promise<void> {
  await context.addInitScript((key: string) => {
    try {
      localStorage.setItem(key, "1");
    } catch {
      // Private browsing / disabled storage: specs will fail loudly below.
    }
  }, DEMO_MODE_KEY);
}

/** Navigate to a demo view and wait for the app shell to settle. */
export async function gotoDemoView(
  page: Page,
  path: string,
): Promise<void> {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await expect(page.locator("#main-content")).toBeVisible({ timeout: 30_000 });
}

/**
 * First-run topic detail title. The Topics split pane also renders the same
 * name as a list-row heading, so a bare getByRole('heading') is ambiguous.
 */
export function seededTopicDetailHeading(page: Page) {
  return page.locator("#main-content h2[data-view-heading]", { hasText: /^AI Agents for Research$/ });
}

export interface AxeScanOptions {
  /** axe rule ids to skip, with the reason documented at the call site. */
  disableRules?: string[];
  /** selectors to exclude from the scan. */
  exclude?: string[];
  testInfo?: TestInfo;
  /** Run only these rules (e.g. `["color-contrast"]` for a contrast sweep). */
  onlyRules?: string[];
}

type AxeViolation = Awaited<
  ReturnType<AxeBuilder["analyze"]>
>["violations"][number];

/** One-line-per-node rendering so CI logs pinpoint the offender. */
export function formatAxeViolations(violations: AxeViolation[]): string {
  return violations
    .map(
      (violation) =>
        `- [${violation.impact ?? "unknown"}] ${violation.id}: ${violation.help} (${violation.nodes.length} node(s))\n` +
        violation.nodes
          .map(
            (node) =>
              `    ${node.target.join(", ")}: ${(node.failureSummary ?? node.html).slice(0, 200)}`,
          )
          .join("\n"),
    )
    .join("\n");
}

/** Upper bound on waiting for animations before an axe scan. */
const ANIMATION_SETTLE_TIMEOUT_MS = 2_000;

/**
 * Wait for finite, progressing CSS animations/transitions to finish. Enter
 * animations (e.g. Radix dialogs' `animate-in` fade) leave text
 * part-transparent, so an axe scan taken mid-fade reports false
 * color-contrast violations under load.
 *
 * Only animations that will finish on their own are awaited: infinite ones
 * (spinners), paused ones and zero-rate ones are skipped. The wait is capped
 * at ANIMATION_SETTLE_TIMEOUT_MS; if the cap is hit, the scan still runs and
 * the animations still in flight are reported as a test annotation and a
 * console warning, so a later contrast failure can be traced to them.
 */
async function settleFiniteAnimations(
  page: Page,
  testInfo?: TestInfo,
): Promise<void> {
  const unsettled = await page.evaluate(async (timeoutMs) => {
    const progressing = document.getAnimations().filter((animation) => {
      const end = animation.effect?.getComputedTiming().endTime;
      return (
        animation.playState === "running" &&
        animation.playbackRate !== 0 &&
        typeof end === "number" &&
        Number.isFinite(end)
      );
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = await Promise.race([
      Promise.all(
        progressing.map((animation) => animation.finished.catch(() => undefined)),
      ).then(() => false),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(true), timeoutMs);
      }),
    ]);
    clearTimeout(timer);
    if (!timedOut) return [];
    return progressing
      .filter((animation) => animation.playState === "running")
      .map((animation) => {
        const target = (animation.effect as KeyframeEffect | null)?.target;
        const name =
          animation instanceof CSSAnimation
            ? animation.animationName
            : animation instanceof CSSTransition
              ? `transition:${animation.transitionProperty}`
              : animation.id || "animation";
        const where = target
          ? `${target.tagName.toLowerCase()}${target.id ? `#${target.id}` : ""}${
              typeof target.className === "string" && target.className
                ? `.${target.className.trim().split(/\s+/).slice(0, 3).join(".")}`
                : ""
            }`
          : "(no target)";
        const timing = animation.effect?.getComputedTiming();
        return `${name} on ${where} (progress ${timing?.progress ?? "?"}, rate ${animation.playbackRate})`;
      });
  }, ANIMATION_SETTLE_TIMEOUT_MS);

  if (unsettled.length > 0) {
    const description = `Animations still running after ${ANIMATION_SETTLE_TIMEOUT_MS} ms; axe scanned anyway: ${unsettled.join("; ")}`;
    testInfo?.annotations.push({ type: "axe-unsettled-animations", description });
    console.warn(description);
  }
}

/**
 * Full axe scan with the WCAG 2.1 AA tag set. Fails with a readable
 * violation list instead of a JSON blob.
 */
export async function expectNoAxeViolations(
  page: Page,
  options: AxeScanOptions = {},
): Promise<void> {
  let builder = new AxeBuilder({ page }).withTags([
    "wcag2a",
    "wcag2aa",
    "wcag21a",
    "wcag21aa",
  ]);
  if (options.onlyRules?.length) {
    builder = builder.withRules(options.onlyRules);
  }
  if (options.disableRules?.length) {
    builder = builder.disableRules(options.disableRules);
  }
  if (options.exclude?.length) {
    for (const selector of options.exclude) {
      builder = builder.exclude(selector);
    }
  }
  await settleFiniteAnimations(page, options.testInfo);
  const results = await builder.analyze();
  if (results.violations.length > 0 && options.testInfo) {
    const path = options.testInfo.outputPath("axe-violations.json");
    await writeFile(path, JSON.stringify(results.violations, null, 2));
    await options.testInfo.attach("axe-violations", {
      path,
      contentType: "application/json",
    });
  }
  expect(
    results.violations,
    `axe violations:\n${formatAxeViolations(results.violations)}`,
  ).toEqual([]);
}

/**
 * Press Tab `tabs` times and assert keyboard focus never leaves
 * `containerSelector` (focus-trap proof for dialogs/drawers).
 */
export async function assertFocusContained(
  page: Page,
  containerSelector: string,
  tabs: number,
): Promise<void> {
  for (let index = 0; index < tabs; index++) {
    await page.keyboard.press("Tab");
    const contained = await page.evaluate((selector) => {
      const container = document.querySelector(selector);
      return (
        container !== null &&
        document.activeElement !== null &&
        container.contains(document.activeElement)
      );
    }, containerSelector);
    expect(
      contained,
      `focus escaped ${containerSelector} after Tab #${index + 1}`,
    ).toBe(true);
  }
}
