import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { createIdea, openIdea } from "./ideas";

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
    await createIdea(page, "Toast placement idea");
    const details = await openIdea(page, "Toast placement idea");
    await details.getByRole("button", { name: "Edit idea" }).click();
    await details.getByRole("textbox", { name: "Description" }).fill("A few words");
    await details.getByRole("button", { name: "Save changes" }).click();
    const toast = page.locator("[data-sonner-toast]").filter({ hasText: "Idea saved" });
    await expect(toast).toBeVisible();

    // Phones show a back arrow instead of the close button.
    const close = details.getByRole("button", { name: name === "phone" ? "Back to ideas" : "Close" });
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
