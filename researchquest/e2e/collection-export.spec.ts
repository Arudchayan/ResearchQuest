import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { chooseMore } from "./inspector";

const cases = [
  {
    path: "/topics",
    search: "Search topics",
    trigger: "Export topics",
    query: "AI Agents for Research",
    property: "name",
  },
] as const;

for (const { path, search, trigger, query, property } of cases) {
  test(`${path} export preserves keyboard focus and downloads filtered results`, async ({
    context,
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enableDemoMode(context);
    await gotoDemoView(page, path);

    const opener = page.getByRole("button", { name: trigger, exact: true });
    await opener.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    const box = (await menu.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(391);
    await expect(menu.getByRole("menuitem")).toHaveText(["Markdown (.md)", "CSV (.csv)", "JSON (.json)"]);
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();

    await page.getByLabel(search, { exact: true }).fill(query);
    await opener.click();
    const [json] = await Promise.all([
      page.waitForEvent("download"),
      menu.getByRole("menuitem", { name: /^JSON/ }).click(),
    ]);
    expect(json.suggestedFilename()).toMatch(/\.json$/);
    const records = JSON.parse(await readFile(await json.path(), "utf8"));
    expect(records.map((record: Record<string, string>) => record[property])).toEqual([query]);
  });
}

test("the library exports what is shown or everything, in every format", async ({ context, page }) => {
  const query = "Attention Is All You Need";
  await page.setViewportSize({ width: 390, height: 844 });
  await enableDemoMode(context);
  await gotoDemoView(page, "/papers");
  const exported = async (...choice: (string | RegExp)[]) => {
    const [file] = await Promise.all([page.waitForEvent("download"), chooseMore(page, "Export", ...choice)]);
    return { name: file.suggestedFilename(), text: await readFile(await file.path(), "utf8") };
  };

  // All of it is reachable from the keyboard and on the screen, and Escape goes back to where it was opened.
  const more = page.getByRole("button", { name: "More", exact: true });
  await more.press("Enter");
  await page.getByRole("menuitem", { name: "Export" }).press("Enter");
  // On a phone the choices open in place, below "Export".
  const formats = page.getByRole("group", { name: "Export" });
  await expect(formats.getByRole("menuitem")).toHaveText([
    "Markdown (.md)", "BibTeX (.bib)", "RIS (.ris)", "References (.md), APA 7", "CSV (.csv)", "JSON (.json)",
  ]);
  const box = (await formats.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(391);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(more).toBeFocused();

  const total = (JSON.parse((await exported("JSON (.json)")).text) as unknown[]).length;
  expect(total).toBeGreaterThan(1);

  await page.getByRole("searchbox", { name: "Search papers" }).fill(query);
  await expect(page.getByRole("button", { name: /^Open paper:/ })).toHaveCount(1);
  const shown = JSON.parse((await exported("JSON (.json)")).text) as { title: string }[];
  expect(shown.map((paper) => paper.title)).toEqual([query]);

  const bib = await exported("BibTeX (.bib)");
  expect(bib.name).toMatch(/\.bib$/);
  expect(bib.text).toContain(query);
  expect(bib.text).not.toContain("The CRediT Taxonomy");

  await chooseMore(page, "Export");
  await expect(page.getByRole("menuitemradio", { name: "Current results: 1 paper" })).toBeChecked();
  await page.getByRole("menuitemradio", { name: `Full library: ${total} papers` }).click();
  const [full] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "JSON (.json)" }).click()]);
  expect(JSON.parse(await readFile(await full.path(), "utf8"))).toHaveLength(total);
});
