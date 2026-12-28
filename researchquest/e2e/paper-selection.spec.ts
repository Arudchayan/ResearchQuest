import { readFile } from "node:fs/promises";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { chooseMore } from "./inspector";

async function openLibrary(context: BrowserContext, page: Page) {
  await enableDemoMode(context);
  await gotoDemoView(page, "/papers");
  await expect(page.getByRole("button", { name: /^Open paper:/ }).first()).toBeVisible();
}

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  test(`select, export and change status at ${viewport.width}px`, async ({ context, page }, info) => {
    await page.setViewportSize(viewport);
    await openLibrary(context, page);

    await chooseMore(page, "Select papers");
    const bar = page.getByRole("region", { name: "Selected papers" });
    const boxes = page.getByRole("checkbox", { name: /^Select paper:/ });
    await boxes.first().focus();
    await page.keyboard.press("Space");
    await boxes.nth(1).check();
    await expect(bar).toContainText("2 selected");
    // Scrolled to the end of the list, the actions are still on screen at phone width.
    await boxes.last().scrollIntoViewIfNeeded();
    if (viewport.width < 1024) await expect(bar.getByRole("button", { name: "Export selected" })).toBeInViewport();

    // The selection is held by paper, so a new order and a search keep it.
    if (viewport.width < 768) await page.getByRole("button", { name: "Filter" }).click();
    await page.getByRole("combobox", { name: "Sort papers" }).selectOption("title_desc");
    if (viewport.width < 768) await page.getByRole("button", { name: "Done" }).last().click();
    await page.getByLabel("Search papers").fill("no such paper");
    await expect(bar).toContainText("2 selected (2 hidden by search or filters)");

    await bar.getByRole("button", { name: "Export selected" }).click();
    const download = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: /^RIS/ }).click();
    const ris = await readFile((await (await download).path())!, "utf8");
    expect(ris.match(/^TY {2}- /gm)).toHaveLength(2);
    expect(ris.match(/^ER {2}- /gm)).toHaveLength(2);

    await bar.getByRole("button", { name: "Export selected" }).click();
    await page.getByRole("menuitemradio", { name: "Chicago" }).click();
    await page.screenshot({ path: info.outputPath("menu.png") });
    const references = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: /^References/ }).click();
    expect((await references).suggestedFilename()).toMatch(/^references-chicago-selected-.*\.md$/);

    await page.getByLabel("Search papers").fill("");
    await expect(bar).not.toContainText("hidden");
    await bar.getByLabel("New reading status").selectOption("Read");
    await bar.getByRole("button", { name: "Apply" }).click();
    await expect(bar.getByRole("list", { name: "Status change results" }).getByRole("listitem")).toHaveCount(2);
    await page.screenshot({ path: info.outputPath("results.png") });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    await boxes.first().focus();
    await page.keyboard.press("Escape");
    await expect(bar).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Open paper:/ }).first()).toBeFocused();
    await expect(boxes).toHaveCount(0);
    await chooseMore(page, "Select papers");
    await expect(bar).toContainText("0 selected");
  });
}
