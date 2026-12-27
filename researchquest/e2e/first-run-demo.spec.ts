import type { Page } from "@playwright/test";
import { expect, test } from "./demoNetwork";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { enableDemoMode, gotoDemoView, seededTopicDetailHeading } from "./a11y";

/**
 * First-run receipt: one real click of Use demo workspace must land the loop.
 * This replaces the old "Supabase configuration required" smoke as the e2e proof.
 */
const ARTIFACTS_DIR =
  process.env.RQ_FIRST_RUN_ARTIFACTS_DIR ??
  (process.env.CI ? "e2e/artifacts/first-run" : "/opt/cursor/artifacts");
const TOPIC_PATH = "/topics/topic-ai-agents";
const MEMORY_TOPIC_PATH = "/topics/topic-memory";

async function expectSeededFirstRunDoor(page: Page) {
  await expect(seededTopicDetailHeading(page)).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    page.getByText(/Retrieval-Augmented Generation/i),
  ).toBeVisible();
  await expect(page.getByText(/Attention Is All You Need/i)).toBeVisible();
  await expect(page.getByText(/Lost in the Middle: How/i)).toBeVisible();
  await expect(
    page.getByRole("region", { name: /Demo workspace/i }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Go to full workspace/i }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Exit demo/i }),
  ).toBeVisible();
  await expect(page.locator('[data-first-run="true"]')).toHaveCount(1);
  await expect(page.getByRole("link", { name: /^Today$/i })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Feeds$/i })).toHaveCount(0);
}

test.describe("first-run demo click", () => {
  test("first click of Use demo workspace lands seeded topic loop", async ({
    page,
    context,
  }) => {
    await context.clearCookies();
    await context.addInitScript(() => {
      try {
        localStorage.clear();
      } catch {
        // ignore
      }
    });
    mkdirSync(ARTIFACTS_DIR, { recursive: true });

    await page.goto("/", { waitUntil: "domcontentloaded" });

    // Prefer the static first-paint control; fall back to the React gate link.
    const demoCta = page.locator("[data-rq-demo-entry]").first();
    await expect(demoCta).toBeVisible({ timeout: 15_000 });
    await expect(demoCta).toHaveText(/Use demo workspace/i);

    // Gate card receipt (loop line, solid CTA, quiet Sign In, no Submit).
    await expect(
      page.getByText(
        "Four sample topics. Papers, notes, and Focus Studio to explore.",
      ),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Submit application/i)).toHaveCount(0);

    // AuthScreen may have replaced the static shell by now — Sign In should be quiet.
    const signIn = page.getByRole("button", { name: /^Sign In$/i });
    if ((await signIn.count()) > 0) {
      await expect(signIn).toBeVisible();
      const signInClass = (await signIn.getAttribute("class")) ?? "";
      expect(signInClass).not.toMatch(/bg-black|bg-primary-500/);
    }

    const demoClass = (await demoCta.getAttribute("class")) ?? "";
    // Solid primary: black journal CTA (React) or static .rq-demo styles.
    expect(
      demoClass.includes("bg-black") || demoClass.includes("rq-demo"),
    ).toBeTruthy();

    await page.screenshot({
      path: path.join(ARTIFACTS_DIR, "first_run_gate_card.png"),
      fullPage: true,
    });

    // THE CLICK — not a string grep, not a seed-table assert.
    await demoCta.click();

    await page.waitForURL((url) => url.pathname === TOPIC_PATH, {
      timeout: 30_000,
    });
    expect(page.url()).toContain(TOPIC_PATH);

    await expectSeededFirstRunDoor(page);
    await expect(
      page.getByText(
        "Four sample topics — you’re on AI Agents (four papers, notes and claims). Focus Studio starts empty. Explore freely — nothing here affects real data.",
      ),
    ).toBeVisible();
    await expect(page.getByText(/Welcome to ResearchQuest/i)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Export topic", exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/Topic Quests/i)).toBeVisible();
    await expect(page.getByText(/Connected work/i)).toBeVisible();
    await expect(page.getByText(/Total links/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /^Edit$/i })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Delete$/i }),
    ).toBeVisible();

    await page.screenshot({
      path: path.join(ARTIFACTS_DIR, "first_run_seeded_topic.png"),
      fullPage: true,
    });
  });

  test("Go to full workspace stays in demo and opens Today", async ({
    page,
    context,
  }) => {
    await enableDemoMode(context);
    await gotoDemoView(page, TOPIC_PATH);
    await expect(
      page.getByRole("button", { name: /Go to full workspace/i }),
    ).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: /Go to full workspace/i }).click();
    await page.waitForURL((url) => url.pathname === "/", { timeout: 15_000 });

    await expect(page.locator('[data-first-run="true"]')).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^Today$/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /^Feeds$/i })).toBeVisible();
    await expect(
      page.getByText(/Demo workspace — sample data on this device/i),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Start Focus Session/i }),
    ).toBeVisible({ timeout: 15_000 });

    await page.screenshot({
      path: path.join(ARTIFACTS_DIR, "after_go_to_full_workspace_today.png"),
      fullPage: true,
    });

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByRole("link", { name: /^Today$/i })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator('[data-first-run="true"]')).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /Start Focus Session/i }),
    ).toBeVisible({ timeout: 15_000 });

    await page.screenshot({
      path: path.join(ARTIFACTS_DIR, "after_reload_stays_on_today.png"),
      fullPage: true,
    });
  });
});

test.describe("demo exit navigation", () => {
  for (const exitFrom of ["list", "sample"] as const) {
    test(`narrow demo can exit from the Topics ${exitFrom}`, async ({ page }) => {
      await page.setViewportSize({ width: 448, height: 900 });
      await page.goto("/");
      const entry = page.locator("[data-rq-demo-entry]").first();
      await entry.click();
      await expect(page).toHaveURL((url) => url.pathname === TOPIC_PATH);

      const banner = page.getByRole("region", {
        name: "Demo workspace",
        exact: true,
      });
      const exit = banner.getByRole("button", { name: "Exit demo", exact: true });
      await expect(banner).toBeVisible();
      await expect(exit).toBeVisible();

      await page.getByRole("button", { name: "Back to topics" }).click();
      await expect(page).toHaveURL(/\/topics$/);
      await expect(banner).toBeVisible();
      await expect(exit).toBeVisible();

      if (exitFrom === "sample") {
        await page
          .getByRole("button", { name: "Open topic: Memory & Attention" })
          .click();
        await expect(page).toHaveURL((url) => url.pathname === MEMORY_TOPIC_PATH);
        await expect(banner).toBeVisible();
        await expect(exit).toBeVisible();
      }

      await exit.click();
      await expect(page).toHaveURL((url) => url.pathname === "/");
      await expect(entry).toBeVisible();
      await expect(banner).toHaveCount(0);
    });
  }

  test("desktop demo keeps one exit when switching samples", async ({ page, context }) => {
    await enableDemoMode(context);
    await gotoDemoView(page, TOPIC_PATH);
    const banner = page.getByRole("region", {
      name: "Demo workspace",
      exact: true,
    });
    const exit = page.getByRole("button", { name: "Exit demo", exact: true });
    await expect(banner).toBeVisible();
    await expect(exit).toHaveCount(1);
    await page
      .getByRole("button", { name: "Open topic: Memory & Attention" })
      .click();
    await expect(page).toHaveURL((url) => url.pathname === MEMORY_TOPIC_PATH);
    await expect(banner).toBeVisible();
    await expect(exit).toHaveCount(1);
    await expect(exit).toBeVisible();
  });
});
