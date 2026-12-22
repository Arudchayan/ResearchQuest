import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
});

test("a Lab template is editable before an independent note is created", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await gotoDemoView(page, "/notes");
  const cards = page.locator("[data-note-card]");
  await expect(cards.first()).toBeVisible();
  const before = await cards.count();

  const chooseLab = async () => {
    await page.getByRole("button", { name: "New note from template or file" }).click();
    await page.getByRole("menuitem", { name: "Lab template" }).click();
  };
  const body = page.getByRole("textbox", { name: "Content (Markdown)" });

  await chooseLab();
  await expect(body).toHaveValue(/## Objective[\s\S]*## Procedure[\s\S]*## Results[\s\S]*## Next steps/);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(cards).toHaveCount(before);

  await chooseLab();
  await body.fill(`${await body.inputValue()}Buffer pH 7.4`);
  await page.getByRole("button", { name: "Create note", exact: true }).click();
  await page.waitForURL((url) => /^\/notes\/[^/]+$/.test(url.pathname));
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("Lab notebook entry");
  await expect(page.getByRole("textbox", { name: "Note editor" })).toContainText("Buffer pH 7.4");
});
