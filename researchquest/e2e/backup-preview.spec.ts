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

  // Full demo backups also carry Projects and Milestones (#1712), whose
  // existing records are only checked at import time. This spec covers the
  // per-collection preview, so restore the pair separately.
  const projects = dialog.getByRole("checkbox", { name: /Projects and Milestones/ });
  await projects.uncheck();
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
  await projects.uncheck();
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

test("Data & Backup explains when the selected export exceeds the restore limit", async ({ page, context }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/");
  await page.getByRole("button", { name: "Go to full workspace" }).click();
  await page.getByRole("button", { name: "Data & Backup" }).click();
  const dialog = page.getByRole("dialog", { name: "Data Management" });
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: /Download Backup/ }).click();
  const original = JSON.parse((await readFile(await (await download).path())).toString());
  const fixture = {
    // A full demo export is marked as a project backup (#1712); this notes-only
    // fixture omits Projects and Milestones, so it uses the plain backup marker.
    metadata: { ...original.metadata, appName: "ResearchQuest", version: "1.0" },
    papers: [], tasks: [], ideas: [], topics: [], topicNotes: [], topicPapers: [], topicIdeas: [], user: null,
    notes: Array.from({ length: 220 }, (_, index) => ({
      ...original.notes[0],
      id: `55555555-5555-4555-8555-${String(index).padStart(12, "0")}`,
      markdown_body: "",
    })),
  };
  const limit = 5 * 1024 * 1024;
  const room = limit - Buffer.byteLength(JSON.stringify(fixture));
  const body = "🌱".repeat(Math.floor(room / (4 * fixture.notes.length)));
  for (const note of fixture.notes) note.markdown_body = body;
  fixture.notes[0].markdown_body += "a".repeat(limit - Buffer.byteLength(JSON.stringify(fixture)));
  await dialog.getByRole("tab", { name: "Import Data" }).click();
  await dialog.getByLabel("Select a ResearchQuest JSON backup").setInputFiles({
    name: "notes.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await dialog.getByRole("button", { name: "Import 220 new records" }).click();
  await expect(dialog.getByText("Import complete")).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Data & Backup" }).click();
  await dialog.getByRole("tab", { name: "Export Data" }).click();
  await page.setViewportSize({ width: 1280, height: 540 });
  const downloads: string[] = [];
  page.on("download", file => downloads.push(file.suggestedFilename()));
  const action = dialog.getByRole("button", { name: /Download Backup/ });
  const profile = dialog.getByRole("checkbox", { name: /Profile and progress/ });
  await profile.focus();
  await page.keyboard.press("Tab");
  await expect(action).toBeFocused();
  await page.keyboard.press("Enter");
  const warning = dialog.getByRole("alert");
  await expect(warning).toContainText("5 MiB restore limit");
  await expect(warning).toBeInViewport({ ratio: 1 });
  await expect(action).toBeInViewport({ ratio: 1 });
  await expect(action).toBeFocused();
  expect(downloads).toEqual([]);

  await page.setViewportSize({ width: 390, height: 540 });
  await expect(warning).toBeInViewport({ ratio: 1 });
  await expect(action).toBeInViewport({ ratio: 1 });
  await expect(action).toBeFocused();

  await dialog.getByRole("checkbox", { name: /^Notes/ }).uncheck();
  const retry = page.waitForEvent("download");
  await action.click();
  const partial = JSON.parse(await readFile(await (await retry).path(), "utf8"));
  expect(partial.notes).toEqual([]);
  await expect(warning).toBeEmpty();
});
