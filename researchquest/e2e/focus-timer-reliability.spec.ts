import { expect, test, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const TITLE = "Read RAG paper and capture three takeaways";
const pause = (page: Page) => page.getByRole("button", { name: "Pause", exact: true });
const countdown = (page: Page) => page.getByText(/^\d+:\d{2}$/).first();

async function startRun(page: Page) {
  await gotoDemoView(page, "/tasks");
  await page.getByRole("button", { name: `Open in Focus: ${TITLE}`, exact: true }).click();
  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  await expect(pause(page)).toBeVisible();
}

test("browsing another task elsewhere does not retarget a running Focus run", async ({ page, context }) => {
  await enableDemoMode(context);
  await page.clock.install();
  await startRun(page);
  await page.clock.runFor(3_000);
  await expect(countdown(page)).not.toHaveText("25:00");

  // Ordinary task browsing: select a different task without using Focus.
  await page.evaluate(() => {
    history.pushState(null, "", "/tasks/task-0002");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.getByRole("link", { name: /^Focus( Studio)?$/ }).click();

  await expect(page.getByRole("heading", { name: TITLE })).toBeVisible();
  await expect(pause(page)).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
});

test("switching targets asks first and keeping the run leaves the clock alone", async ({ page, context }) => {
  await enableDemoMode(context);
  await page.clock.install();
  await startRun(page);
  await page.clock.runFor(3_000);
  const before = await countdown(page).innerText();

  await page.getByLabel("Focus without an entity").fill("Outline the paper");
  await page.getByRole("button", { name: "Use", exact: true }).click();

  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("discards");
  await dialog.getByRole("button", { name: "Keep working" }).click();
  await expect(page.getByRole("heading", { name: TITLE })).toBeVisible();
  await expect(pause(page)).toBeVisible();
  expect(Number((await countdown(page).innerText()).replace(":", ""))).toBeLessThanOrEqual(
    Number(before.replace(":", "")),
  );

  await page.getByLabel("Focus without an entity").fill("Outline the paper");
  await page.getByRole("button", { name: "Use", exact: true }).click();
  await dialog.getByRole("button", { name: "Switch target" }).click();
  await expect(page.getByRole("button", { name: "Start focus", exact: true })).toBeVisible();
  await expect(countdown(page)).toHaveText("25:00");
  await expect(page.getByText("Session complete")).toHaveCount(0);
});

for (const status of ["running", "paused"] as const) {
  test(`a new duration preset waits for the next run while ${status}`, async ({ page, context }) => {
    await enableDemoMode(context);
    await page.clock.install();
    await startRun(page);
    await page.clock.runFor(3_000);
    if (status === "paused") await pause(page).click();
    const before = await countdown(page).innerText();

    await page.getByRole("button", { name: /45 min/ }).click();
    await expect(page.getByText(/Next run: 45 min/)).toBeVisible();
    if (status === "paused") {
      await expect(countdown(page)).toHaveText(before);
    } else {
      expect(Number((await countdown(page).innerText()).replace(":", ""))).toBeLessThanOrEqual(
        Number(before.replace(":", "")),
      );
      await expect(pause(page)).toBeVisible();
    }
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await page.getByRole("button", { name: "Discard run" }).click();
    await expect(countdown(page)).toHaveText("45:00");
  });
}

test("a second tab follows a live run read-only until it takes over", async ({ page, context }) => {
  await enableDemoMode(context);
  await startRun(page);

  const second = await context.newPage();
  // Cold-open Today in the second tab: the live run in the first must survive.
  await gotoDemoView(second, "/");
  await expect(pause(page)).toBeVisible();

  await gotoDemoView(second, "/focus");
  const follow = second.getByRole("button", { name: "Running in another tab" });
  await expect(follow).toBeDisabled();
  await expect(second.getByRole("button", { name: "Reset", exact: true })).toBeDisabled();

  // The owner pausing is mirrored; the follower can then continue explicitly.
  await pause(page).click();
  await expect(second.getByRole("button", { name: "Continue", exact: true })).toBeVisible();
  await second.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(pause(second)).toBeVisible();
  // The first tab now follows the second.
  await expect(page.getByRole("button", { name: "Running in another tab" })).toBeVisible();
  await page.getByRole("button", { name: "Take over here" }).click();
  await expect(pause(page)).toBeVisible();
  await expect(second.getByRole("button", { name: "Running in another tab" })).toBeVisible();
});

test("Mark task done after a run never reopens a task completed elsewhere", async ({ page, context }) => {
  await enableDemoMode(context);
  await page.clock.install();
  await startRun(page);
  await page.clock.fastForward(25 * 60_000);
  await expect(page.getByText("Session complete", { exact: true })).toBeVisible();

  const done = page.getByTestId("app-shell-content").getByRole("button", { name: "Mark task done?" });
  await done.click();
  await expect(page.getByText("Task completed", { exact: true })).toBeVisible();
  await expect(done).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reopen task" })).toBeVisible();
});

test("finishing early records active minutes and the receipt survives the next setup and a reload", async ({ page, context }) => {
  await enableDemoMode(context);
  await page.clock.install();
  await gotoDemoView(page, "/tasks");
  await page.getByRole("button", { name: `Open in Focus: ${TITLE}`, exact: true }).click();
  await page.getByRole("button", { name: /45 min/ }).click();
  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  await page.clock.fastForward(18 * 60_000);
  await pause(page).click();
  await page.clock.fastForward(10 * 60_000);

  await page.getByRole("button", { name: "Finish early" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Records 18 min");
  await dialog.getByRole("button", { name: "Finish and record" }).click();

  const receipt = page.getByText("18 MIN of 45 · No XP under 25 min");
  await expect(receipt).toBeVisible();
  await expect(page.getByRole("button", { name: "Reset", exact: true })).toBeFocused();
  await page.getByRole("button", { name: /60 min/ }).click();
  await expect(receipt).toBeVisible();

  await page.reload();
  await expect(receipt).toBeVisible();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(countdown(page)).toHaveText("60:00");
  await page.getByRole("button", { name: "Clear target" }).click();
  await expect(page.getByRole("button", { name: "Start focus", exact: true })).toBeDisabled();
});
