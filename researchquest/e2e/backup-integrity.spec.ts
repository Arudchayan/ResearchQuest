import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { enableDemoMode, gotoDemoView } from "./a11y";
import { chooseAccount } from "./shell";

test("a research-only backup reports its contents and an edited copy fails the offline check", async ({ context, page }) => {
  await enableDemoMode(context);
  await gotoDemoView(page, "/tasks");
  await chooseAccount(page, "Data and backup");
  const dialog = page.getByRole("dialog", { name: "Data Management" });
  await expect(dialog.getByText(/selected research records · \d+ topic connections?$/)).toBeVisible();
  const summary = await dialog.getByText(/selected research records ·/).innerText();
  await dialog.getByRole("button", { name: "Research data only" }).click();
  await expect(dialog.getByText(/^Left out: your profile and progress; Projects and Milestones;/)).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", { name: /^Download Backup/ }).click(),
  ]);
  const file = JSON.parse(await readFile((await download.path())!, "utf8"));
  expect(file.user).toBeNull();
  expect(file).not.toHaveProperty("researchProjects");
  const records = ["notes", "papers", "ideas", "tasks", "topics", "researchGoals"]
    .reduce((sum, key) => sum + (file[key]?.length ?? 0), 0);
  const connections = file.topicNotes.length + file.topicPapers.length + file.topicIdeas.length;
  expect(summary).toBe(`${records} selected research records · ${connections} topic connections`);
  await expect(dialog.getByRole("status")).toContainText(`${records} records, ${connections} topic connections`);

  await dialog.getByRole("tab", { name: "Backup health" }).click();
  const picker = dialog.getByLabel("Backup file to check");
  const upload = (value: unknown) => picker.setInputFiles({ name: "copy.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(value, null, 4)) });
  await upload(file);
  await expect(dialog.getByText(/^Integrity check passed/)).toBeVisible();
  file.notes[0].markdown_body += " ";
  await upload(file);
  await expect(dialog.getByRole("alert")).toContainText("Integrity check failed");
});
