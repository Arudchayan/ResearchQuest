import { describe, expect, it } from "vitest";
import { readBackupForPreview, summarizeBackup } from "../../utils/backupHealth";

const task = { id: "fixture", title: "Fixture" };
const backup = {
  metadata: { appName: "ResearchQuest", version: "1.0", consistency: "verified" },
  notes: [task, { id: "second", title: "Second" }], papers: [task], tasks: [task], ideas: [], topics: [],
};
const file = (contents: unknown, name = "backup.json") => new File([JSON.stringify(contents)], name);

describe("read-only backup health", () => {
  it("shows the contents and explicit verification marker", async () => {
    expect(summarizeBackup(await readBackupForPreview(file(backup)))).toEqual({
      verified: true, counts: [1, 2, 1, 0],
    });
  });

  it.each(["unverified", undefined])("does not infer verification from a renamed file (%s)", async consistency => {
    const parsed = await readBackupForPreview(file({ ...backup, metadata: { ...backup.metadata, consistency } }, "researchquest_backup_verified.json"));
    expect(summarizeBackup(parsed).verified).toBe(false);
  });

  it("returns a readable error for unreadable or invalid files", async () => {
    const unreadable = file(backup);
    Object.defineProperty(unreadable, "text", { value: async () => { throw new Error("fixture"); } });
    await expect(readBackupForPreview(unreadable)).rejects.toThrow("Could not read this backup file.");
    await expect(readBackupForPreview(new File(["{"], "broken.json"))).rejects.toThrow(SyntaxError);
  });
});
