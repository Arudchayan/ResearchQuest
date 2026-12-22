import { expect, test } from "@playwright/test";

import { enableDemoMode, gotoDemoView } from "./a11y";

test("New Idea keeps focus in the dialog through forward and reverse Tab", async ({ context, page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enableDemoMode(context);
  await gotoDemoView(page, "/ideas");
  const opener = page.getByRole("button", { name: "Create a new idea" });
  await opener.focus();
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog", { name: "Capture New Idea" });
  const title = dialog.getByRole("textbox", { name: "Title", exact: true });
  await expect(title).toBeFocused();
  await title.fill("Keyboard order idea");

  const stops = [
    dialog.getByRole("textbox", { name: "Description" }),
    dialog.getByRole("button", { name: "Cancel" }),
    dialog.getByRole("button", { name: "Create Idea" }),
    title,
  ];
  for (const stop of stops) {
    await page.keyboard.press("Tab");
    await expect(stop).toBeFocused();
  }
  for (const stop of [stops[2], stops[1], stops[0], title]) {
    await page.keyboard.press("Shift+Tab");
    await expect(stop).toBeFocused();
  }

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

for (const viewport of [
  { width: 844, height: 390 },
  { width: 667, height: 375 },
]) {
  test.describe(`New Idea on a short landscape touch screen ${viewport.width}×${viewport.height}`, () => {
    test.use({ hasTouch: true });

    test("keeps Create and Cancel reachable by scrolling the dialog", async ({ context, page }) => {
      await page.setViewportSize(viewport);
      await enableDemoMode(context);
      await gotoDemoView(page, "/ideas");
      await page.getByRole("button", { name: "Create a new idea" }).tap();

      const dialog = page.getByRole("dialog", { name: "Capture New Idea" });
      await dialog.getByRole("textbox", { name: "Title", exact: true }).fill("Landscape idea");
      const box = await dialog.boundingBox();
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);

      const create = dialog.getByRole("button", { name: "Create Idea" });
      await create.scrollIntoViewIfNeeded();
      await expect(create).toBeInViewport();
      await expect(dialog.getByRole("button", { name: "Cancel" })).toBeInViewport();
      await create.tap();
      await expect(dialog).toBeHidden();
      await expect(page.getByRole("button", { name: "Open idea: Landscape idea", exact: true })).toBeVisible();
    });
  });
}
