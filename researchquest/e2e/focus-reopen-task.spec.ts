import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

for (const status of ["running", "paused"]) {
  test(`reopening the same task from Tasks preserves a ${status} Focus timer`, async ({ page, context }) => {
    await enableDemoMode(context);
    await page.clock.install();
    await gotoDemoView(page, "/tasks");

    const title = "Read RAG paper and capture three takeaways";
    const openTaskFocus = page.getByRole("button", { name: `Open in Focus: ${title}`, exact: true });
    const pause = page.getByRole("button", { name: "Pause", exact: true });
    const resume = page.getByRole("button", { name: "Continue", exact: true });
    const countdown = page.getByText(/^\d+:\d{2}$/).first();

    await openTaskFocus.click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await page.getByRole("button", { name: "Start focus", exact: true }).click();
    await page.clock.runFor(2_000);
    await expect(countdown).not.toHaveText("25:00");
    if (status === "paused") {
      await pause.click();
      await expect(resume).toBeVisible();
    }
    const before = await countdown.innerText();

    await page.getByRole("link", { name: "Tasks", exact: true }).click();
    await openTaskFocus.click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();

    if (status === "paused") {
      await expect(resume).toBeVisible();
      await page.clock.runFor(2_000);
      await expect(countdown).toHaveText(before);
    } else {
      await expect(pause).toBeVisible();
      const after = await countdown.innerText();
      expect(Number(after.replace(":", ""))).toBeLessThanOrEqual(Number(before.replace(":", "")));
      await page.clock.runFor(2_000);
      await expect(countdown).not.toHaveText(after);
    }
  });
}
