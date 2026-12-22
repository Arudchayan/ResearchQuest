import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

import { enableDemoMode, gotoDemoView } from "./a11y";

test("Idea Board export offers the filtered results or every active idea", async ({ context, page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await enableDemoMode(context);
  await gotoDemoView(page, "/ideas");
  for (const name of ["Scoped export one", "Scoped export two", "Left out of the filter"]) {
    await page.getByRole("button", { name: "Create a new idea" }).click();
    const dialog = page.getByRole("dialog", { name: "Capture New Idea" });
    await dialog.getByRole("textbox", { name: "Title", exact: true }).fill(name);
    await dialog.getByRole("button", { name: "Create Idea" }).click();
    await expect(dialog).toBeHidden();
  }
  await page.getByRole("textbox", { name: "Search ideas" }).fill("Scoped export");

  const exportJson = async (scope: RegExp) => {
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const choice = page.getByRole("menuitemradio", { name: scope });
    await choice.click();
    const count = Number((await choice.textContent())?.match(/\((\d+)\)/)?.[1]);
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
  await expect(page.getByRole("textbox", { name: "Search ideas" })).toHaveValue("Scoped export");
});
