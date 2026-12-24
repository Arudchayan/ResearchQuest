import { expect, test } from "./demoNetwork";
import { enableDemoMode, expectNoAxeViolations, gotoDemoView } from "./a11y";

for (const width of [390, 1280]) {
  test(`Today shows on-demand project checkpoints at ${width}px`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 844 });
    await enableDemoMode(context);
    await gotoDemoView(page, "/topics");
    await page.getByRole("link", { name: "Today", exact: true }).click();
    const card = page.getByRole("region", { name: "Project checkpoints" });
    const show = card.getByRole("button", { name: "Show checkpoints" });
    await expect(show).toHaveAttribute("aria-expanded", "false");
    await expect(card.getByText("Literature review", { exact: true })).toHaveCount(0);
    await show.press("Enter");
    await expect(card.getByRole("button", { name: "Hide checkpoints" })).toBeFocused();
    const row = card.getByRole("listitem").filter({ hasText: "Literature review" });
    await expect(row.getByText("1 of 2 milestones complete.")).toBeVisible();
    await expectNoAxeViolations(page);
    await card.getByRole("button", { name: "Open Topics & projects" }).press("Enter");
    await expect(page).toHaveURL(/\/topics/);
    await page.getByText("Projects", { exact: true }).click();
    await page.getByLabel("Research project").selectOption({ label: "Literature review" });
    await page.getByRole("checkbox", { name: "Screen candidate papers" }).check();
    await expect(page.getByText("2 of 2 milestones complete", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Today", exact: true }).click();
    await card.getByRole("button", { name: "Show checkpoints" }).press("Enter");
    await expect(row.getByText("2 of 2 milestones complete.")).toBeVisible();
    const refresh = card.getByRole("button", { name: "Refresh checkpoints" });
    await refresh.press("Enter");
    await expect(row.getByText("2 of 2 milestones complete.")).toBeVisible();
    await expect(refresh).toBeFocused();
    await card.getByRole("button", { name: "Hide checkpoints" }).press("Enter");
    await expect(row).toHaveCount(0);
  });
}
