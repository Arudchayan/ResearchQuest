import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

// A toast over a panel header swallows the click, and hovering it keeps it open.
for (const [name, viewport] of [
  ["desktop", { width: 1280, height: 720 }],
  ["phone", { width: 390, height: 844 }],
] as const) {
  test(`a success toast leaves the panel header and mobile tabs clickable (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await gotoDemoView(page, "/ideas");
    await page.getByRole("button", { name: "Create a new idea" }).click();
    const create = page.getByRole("dialog", { name: "Capture New Idea" });
    await create.getByLabel("Title").fill("Toast placement idea");
    await create.getByRole("button", { name: "Create Idea" }).click();
    await page.getByRole("button", { name: "Open idea: Toast placement idea" }).click();
    const details = page.getByRole("dialog", { name: "Idea Details" });
    await details.getByRole("button", { name: "Edit idea" }).click();
    await details.getByLabel("Next review date").fill("2030-01-01");
    await details.getByRole("button", { name: "Save changes" }).click();
    const toast = page.locator("[data-sonner-toast]").filter({ hasText: "Idea updated successfully" });
    await expect(toast).toBeVisible();

    // Phones show a back arrow instead of the close button.
    const close = details.getByRole("button", { name: name === "phone" ? "Back to board" : "Close details" });
    const clearOf = async (selector: ReturnType<typeof page.locator>) => {
      const [a, b] = [await toast.boundingBox(), await selector.boundingBox()];
      return !!a && !!b && (a.y >= b.y + b.height || a.y + a.height <= b.y || a.x >= b.x + b.width || a.x + a.width <= b.x);
    };
    // Polled so the toast's slide-in has settled.
    await expect.poll(() => clearOf(close)).toBe(true);
    if (name === "phone") await expect.poll(() => clearOf(page.getByRole("navigation", { name: "Primary" }))).toBe(true);
    await close.click();
    await expect(details).toHaveCount(0);
  });
}
