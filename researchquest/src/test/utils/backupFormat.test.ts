import { describe, expect, it } from "vitest";
import { assertBackupFormat, backupVersionProblem, findBackupRowProblems } from "../../utils/backupFormat";
import { readBackupForPreview } from "../../utils/backupHealth";

const base = () => ({
  metadata: { appName: "ResearchQuest", version: "1.0" },
  notes: [{ id: "n1", markdown_body: "" }], papers: [], ideas: [], tasks: [], topics: [{ id: "t1", name: "Topic" }],
});
const file = (value: unknown) => new File([JSON.stringify(value)], "backup.json");

describe("backup format checks", () => {
  it("accepts a 1.0 backup unchanged", async () => {
    expect(() => assertBackupFormat(base())).not.toThrow();
    expect(await readBackupForPreview(file(base()))).toEqual(base());
  });

  it("blocks missing and unsupported versions before preview", async () => {
    expect(backupVersionProblem({})).toMatch(/does not declare a version/);
    expect(backupVersionProblem({ version: "2.0" })).toMatch(/version 2\.0.*Supported versions: 1\.0/);
    expect(backupVersionProblem({ version: 1 })).toMatch(/invalid/);
    await expect(readBackupForPreview(file({ ...base(), metadata: { appName: "ResearchQuest", version: "9.9" } })))
      .rejects.toThrow(/version 9\.9/);
    await expect(readBackupForPreview(file({ ...base(), metadata: { appName: "ResearchQuest" } })))
      .rejects.toThrow(/does not declare a version/);
  });

  it("names the field paths of a null note and a nameless topic", async () => {
    const bad = { ...base(), notes: [null], topics: [{ id: "t1" }] };
    expect(findBackupRowProblems(bad)).toEqual(["notes[0] is not a record", "topics[0].name must be a name"]);
    await expect(readBackupForPreview(file(bad))).rejects.toThrow(/notes\[0\] is not a record; topics\[0\]\.name must be a name/);
  });

  it("rejects repeated IDs within a file, ignoring case, but allows the same ID across collections", async () => {
    const dup = { ...base(), notes: [{ id: "AA", markdown_body: "one" }, { id: "aa", markdown_body: "two" }] };
    expect(findBackupRowProblems(dup)).toEqual(["notes[1] repeats the ID of notes[0]"]);
    await expect(readBackupForPreview(file(dup))).rejects.toThrow(/repeats the ID/);
    const shared = { ...base(), notes: [{ id: "same", markdown_body: "" }], topics: [{ id: "same", name: "T" }] };
    expect(findBackupRowProblems(shared)).toEqual([]);
  });

  it("validates link rows", () => {
    expect(findBackupRowProblems({ ...base(), topicNotes: [{ id: "l1", topic_id: "t1" }] }))
      .toEqual(["topicNotes[0].note_id must be a note ID"]);
  });
});
