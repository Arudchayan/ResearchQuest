import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { chooseAccount } from "./shell";

test("backup from the clear confirmation includes demo review quests without clearing anything", async ({ context, page }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  await chooseAccount(page, "Data and backup", { keyboard: true });
  await page.getByRole("tab", { name: "Clear data" }).press("Enter");
  await page.getByRole("button", { name: "Clear all data" }).press("Enter");
  const confirm = page.getByRole("alertdialog", { name: "Clear all research data" });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    confirm.getByRole("button", { name: "Download a backup first" }).press("Enter"),
  ]);
  const path = await download.path();
  expect(path).toBeTruthy();
  const backup = JSON.parse(await readFile(path!, "utf8"));
  expect(backup.metadata.appName).toBe("ResearchQuest");
  expect(backup.topicQuests).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: "quest-0002", progress_count: 2, target_count: 2, status: "completed" }),
  ]));
  const topicIds = new Set(backup.topics.map((topic: { id: string }) => topic.id));
  for (const quest of backup.topicQuests) expect(topicIds.has(quest.topic_id)).toBe(true);
  await expect(confirm.getByRole("status")).toContainText("Backup download started");
  await expect(confirm.getByRole("button", { name: "Delete everything" })).toBeEnabled();
  await confirm.getByRole("button", { name: "Keep my data" }).press("Enter");
  await expect(confirm).toBeHidden();
  // A second independently downloaded backup must still include the same rows.
  await page.getByRole("button", { name: "Clear all data" }).press("Enter");
  const [second] = await Promise.all([
    page.waitForEvent("download"),
    confirm.getByRole("button", { name: "Download a backup first" }).press("Enter"),
  ]);
  const next = JSON.parse(await readFile((await second.path())!, "utf8"));
  expect(next.topicQuests).toEqual(backup.topicQuests);
  expect(next.topics).toEqual(backup.topics);
  expect(next.notes).toEqual(backup.notes);
});
