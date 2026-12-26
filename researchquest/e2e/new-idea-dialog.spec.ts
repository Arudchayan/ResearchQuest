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

  const template = dialog.getByRole("combobox", { name: "Research template (optional)" });
  const insert = dialog.getByRole("button", { name: "Insert template" });
  await expect(insert).toBeDisabled();
  const stops = [
    template,
    dialog.getByRole("textbox", { name: "Description" }),
    dialog.getByRole("combobox", { name: "Starting stage (optional)" }),
    dialog.getByRole("button", { name: "Cancel" }),
    dialog.getByRole("button", { name: "Create Idea" }),
    title,
  ];
  for (const stop of stops) {
    await page.keyboard.press("Tab");
    await expect(stop).toBeFocused();
  }
  for (const stop of [...stops.slice(0, -1).reverse(), title]) {
    await page.keyboard.press("Shift+Tab");
    await expect(stop).toBeFocused();
  }

  await page.keyboard.press("Tab");
  await expect(template).toBeFocused();
  await template.selectOption("replication");
  await expect(insert).toBeEnabled();
  await page.keyboard.press("Tab");
  await expect(insert).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(template).toBeFocused();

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

test("captures at a chosen starting stage without advancement credit", async ({ context, page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enableDemoMode(context);
  await gotoDemoView(page, "/ideas");

  const capture = async (name: string, stage?: string) => {
    await page.getByRole("button", { name: "Create a new idea" }).click();
    const dialog = page.getByRole("dialog", { name: "Capture New Idea" });
    await dialog.getByRole("textbox", { name: "Title", exact: true }).fill(name);
    const select = dialog.getByRole("combobox", { name: "Starting stage (optional)" });
    await expect(select).toHaveValue("Seed");
    if (stage) await select.selectOption(stage);
    await dialog.getByRole("button", { name: "Create Idea" }).click();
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
  await page.getByRole("button", { name: "Create a new idea" }).click();
  const dialog = page.getByRole("dialog", { name: "Capture New Idea" });
  await dialog.getByRole("textbox", { name: "Title", exact: true }).fill("Limit check");
  await dialog.getByRole("button", { name: "Create Idea" }).click();

  await page.getByRole("button", { name: "Open idea: Limit check" }).click();
  const details = page.getByRole("dialog", { name: "Idea Details" });
  await details.getByRole("button", { name: "Edit idea" }).click();
  const description = details.getByRole("textbox", { name: "Idea description" });
  await description.fill(`First line\nLast line ${"x".repeat(5000)}`);
  await expect(description).toHaveAccessibleDescription(/5021\/5000.*21 over the limit/);
  await details.getByRole("button", { name: "Save changes" }).click();
  await expect(details.getByText("Shorten the text that is over its limit, then save.")).toBeVisible();

  await description.fill("First line\nLast line");
  await details.getByRole("button", { name: "Save changes" }).click();
  await expect(description).toBeHidden();
  await page.reload();
  await page.getByRole("button", { name: "Open idea: Limit check" }).click();
  await details.getByRole("button", { name: "Edit idea" }).click();
  await expect(description).toHaveValue("First line\nLast line");
});
