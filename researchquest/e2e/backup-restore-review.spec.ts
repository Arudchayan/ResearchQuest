import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { enableDemoMode, gotoDemoView } from "./a11y";

for (const [name, size] of [["desktop", { width: 1280, height: 800 }], ["phone", { width: 390, height: 740 }]] as const) {
  test(`full export can be compared, restored and reconciled by keyboard (${name})`, async ({ page, context }) => {
    await enableDemoMode(context);
    await gotoDemoView(page, "/");
    await page.getByRole("button", { name: "Go to full workspace" }).click();
    await page.getByRole("button", { name: "Data & Backup" }).click();
    await page.setViewportSize(size);
    const dialog = page.getByRole("dialog", { name: "Data Management" });
    const download = async (button: string | RegExp) => {
      const pending = page.waitForEvent("download");
      await dialog.getByRole("button", { name: button }).press("Enter");
      return readFile(await (await pending).path(), "utf8");
    };
    const original = await download(/Download Backup/);
    const choose = async (contents: string) => {
      await dialog.getByRole("tab", { name: "Import Data" }).click();
      await dialog.getByLabel("Select a ResearchQuest JSON backup").setInputFiles({ name: "full.json", mimeType: "application/json", buffer: Buffer.from(contents) });
    };
    const compare = dialog.getByRole("button", { name: "Compare matching records" });

    // An untouched export must not report differences.
    await choose(original);
    await compare.press("Enter");
    await expect(dialog.getByText(/^0 records differ, \d+ identical\./)).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel without importing" }).press("Enter");

    const backup = JSON.parse(original);
    const note = backup.notes[0];
    const title = note.title as string;
    backup.notes[0] = { ...note, title: "Title only in the backup" };
    backup.notes.push({ ...note, id: "e5c56336-9463-46c6-b592-f3476480b21c", title: "Receipt note" });
    await choose(JSON.stringify(backup));
    await dialog.getByRole("checkbox", { name: /Projects and Milestones/ }).press("Space");
    await compare.press("Enter");
    await expect(dialog.getByText(`Current: ${title}`, { exact: true })).toBeVisible();
    await expect(dialog.getByText("Backup: Title only in the backup", { exact: true })).toBeVisible();
    await expect(dialog.getByText(/^1 record differs/)).toBeVisible();
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await dialog.getByRole("button", { name: "Hide comparison" }).press("Enter");
    await expect(compare).toBeFocused();
    await dialog.getByRole("button", { name: "Import 1 new record" }).press("Enter");
    await expect(dialog.getByText("Import complete")).toBeVisible();

    const text = await download("Download receipt");
    const receipt = JSON.parse(text);
    expect(receipt.restored.notes).toEqual({ added: 1, alreadyPresent: backup.notes.length - 1 });
    expect(receipt.restored.tasks.added).toBe(0);
    expect(receipt.restored.topic_notes.added).toBe(0);
    expect(text).not.toContain("Receipt note");

    await dialog.getByRole("button", { name: "Done" }).press("Enter");
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole("button", { name: "Data & Backup" }).click();
    await dialog.getByRole("tab", { name: "Export Data" }).click();
    const after = JSON.parse(await download(/Download Backup/));
    expect(after.notes.find((row: { id: string }) => row.id === note.id).title).toBe(title);
  });
}
