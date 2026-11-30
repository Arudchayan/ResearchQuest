import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("restore preview excludes existing records from the import action", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/");
  await page.getByRole("button", { name: "Go to full workspace" }).click();
  await page.getByRole("button", { name: "Data & Backup" }).click();
  const dialog = page.getByRole("dialog", { name: "Data Management" });
  const downloadPromise = page.waitForEvent("download");
  await dialog.getByRole("button", { name: /Download Backup/ }).click();
  const download = await downloadPromise;
  const original = await readFile(await download.path());
  const backup = JSON.parse(original.toString());

  await dialog.getByRole("tab", { name: "Import Data" }).click();
  const fileInput = dialog.getByLabel("Select a ResearchQuest JSON backup");
  await fileInput.setInputFiles({ name: "demo-backup.json", mimeType: "application/json", buffer: original });

  await expect(dialog.getByText("Nothing new to import.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Import/ })).toHaveCount(0);
  const notes = dialog.getByRole("checkbox", { name: /Notes/ });
  await expect(notes).toBeChecked();
  await notes.uncheck();
  await expect(dialog.getByText("Nothing new to import.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel without importing" }).click();
  await expect(dialog.getByText("Upload Backup File")).toBeVisible();

  backup.notes.push({ ...backup.notes[0], id: "e5c56336-9463-46c6-b592-f3476480b21c" });
  await fileInput.setInputFiles({
    name: "mixed-backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(dialog.getByRole("button", { name: "Import 1 new record" })).toBeEnabled();
  await notes.uncheck();
  await expect(dialog.getByText("Nothing new to import.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Import/ })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel without importing" }).click();
});
