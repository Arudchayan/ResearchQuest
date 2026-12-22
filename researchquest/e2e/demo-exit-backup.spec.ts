import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";

test.beforeEach(async ({ context }) => {
  await enableDemoMode(context);
  await context.addInitScript(() => sessionStorage.setItem("rq_demo_workspace_entered", "1"));
});

test("an untouched demo seed exits without a prompt", async ({ page }) => {
  await gotoDemoView(page, "/topics");
  await page.getByRole("button", { name: "Exit demo" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await page.waitForURL((url) => url.pathname === "/");
});

test("a changed demo workspace offers a backup and cancel keeps the record and route", async ({ page }) => {
  await gotoDemoView(page, "/topics");
  await page.getByRole("button", { name: "New Topic" }).click();
  await page.getByRole("textbox", { name: "Topic name" }).fill("Keep this topic");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator("#main-content h2.text-2xl", { hasText: /^Keep this topic$/ })).toBeVisible();
  const route = new URL(page.url()).pathname;

  await page.getByRole("button", { name: "Exit demo" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Save your demo changes");
  await dialog.getByRole("button", { name: "Stay in demo" }).click();
  await expect(dialog).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe(route);
  expect(await page.evaluate(() => localStorage.getItem("rq_demo_tables_v1"))).toContain("Keep this topic");

  await page.getByRole("button", { name: "Exit demo" }).click();
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download backup and exit" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^researchquest_backup_projects_/);
  const backup = JSON.parse(await readFile(await file.path(), "utf8"));
  expect(backup.topics.map((topic: { name: string }) => topic.name)).toContain("Keep this topic");
  expect(backup.researchProjects.length).toBeGreaterThan(0);
  expect(backup.researchGoals.length).toBeGreaterThan(0);
});

test("blocked storage shows the in-memory-only warning and clears after a verified write", async ({ page }) => {
  await gotoDemoView(page, "/topics");
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    (window as unknown as { __restoreStorage: () => void }).__restoreStorage = () => { Storage.prototype.setItem = original; };
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === "rq_demo_tables_v1") throw new DOMException("full", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
  await page.getByRole("button", { name: "New Topic" }).click();
  await page.getByRole("textbox", { name: "Topic name" }).fill("Volatile topic");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "kept in memory only" })).toBeVisible();

  await page.evaluate(() => (window as unknown as { __restoreStorage: () => void }).__restoreStorage());
  await page.getByRole("button", { name: "New Topic" }).click();
  await page.getByRole("textbox", { name: "Topic name" }).fill("Durable topic");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "kept in memory only" })).toHaveCount(0);
});
