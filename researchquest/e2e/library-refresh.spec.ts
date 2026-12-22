import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("Papers can be refreshed without an error, updating its last-checked time", async ({ page, context }) => {
  await enableDemoMode(context);
  await page.clock.install({ time: new Date("2026-03-01T10:00:00") });
  await gotoDemoView(page, "/papers");
  const title = "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks";
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  const checked = page.getByText(/^Last checked /);
  await expect(checked).toBeVisible();
  const before = await checked.textContent();

  await page.clock.fastForward("05:00");
  await page.getByRole("button", { name: "Refresh papers" }).click();
  await expect(checked).not.toHaveText(before!);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});
