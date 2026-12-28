import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { chooseMore } from "./inspector";

test("Papers can be refreshed without an error, and says when it is done", async ({ page, context }) => {
  await enableDemoMode(context);
  await page.clock.install({ time: new Date("2026-03-01T10:00:00") });
  await gotoDemoView(page, "/papers");
  const title = "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks";
  const row = page.getByRole("button", { name: `Open paper: ${title}` });
  await expect(row).toBeVisible();

  await page.clock.fastForward("05:00");
  await chooseMore(page, /^Refresh/);
  await expect(page.getByText("Papers are up to date")).toBeVisible();
  await expect(row).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});
