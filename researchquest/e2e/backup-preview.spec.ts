import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { enableDemoMode, gotoDemoView } from "./a11y";

test("backup restore adds only new records and preserves existing ones", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/");
  await page.getByRole("button", { name: "Go to full workspace" }).click();
  await page.getByRole("button", { name: "Data & Backup" }).click();
  const dialog = page.getByRole("dialog", { name: "Data Management" });
  async function downloadBackup() {
    const downloadPromise = page.waitForEvent("download");
    await dialog.getByRole("button", { name: /Download Backup/ }).click();
    return readFile(await (await downloadPromise).path());
  }
  const original = await downloadBackup();
  const backup = JSON.parse(original.toString());

  await dialog.getByRole("tab", { name: "Import Data" }).click();
  const fileInput = dialog.getByLabel("Select a ResearchQuest JSON backup");
  const alert = dialog.getByRole("alert");
  await expect(alert).toBeEmpty();
  const initialAlert = await alert.evaluateHandle((element) => element);
  for (const [contents, message] of [
    ['{"metadata":', "This file is not valid JSON."],
    ['{"kind":"ordinary-non-backup"}', "This is not a valid ResearchQuest backup."],
  ]) {
    await fileInput.setInputFiles({
      name: "invalid.json", mimeType: "application/json", buffer: Buffer.from(contents),
    });
    await expect(alert).toHaveText(message);
    expect(await alert.evaluate((element, initial) => element === initial, initialAlert)).toBe(true);
    await expect(dialog.getByRole("button", { name: "Select backup file", exact: true })).toBeEnabled();
  }
  await fileInput.setInputFiles({ name: "demo-backup.json", mimeType: "application/json", buffer: original });

  await expect(dialog.getByText("Nothing new to import.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Import/ })).toHaveCount(0);
  const notes = dialog.getByRole("checkbox", { name: /Notes/ });
  await expect(notes).toBeChecked();
  await notes.uncheck();
  await expect(dialog.getByText("Nothing new to import.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel without importing" }).click();
  await expect(dialog.getByText("Upload Backup File")).toBeVisible();

  const existing = { ...backup.notes[0] };
  const newNote = {
    ...existing,
    id: "e5c56336-9463-46c6-b592-f3476480b21c",
    title: "Mixed backup: new note",
    markdown_body: "This note should be added.",
  };
  backup.notes[0] = { ...existing, title: "Overwritten by backup", markdown_body: "This should never replace the existing note." };
  backup.notes.push(newNote);
  await fileInput.setInputFiles({
    name: "mixed-backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(dialog.getByRole("button", { name: "Import 1 new record" })).toBeEnabled();
  await notes.uncheck();
  await expect(dialog.getByText("Nothing new to import.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Import/ })).toHaveCount(0);
  await notes.check();
  await dialog.getByRole("button", { name: "Import 1 new record" }).click();
  await expect(dialog.getByText("Import complete")).toBeVisible();
  await expect(dialog.getByText(/Added 1 records?\./)).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();

  await page.reload();
  await page.getByRole("button", { name: "Data & Backup" }).click();
  await dialog.getByRole("tab", { name: "Export Data" }).click();
  const after = JSON.parse((await downloadBackup()).toString()) as {
    notes: Array<{ id: string; title: string; markdown_body: string }>;
  };
  expect(after.notes.filter((note) => note.id === existing.id)).toEqual([existing]);
  expect(after.notes.filter((note) => note.id === newNote.id)).toEqual([expect.objectContaining({
    title: newNote.title, markdown_body: newNote.markdown_body,
  })]);
});
