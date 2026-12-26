// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { beginBackup, recordBackupChange, useBackupStore } from "../../store/backupStore";
import type { UserProfile } from "../../types/database";
import { exportData } from "../../utils/export";

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ supabase: { from, rpc } }));

const userId = "a1234567-1234-4123-8123-123456789abc";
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
  papers: [], ideas: [], tasks: [], topicPapers: [], topicIdeas: [], topicQuests: [], researchProjects: [], researchMilestones: [],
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
  expect(rpc).toHaveBeenCalledExactlyOnceWith("read_backup_snapshot_with_projects");
  expect(from).not.toHaveBeenCalled();
  expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 0, lastBackupAt: expect.any(String) });
});

it("does not fall back to mixed reads or reset after snapshot failure, and explicit partial exports never reset", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { code: "57014", message: "offline" } });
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
  const payload = await readDownload();
  expect(payload.notes[0]).toEqual(blankNote);
  expect(payload.metadata).toHaveProperty("consistency", "verified");
  expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 0, lastBackupAt: expect.any(String) });
});

it("does not reset the reminder for a UTF-8 backup beyond the restore limit", async () => {
  const huge = { ...snapshot, notes: [{ ...snapshot.notes[0], markdown_body: "é".repeat(2_621_441) }] };
  rpc.mockResolvedValueOnce({ data: { ...huge, topicNotes: [] }, error: null });
  await expect(exportData(full)).rejects.toThrow("5 MiB restore limit");
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 50, lastBackupAt: null });
});

it.each(["PGRST202", "PGRST204", "42703"])("downloads a marked, unverified copy for missing snapshot schema %s without clearing the reminder", async (code) => {
  const tableRows: Record<string, Array<{ id: string }>> = {
    notes: snapshot.notes, topics: snapshot.topics, topic_notes: snapshot.topicNotes,
  };
  from.mockImplementation((table: string) => ({
    select: () => ({ eq: (_column: string, owner: string) => {
      expect(owner).toBe(userId);
      return { order: () => ({ range: async (offset: number, end: number) => {
        const rows = tableRows[table] ?? [];
        expect(end - offset).toBe(499);
        return { data: rows.slice(offset, offset + 500), count: rows.length, error: null };
      } }) };
    } }),
  }));
  rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } })
    .mockResolvedValueOnce({ data: null, error: { code } });
  const click = vi.mocked(HTMLAnchorElement.prototype.click);
  await expect(exportData({ ...full, user: snapshot.user as UserProfile })).resolves.toMatchObject({ unverified: true });
  const payload = await readDownload();
  expect(payload.metadata).toMatchObject({ version: "1.0", consistency: "unverified" });
  expect(payload.notes.map((row: { id: string }) => row.id)).toEqual(noteIds);
  expect(payload.topicNotes.map((row: { id: string }) => row.id)).toEqual(linkIds);
  const requestedTables = from.mock.calls.map(([table]) => table);
  expect(new Set(requestedTables)).toEqual(new Set([
    "notes", "papers", "ideas", "tasks", "topics", "topic_notes", "topic_papers", "topic_ideas", "topic_quests",
  ]));
  expect(requestedTables.filter((table) => table === "notes")).toHaveLength(3);
  expect(requestedTables.filter((table) => table === "topic_notes")).toHaveLength(3);
  expect(click).toHaveBeenCalledTimes(1);
  expect((click.mock.contexts[0] as HTMLAnchorElement).download).toMatch(/^researchquest_backup_unverified_/);
  expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 50, lastBackupAt: null });
});

it("fails closed when a fallback table read fails", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } })
    .mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } });
  from.mockReturnValue({ select: () => ({ eq: () => ({ order: () => ({
    range: async () => ({ data: null, count: null, error: { code: "42501" } }),
  }) }) }) });
  await expect(exportData(full)).rejects.toThrow("Try again");
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 50, lastBackupAt: null });
});

it("keeps a coherent legacy download unverified when the project snapshot is missing", async () => {
  const { researchProjects: _projects, researchMilestones: _milestones, ...legacy } = snapshot;
  rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } })
    .mockResolvedValueOnce({ data: legacy, error: null });
  await expect(exportData(full)).resolves.toMatchObject({ unverified: true });
  const payload = await readDownload();
  expect(payload.metadata).toMatchObject({ appName: "ResearchQuest", consistency: "unverified" });
  expect(payload).not.toHaveProperty("researchProjects");
  expect(from).not.toHaveBeenCalled();
  expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 50, lastBackupAt: null });
});

it("writes a research-only copy from the complete reader without profile, projects, verification or reminder reset", async () => {
  await exportData({ ...full, omitProfile: true });
  const payload = await readDownload();
  expect(rpc).toHaveBeenCalledExactlyOnceWith("read_backup_snapshot");
  expect(payload.user).toBeNull();
  expect(payload.notes).toEqual(snapshot.notes);
  expect(payload.topicNotes).toEqual(snapshot.topicNotes);
  expect(payload.metadata.appName).toBe("ResearchQuest");
  expect(payload.metadata).not.toHaveProperty("consistency");
  expect(payload).not.toHaveProperty("researchProjects");
  expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 50, lastBackupAt: null });
});
