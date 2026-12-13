import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { beginBackup, recordBackupChange, useBackupStore } from "../../store/backupStore";
import { exportData } from "../../utils/export";

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ supabase: { from, rpc } }));

const userId = "backup-user";
const input = { userId, user: null, notes: [], papers: [], ideas: [], tasks: [], topics: [] };
const full = { ...input, completeWorkspace: true };
const ids = (prefix: string, count: number) => Array.from({ length: count }, (_, n) =>
  `${prefix}-${String(n + 1).padStart(4, "0")}`);
const noteIds = ids("note", 1001);
const linkIds = ids("link", 1001);
const snapshot = {
  user: { id: userId, username: "Snapshot profile" },
  notes: noteIds.map((id) => ({ id, user_id: userId, markdown_body: `Body of ${id}` })),
  topics: [{ id: "topic-1", user_id: userId, name: "Fixture topic" }],
  topicNotes: linkIds.map((id, i) => ({
    id, user_id: userId, note_id: noteIds[i], topic_id: "topic-1",
  })),
  papers: [], ideas: [], tasks: [], topicPapers: [], topicIdeas: [], topicQuests: [],
};

beforeEach(() => {
  localStorage.clear();
  useBackupStore.setState({ byUser: {} });
  for (let i = 0; i < 50; i++) recordBackupChange(userId);
  from.mockReset().mockReturnValue({ select: () => ({ eq: async () => ({ data: [], error: null }) }) });
  rpc.mockReset().mockResolvedValue({ data: snapshot, error: null });
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:backup-reminder-test");
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

const readDownload = async () => {
  const blob = vi.mocked(URL.createObjectURL).mock.lastCall?.[0] as Blob;
  return JSON.parse(await blob.text());
};

it("uses one owner-scoped snapshot for all rows, links and the profile before advancing the reminder", async () => {
  await exportData(full);
  const payload = await readDownload();
  expect(payload.notes.map((note: { id: string }) => note.id)).toEqual(noteIds);
  expect(payload.topicNotes.map((link: { id: string }) => link.id)).toEqual(linkIds);
  expect(payload.user).toEqual(snapshot.user);
  expect(rpc).toHaveBeenCalledExactlyOnceWith("read_backup_snapshot");
  expect(from).not.toHaveBeenCalled();
  expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 0, lastBackupAt: expect.any(String) });
});

it("does not fall back to mixed reads or reset after snapshot failure, and explicit partial exports never reset", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { message: "offline" } });
  await expect(exportData(full)).rejects.toThrow("complete workspace backup");
  expect(from).not.toHaveBeenCalled();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 50, lastBackupAt: null });
  await exportData(input);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 50, lastBackupAt: null });
});

it("does not download or reset after a foreign-owner profile, missing collection, or orphaned relationship", async () => {
  for (const data of [
    { ...snapshot, user: { id: "another-account" } },
    { ...snapshot, topicQuests: undefined },
    {
      ...snapshot,
      topicNotes: [{ ...snapshot.topicNotes[0], note_id: "missing" }],
    },
  ]) {
    rpc.mockResolvedValueOnce({ data, error: null });
    await expect(exportData(full)).rejects.toThrow(/incomplete|missing/);
  }
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 50, lastBackupAt: null });
});

it("does not re-page a snapshot when the first note and its link are replaced at the same count", async () => {
  const after = {
    ...snapshot,
    notes: [...snapshot.notes.slice(1), { id: "replacement", user_id: userId, markdown_body: "Replacement body" }],
    topicNotes: [...snapshot.topicNotes.slice(1), { ...snapshot.topicNotes[0], note_id: "replacement" }],
  };
  rpc.mockResolvedValueOnce({ data: after, error: null });
  await exportData(full);
  const payload = await readDownload();
  expect(payload.notes.map((note: { id: string }) => note.id)).toEqual([...noteIds.slice(1), "replacement"]);
  expect(payload.topicNotes.at(-1).note_id).toBe("replacement");
  expect(from).not.toHaveBeenCalled();
});

it("rejects a missing or malformed note body without downloading or advancing the reminder", async () => {
  for (const note of [
    { id: noteIds[0], user_id: userId },
    { id: noteIds[0], user_id: userId, markdown_body: null },
    { id: noteIds[0], user_id: userId, markdown_body: 42 },
  ]) {
    rpc.mockResolvedValueOnce({ data: {
      ...snapshot,
      notes: [note, ...snapshot.notes.slice(1)],
    }, error: null });
    await expect(exportData(full)).rejects.toThrow("incomplete");
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 50, lastBackupAt: null });
  }
});

it("accepts and preserves an intentionally empty note body", async () => {
  const blankNote = { ...snapshot.notes[0], markdown_body: "" };
  rpc.mockResolvedValueOnce({ data: {
    ...snapshot,
    notes: [blankNote, ...snapshot.notes.slice(1)],
  }, error: null });
  await exportData(full);
  expect((await readDownload()).notes[0]).toEqual(blankNote);
  expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 0, lastBackupAt: expect.any(String) });
});

it("does not reset the reminder for a UTF-8 backup beyond the restore limit", async () => {
  const huge = { ...snapshot, notes: [{ ...snapshot.notes[0], markdown_body: "é".repeat(2_621_441) }] };
  rpc.mockResolvedValueOnce({ data: { ...huge, topicNotes: [] }, error: null });
  await expect(exportData(full)).rejects.toThrow("5 MiB restore limit");
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 50, lastBackupAt: null });
});
