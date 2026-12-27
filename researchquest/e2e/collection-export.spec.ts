import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

const cases = [
  {
    path: "/ideas",
    search: "Search ideas",
    trigger: "Export",
    query: "Retrieval grounding reduces unsupported statements but does not remove them",
    property: "title",
    excluded: "A citation in an AI answer is not evidence that the source says it",
  },
  {
    path: "/topics",
    search: "Search topics",
    trigger: "Export topics",
    query: "AI Agents for Research",
    property: "name",
    excluded: "Memory & Attention",
  },
  {
    path: "/papers",
    search: "Search papers",
    trigger: "Export",
    query: "Attention Is All You Need",
    property: "title",
    excluded: "Beyond authorship: attribution, contribution, collaboration, and credit",
  },
] as const;

for (const { path, search, trigger, query, property, excluded } of cases) {
  test(`${path} export preserves keyboard focus and downloads filtered results`, async ({
    context,
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enableDemoMode(context);
    await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
    await gotoDemoView(page, path);

    const opener = page.getByRole("button", { name: trigger, exact: true });
    await opener.focus();
    await page.keyboard.press("Enter");
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    const box = (await menu.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(391);
    const suffix = path === "/papers" ? " — all papers" : "";
    const expectedFormats = ["Markdown (.md)", "CSV (.csv)", "JSON (.json)"];
    if (path === "/papers") expectedFormats.splice(1, 0, "BibTeX (.bib)", "RIS (.ris)", "References (.md), APA 7");
    await expect(menu.getByRole("menuitem")).toHaveText(
      expectedFormats.map((format) => format + suffix),
    );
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

    if (path === "/papers") {
      await opener.click();
      await expect(menu.getByRole("menuitemradio", { name: "Current results: 1 paper" })).toBeChecked();
      const everything = menu.getByRole("menuitemradio", { name: /^Full library: \d+ papers$/ });
      const total = Number(/\d+/.exec((await everything.textContent())!)![0]);
      await everything.click();
      const [full] = await Promise.all([
        page.waitForEvent("download"),
        menu.getByRole("menuitem", { name: "JSON (.json) — all papers", exact: true }).click(),
      ]);
      expect(JSON.parse(await readFile(await full.path(), "utf8"))).toHaveLength(total);

      await opener.click();
      const [bib] = await Promise.all([
        page.waitForEvent("download"),
        menu.getByRole("menuitem", { name: "BibTeX (.bib) — filtered papers", exact: true }).click(),
      ]);
      expect(bib.suggestedFilename()).toMatch(/\.bib$/);
      const citation = await readFile(await bib.path(), "utf8");
      expect(citation).toContain(query);
      expect(citation).not.toContain(excluded);
    }
  });
}
