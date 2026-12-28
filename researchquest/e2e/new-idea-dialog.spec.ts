import { expect, test } from "@playwright/test";

import { enableDemoMode, gotoDemoView } from "./a11y";
import { inspector } from "./inspector";

test("New idea keeps focus in the dialog through forward and reverse Tab", async ({ context, page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enableDemoMode(context);
  await gotoDemoView(page, "/ideas");
  const opener = page.getByRole("button", { name: "New idea", exact: true });
  await opener.focus();
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog", { name: "New idea" });
  const title = dialog.getByRole("textbox", { name: "Idea", exact: true });
  await expect(title).toBeFocused();
  await title.fill("Keyboard order idea");

  const stops = [
    dialog.getByRole("textbox", { name: "Description" }),
    dialog.getByRole("combobox", { name: "Stage" }),
    dialog.getByRole("button", { name: "Cancel" }),
    dialog.getByRole("button", { name: "Create idea" }),
    dialog.getByRole("button", { name: "Close dialog" }),
    title,
  ];
  for (const stop of stops) {
    await page.keyboard.press("Tab");
    await expect(stop).toBeFocused();
  }
  for (const stop of [stops[4], stops[3], stops[2], stops[1], stops[0], title]) {
    await page.keyboard.press("Shift+Tab");
    await expect(stop).toBeFocused();
  }

  await page.keyboard.press("Escape");
  const question = page.getByRole("alertdialog", { name: "Save your changes?" });
  await question.getByRole("button", { name: "Keep editing" }).press("Enter");
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("Keyboard order idea");
  await page.keyboard.press("Escape");
  await question.getByRole("button", { name: "Discard" }).press("Enter");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

for (const viewport of [
  { width: 844, height: 390 },
  { width: 667, height: 375 },
]) {
  test.describe(`New idea on a short landscape touch screen ${viewport.width}×${viewport.height}`, () => {
    test.use({ hasTouch: true });

    test("keeps Create and Cancel reachable by scrolling the dialog", async ({ context, page }) => {
      await page.setViewportSize(viewport);
      await enableDemoMode(context);
      await gotoDemoView(page, "/ideas");
      await page.getByRole("button", { name: "New idea", exact: true }).tap();

      const dialog = page.getByRole("dialog", { name: "New idea" });
      await dialog.getByRole("textbox", { name: "Idea", exact: true }).fill("Landscape idea");
      const box = await dialog.boundingBox();
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);

      const create = dialog.getByRole("button", { name: "Create idea" });
      await create.scrollIntoViewIfNeeded();
      await expect(create).toBeInViewport();
      await expect(dialog.getByRole("button", { name: "Cancel" })).toBeInViewport();
      await create.tap();
      await expect(dialog).toBeHidden();
      await expect(page.getByRole("button", { name: "Open idea: Landscape idea", exact: true })).toBeVisible();
    });
  });
}

test("captures at a chosen starting stage without advancement credit", async ({ context, page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enableDemoMode(context);
  await gotoDemoView(page, "/ideas");

  const capture = async (name: string, stage?: string) => {
    await page.getByRole("button", { name: "New idea", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New idea" });
    await dialog.getByRole("textbox", { name: "Idea", exact: true }).fill(name);
    const select = dialog.getByRole("combobox", { name: "Stage" });
    await expect(select).toHaveValue("Seed");
    if (stage) await select.selectOption(stage);
    await dialog.getByRole("button", { name: "Create idea" }).click();
    await expect(dialog).toBeHidden();
  };
  await capture("Untouched default idea");
  await capture("Already supported idea", "Supported");

  const stored = () =>
    page.evaluate(() => {
      const tables = JSON.parse(localStorage.getItem("rq_demo_tables_v1") ?? "{}");
      const rows: { title: string; stage: string; stage_history?: unknown[] }[] = tables.ideas ?? [];
      return rows
        .filter((row) => /Untouched default|Already supported/.test(row.title))
        .map((row) => [row.title, row.stage, row.stage_history?.length ?? 0])
        .sort();
    });
  await expect.poll(stored).toEqual([
    ["Already supported idea", "Supported", 0],
    ["Untouched default idea", "Seed", 0],
  ]);

  await page.reload();
  await page.getByRole("radio", { name: "Board" }).check();
  for (const [stage, name] of [
    ["Seed", "Untouched default idea"],
    ["Supported", "Already supported idea"],
  ]) {
    await expect(page.getByRole("region", { name: new RegExp(`^${stage}`) }).getByText(name)).toBeVisible();
  }
});

test("shows the limit on an over-length edit and saves the shortened text", async ({ context, page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enableDemoMode(context);
  await gotoDemoView(page, "/ideas");
  await page.getByRole("button", { name: "New idea", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New idea" });
  await dialog.getByRole("textbox", { name: "Idea", exact: true }).fill("Limit check");
  await dialog.getByRole("button", { name: "Create idea" }).click();

  await page.getByRole("button", { name: "Open idea: Limit check" }).click();
  const details = inspector(page);
  await details.getByRole("button", { name: "Edit idea" }).click();
  const description = details.getByRole("textbox", { name: "Description" });
  await description.fill(`First line\nLast line ${"x".repeat(5000)}`);
  await expect(description).toHaveAccessibleDescription("21 characters over the limit of 5,000.");
  await details.getByRole("button", { name: "Save changes" }).click();
  await expect(description).toHaveAttribute("aria-invalid", "true");

  await description.fill("First line\nLast line");
  await details.getByRole("button", { name: "Save changes" }).click();
  await expect(description).toBeHidden();
  await page.reload();
  await details.getByRole("button", { name: "Edit idea" }).click();
  await expect(description).toHaveValue("First line\nLast line");
});
