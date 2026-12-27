import { expect, test } from "./demoNetwork";
import { enableDemoMode, gotoDemoView } from "./a11y";

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  test(`reading order is independent of library sort and survives reload at ${viewport.width}px`, async ({ context, page }) => {
    await enableDemoMode(context);
    await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
    await page.setViewportSize(viewport);
    await gotoDemoView(page, "/papers");
    await expect(page.getByRole("button", { name: /^Open paper:/ }).first()).toBeVisible();
    await page.getByRole("button", { name: "Reading queue (0)" }).click();
    const chooser = page.getByLabel("Add a loaded paper");
    for (let i = 0; i < 3; i++) {
      await chooser.selectOption({ index: 1 });
      await page.getByRole("button", { name: "Add to queue" }).click();
    }
    const list = page.getByRole("list", { name: "Reading queue order" });
    const rows = list.getByRole("listitem");
    await expect(rows).toHaveCount(3);
    const titles = () => rows.locator(":scope > span").allTextContents();
    const original = await titles();
    await rows.nth(2).getByRole("button", { name: /, up$/ }).focus();
    await page.keyboard.press("Enter");
    await expect(rows.nth(1).getByRole("button", { name: /, up$/ })).toBeFocused();
    await page.keyboard.press("Enter");
    const expected = [original[2], original[0], original[1]];
    expect(await titles()).toEqual(expected);
    await page.getByRole("combobox", { name: "Sort papers" }).selectOption("title_desc");
    await expect(page.getByRole("combobox", { name: "Sort papers" })).toHaveValue("title_desc");
    expect(await titles()).toEqual(expected);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.reload();
    await page.getByRole("button", { name: "Reading queue (3)" }).click();
    expect(await titles()).toEqual(expected);
    await rows.first().getByRole("button", { name: /^Remove / }).click();
    await expect(rows).toHaveCount(2);
    expect(await titles()).toEqual(expected.slice(1));
  });

  test(`Undo restores a deleted paper's reading queue position at ${viewport.width}px`, async ({ context, page }) => {
    await enableDemoMode(context);
    await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
    await page.setViewportSize(viewport);
    await gotoDemoView(page, "/papers");
    await expect(page.getByRole("button", { name: /^Open paper:/ }).first()).toBeVisible();
    await page.getByRole("button", { name: "Reading queue (0)" }).click();
    for (let i = 0; i < 3; i++) {
      await page.getByLabel("Add a loaded paper").selectOption({ index: 1 });
      await page.getByRole("button", { name: "Add to queue" }).click();
    }
    const rows = page.getByRole("list", { name: "Reading queue order" }).getByRole("listitem");
    await expect(rows).toHaveCount(3);
    const titles = () => rows.locator(":scope > span").allTextContents();
    const original = await titles();
    await rows.nth(1).getByRole("button", { name: /^Open queued paper:/ }).click();
    await page.getByRole("button", { name: "Delete paper", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByRole("button", { name: "Reading queue (2)" })).toBeVisible();
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    const queue = page.getByRole("button", { name: "Reading queue (3)" });
    await expect(queue).toBeVisible();
    if (await queue.getAttribute("aria-expanded") === "false") await queue.click();
    await expect(rows).toHaveCount(3);
    await expect.poll(titles).toEqual(original);
    await page.reload();
    await page.getByRole("button", { name: "Reading queue (3)" }).click();
    await expect(rows).toHaveCount(3);
    await expect.poll(titles).toEqual(original);
  });
}
