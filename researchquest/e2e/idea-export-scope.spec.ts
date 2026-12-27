import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

import { enableDemoMode, gotoDemoView } from "./a11y";
import { createIdea, ideaRow } from "./ideas";
import { chooseMore } from "./inspector";

test("the export offers the filtered results or every active idea", async ({ context, page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enableDemoMode(context);
  await gotoDemoView(page, "/ideas");
  for (const name of ["Scoped export one", "Scoped export two", "Left out of the filter"]) {
    await createIdea(page, name);
  }
  await page.getByRole("searchbox", { name: "Search ideas" }).fill("Scoped export");
  await expect(ideaRow(page, "Left out of the filter")).toHaveCount(0);

  const exportJson = async (scope: RegExp) => {
    await chooseMore(page, "Export");
    const choice = page.getByRole("menuitemradio", { name: scope });
    await choice.click();
    const count = Number((await choice.textContent())?.match(/: (\d+) /)?.[1]);
    const downloading = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: "JSON (.json)" }).click();
    const file = JSON.parse(await readFile(await (await downloading).path(), "utf8"));
    const ids: string[] = (file.ideas ?? file).map((idea: { id: string }) => idea.id);
    expect(new Set(ids).size).toBe(count);
    return ids;
  };

  const current = await exportJson(/^Current results/);
  const all = await exportJson(/^All active ideas/);
  expect(current).toHaveLength(2);
  expect(all.length).toBeGreaterThan(current.length);
  expect(all).toEqual(expect.arrayContaining(current));
  await expect(page.getByRole("searchbox", { name: "Search ideas" })).toHaveValue("Scoped export");
});
