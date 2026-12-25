import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const first = "Pre-register uncertainty experiment";
const second = "Summarize attention mechanisms cluster";
const existing = "Read RAG paper and capture three takeaways";
for (const width of [390, 1280]) {
  test(`review tasks before pinning Today's plan (${width}px)`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 844 });
    await enableDemoMode(context);
    await gotoDemoView(page, "/tasks");
    await page.getByRole("link", { name: "Today", exact: true }).click();
    const today = page.getByRole("region", { name: "Today" });
    const opener = today.getByRole("button", { name: "Review today’s plan" });
    await expect(today.getByRole("button", { name: `Open task: ${existing}` })).toBeVisible();
    const taskBytes = () => page.evaluate(() => JSON.stringify(JSON.parse(localStorage.getItem("rq_demo_tables_v1") ?? "{}").tasks ?? null));
    const before = await taskBytes();
    await opener.click();
    const review = today.getByRole("region", { name: "Planning review" });
    await expect(review.getByRole("checkbox", { name: `Review task: ${existing}` })).toHaveCount(0);
    const one = review.getByRole("checkbox", { name: `Review task: ${first}` });
    const two = review.getByRole("checkbox", { name: `Review task: ${second}` });
    await one.check();
    await review.getByRole("button", { name: "Skip review" }).click();
    await expect(opener).toBeFocused();
    await expect(today.getByRole("button", { name: `Open task: ${first}` })).toHaveCount(0);
    await opener.click();
    await expect(one).not.toBeChecked();
    await one.check();
    await two.check();
    await review.getByRole("button", { name: "Add 2 to Today" }).click();
    await expect(opener).toBeFocused();
    for (const title of [first, second, existing]) {
      await expect(today.getByRole("button", { name: `Open task: ${title}` })).toBeVisible();
    }
    expect(await taskBytes()).toBe(before);
    await page.reload();
    for (const title of [first, second, existing]) {
      await expect(today.getByRole("button", { name: `Open task: ${title}` })).toBeVisible();
    }
  });
}
