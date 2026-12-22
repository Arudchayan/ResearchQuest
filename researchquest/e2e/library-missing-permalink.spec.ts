import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

for (const [view, noun] of [["papers", "Paper"], ["ideas", "Idea"]] as const) {
  test(`a bookmark to a removed ${noun} explains itself and returns to the list`, async ({ page }) => {
    await gotoDemoView(page, `/${view}/removed-long-ago`);
    const alert = page.getByRole("alert").filter({ hasText: `${noun} unavailable` });
    await expect(alert).toContainText("removed or you don’t have access");
    await page.getByRole("button", { name: `Back to ${view}` }).click();
    await expect(page).toHaveURL(new RegExp(`/${view}$`));
    await expect(alert).toHaveCount(0);
  });
}
