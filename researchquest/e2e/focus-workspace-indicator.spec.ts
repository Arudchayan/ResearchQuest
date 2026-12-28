import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const TITLE = "Read RAG paper and capture three takeaways";
const indicator = (page: Page) => page.getByRole("region", { name: "Active Focus session" });
const studioTime = (page: Page) => page.getByText(/^\d+:\d{2}$/).first();

async function goNotes(page: Page, width: number) {
  if (width < 1024) await page.getByRole("button", { name: "Open sidebar" }).click();
  const nav = width < 1024 ? page.getByRole("dialog", { name: "Main navigation" }) : page;
  await nav.getByRole("link", { name: "Notes", exact: true }).click();
  await expect(page).toHaveURL(/\/notes$/);
}

for (const width of [390, 1280]) {
  test(`active task timer remains controllable outside Focus (${width}px)`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
    await enableDemoMode(context);
    await page.clock.install();
    await gotoDemoView(page, "/tasks");
    await page.getByRole("button", { name: `Open in Focus: ${TITLE}`, exact: true }).click();
    await page.getByRole("button", { name: "Start focus", exact: true }).click();
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await expect(indicator(page)).toHaveCount(0);
    await page.clock.runFor(3_000);
    await goNotes(page, width);
    const bar = indicator(page);
    await expect(bar).toBeVisible();
    await expect(bar).toContainText(TITLE);
    const clock = bar.getByLabel("Time remaining");
    await expect(clock).not.toHaveText("25:00");
    const pause = bar.getByRole("button", { name: "Pause focus" });
    await pause.focus();
    await pause.press("Enter");
    const resume = bar.getByRole("button", { name: "Continue focus" });
    await expect(resume).toBeFocused();
    const frozen = await clock.innerText();
    await page.clock.runFor(4_000);
    await expect(clock).toHaveText(frozen);
    const bounds = await bar.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);

    await bar.getByRole("button", { name: "Open Focus" }).click();
    await expect(page.getByRole("heading", { name: TITLE })).toBeVisible();
    await expect(studioTime(page)).toHaveText(frozen);
    await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeVisible();
    await expect(indicator(page)).toHaveCount(0);

    await goNotes(page, width);
    await resume.click();
    await page.clock.runFor(3_000);
    await expect(clock).not.toHaveText(frozen);
    await bar.getByRole("button", { name: "Open Focus" }).click();
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: TITLE })).toBeVisible();
  });
}

test("a second visited tab mirrors but cannot pause the other tab's active run", async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  await page.getByRole("button", { name: `Open in Focus: ${TITLE}`, exact: true }).click();
  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  await goNotes(page, 1280);
  const owner = indicator(page);
  await expect(owner.getByRole("button", { name: "Pause focus" })).toHaveAttribute("aria-disabled", "false");

  const follower = await context.newPage();
  await follower.setViewportSize({ width: 1280, height: 800 });
  await gotoDemoView(follower, "/focus");
  await expect(follower.getByRole("button", { name: "Running in another tab" })).toBeVisible();
  await goNotes(follower, 1280);
  const mirror = indicator(follower);
  await expect(mirror).toContainText(TITLE);
  const blocked = mirror.getByRole("button", { name: "Pause focus" });
  await expect(blocked).toHaveAttribute("aria-disabled", "true");
  await blocked.press("Enter");
  await expect(owner.getByRole("button", { name: "Pause focus" })).toHaveAttribute("aria-disabled", "false");

  await owner.getByRole("button", { name: "Pause focus" }).click();
  const followerResume = mirror.getByRole("button", { name: "Continue focus" });
  await expect(followerResume).toHaveAttribute("aria-disabled", "false");
  await expect(mirror.getByLabel("Time remaining")).toHaveText(await owner.getByLabel("Time remaining").innerText());
  await followerResume.click();
  await expect(mirror.getByRole("button", { name: "Pause focus" })).toHaveAttribute("aria-disabled", "false");
  await expect(owner.getByRole("button", { name: "Pause focus" })).toHaveAttribute("aria-disabled", "true");
  await follower.close();
});

for (const width of [390, 1280]) {
  test(`a delayed storage event cannot restore an obsolete clock or cleared run (${width}px)`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 844 });
    await enableDemoMode(context);
    await page.clock.install();
    await gotoDemoView(page, "/tasks");
    await page.getByRole("button", { name: `Open in Focus: ${TITLE}`, exact: true }).click();
    await page.getByRole("button", { name: "Start focus", exact: true }).click();
    await goNotes(page, width);
    const bar = indicator(page);
    await bar.getByRole("button", { name: "Pause focus" }).click();
    const resume = bar.getByRole("button", { name: "Continue focus" });
    // Write and activate within the same browser task: the other tab's new
    // shared record is observable, but its storage event has not been handled.
    const first = await resume.evaluate((button) => {
      const key = "researchquest-focus-timer";
      const leaseBefore = localStorage.getItem("researchquest-focus-owner");
      const saved = JSON.parse(localStorage.getItem(key)!);
      const next = JSON.stringify({ ...saved, state: { ...saved.state, remainingSec: 50, pausedAtMs: saved.state.pausedAtMs + 1000 } });
      localStorage.setItem(key, next);
      (button as HTMLButtonElement).click();
      const unchanged = localStorage.getItem(key) === next && localStorage.getItem("researchquest-focus-owner") === leaseBefore;
      window.dispatchEvent(new StorageEvent("storage", { key, newValue: next, storageArea: localStorage }));
      return unchanged;
    });
    expect(first).toBe(true);
    await expect(bar.getByLabel("Time remaining")).toHaveText("00:50");
    await expect(resume).toBeVisible();
    const cleared = await resume.evaluate((button) => {
      const key = "researchquest-focus-timer";
      const leaseBefore = localStorage.getItem("researchquest-focus-owner");
      localStorage.removeItem(key);
      (button as HTMLButtonElement).click();
      return localStorage.getItem(key) === null && localStorage.getItem("researchquest-focus-owner") === leaseBefore;
    });
    expect(cleared).toBe(true);
    await page.clock.runFor(500);
    await expect(bar).toHaveCount(0);
  });
}
