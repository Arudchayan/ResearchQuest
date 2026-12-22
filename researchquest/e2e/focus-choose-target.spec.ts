import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.use({ viewport: { width: 390, height: 844 } });

test("Choose target on a phone leads to the picker and back to a usable Start", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/focus");
  const start = page.getByRole("button", { name: "Start focus", exact: true });
  const picker = page.getByRole("button", { name: /^Tasks/, expanded: true });
  await expect(start).toBeDisabled();
  await expect(picker).not.toBeInViewport();

  await page.getByRole("button", { name: "Choose target", exact: true }).click();
  await expect(picker).toBeFocused();
  await expect(picker).toBeInViewport();

  await page.getByRole("button", { name: /^Read RAG paper and capture three takeaways/ }).click();
  await expect(start).toBeFocused();
  await expect(start).toBeEnabled();
  await expect(start).toBeInViewport();
  await expect(page.getByRole("button", { name: "Choose target" })).toHaveCount(0);
});
