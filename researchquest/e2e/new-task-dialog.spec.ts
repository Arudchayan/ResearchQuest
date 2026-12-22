import { expect, test } from "@playwright/test";

import { enableDemoMode, gotoDemoView } from "./a11y";

const cases = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 1280, height: 480 },
  { width: 1280, height: 900 },
];

for (const viewport of cases) {
  test(`New Task keeps its fields and actions reachable at ${viewport.width}×${viewport.height}`, async ({
    context,
    page,
  }) => {
    test.skip(await page.evaluate(() => matchMedia("(pointer: coarse)").matches), "Desktop keyboard flow");
    await page.setViewportSize(viewport);
    await enableDemoMode(context);
    await gotoDemoView(page, "/tasks");
    const opener = page.getByRole("button", { name: "New Task", exact: true }).first();
    await opener.click();

    const dialog = page.getByRole("dialog", { name: "New Task" });
    await expect(dialog.getByRole("heading", { name: "New Task" })).toBeInViewport();
    await expect(dialog.getByRole("button", { name: "Close dialog" })).toBeInViewport();
    // A partly visible dialog would also pass toBeInViewport().
    await expect(dialog).toBeInViewport({ ratio: 1 });
    const title = dialog.getByRole("textbox", { name: "Title", exact: true });
    await expect(title).toBeFocused();
    await title.fill("Narrow viewport demo task");

    const fields = [
      dialog.getByRole("textbox", { name: "Description (Optional)" }),
      dialog.getByRole("combobox", { name: "Priority" }),
      dialog.getByRole("combobox", { name: "Category" }),
      dialog.getByLabel("Due Date"),
      ...["Today", "Tomorrow", "Next workday", "No due date"].map((name) =>
        dialog.getByRole("button", { name, exact: true }),
      ),
      dialog.getByRole("combobox", { name: "Project (Optional)" }),
      dialog.getByRole("button", { name: "Save and add another" }),
      dialog.getByRole("button", { name: "Cancel" }),
      dialog.getByRole("button", { name: "Create" }),
    ];
    for (const field of fields) {
      // A native date control may expose several keyboard stops.
      for (let i = 0; i < 5; i++) {
        await page.keyboard.press("Tab");
        if (await field.evaluate((element) => element === document.activeElement)) break;
      }
      await expect(field).toBeFocused();
      await expect(field).toBeInViewport({ ratio: 0.9 });
    }

    // The title was typed, so closing asks before discarding the draft.
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Discard changes" }).click();
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });
}

test("New Task scrolls by wheel and stays reachable after the visible viewport shrinks", async ({
  context,
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  await page.getByRole("button", { name: "New Task", exact: true }).first().click();

  const dialog = page.getByRole("dialog", { name: "New Task" });
  const close = dialog.getByRole("button", { name: "Close dialog" });
  const title = dialog.getByRole("textbox", { name: "Title", exact: true });
  await title.fill("Reachable demo task");

  // Emulate the visual (not layout) viewport changing, as with a soft keyboard.
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperties(viewport, {
      offsetTop: { configurable: true, value: 45 },
      height: { configurable: true, value: 285 },
    });
    viewport.dispatchEvent(new Event("resize"));
  });
  await expect.poll(async () => {
    const box = await dialog.boundingBox();
    return !!box && box.y >= 45 && box.y + box.height <= 330;
  }).toBe(true);

  await expect(close).toBeInViewport();
  await dialog.hover();
  await page.mouse.wheel(0, 1000);
  const create = dialog.getByRole("button", { name: "Create" });
  await expect.poll(async () => {
    const box = await create.boundingBox();
    return !!box && box.y >= 45 && box.y + box.height <= 330;
  }).toBe(true);
  await expect(create).toBeEnabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Discard changes" }).click();
  await expect(dialog).toBeHidden();
});

test.describe("New Task on a touch device", () => {
  test.use({ hasTouch: true });

  test("opens without focusing an input and can be closed by touch", async ({
    browserName,
    context,
    page,
  }) => {
    test.skip(browserName !== "chromium", "Uses Chromium's coarse pointer emulation");
    await page.setViewportSize({ width: 320, height: 568 });
    await enableDemoMode(context);
    await gotoDemoView(page, "/tasks");
    await page.getByRole("button", { name: "New Task", exact: true }).first().tap();

    const dialog = page.getByRole("dialog", { name: "New Task" });
    const title = dialog.getByRole("textbox", { name: "Title", exact: true });
    await expect(dialog).toBeFocused();
    await expect(title).not.toBeFocused();
    await dialog.getByRole("button", { name: "Close dialog" }).tap();
    await expect(dialog).toBeHidden();
  });
});
