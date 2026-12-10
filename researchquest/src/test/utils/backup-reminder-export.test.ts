import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { beginBackup, recordBackupChange, useBackupStore } from "../../store/backupStore";
import { exportData } from "../../utils/export";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ supabase: { from } }));

const userId = "backup-user";
const input = { userId, user: null, notes: [], papers: [], ideas: [], tasks: [], topics: [] };
const full = { ...input, completeWorkspace: true };
const ids = (prefix: string, count: number) => Array.from({ length: count }, (_, n) =>
  `${prefix}-${String(n + 1).padStart(4, "0")}`);
const linkIds = ids("link", 1001);
const tables: Record<string, Array<{ id: string; user_id: string }>> = {
  notes: ids("note", 1001).map((id) => ({ id, user_id: userId })),
  topics: [{ id: "topic-1", user_id: userId }],
  topic_notes: linkIds.map((id, i) => ({
    id, user_id: userId, note_id: `note-${String(i + 1).padStart(4, "0")}`, topic_id: "topic-1",
  })),
};
const rangeCalls: Array<[string, number]> = [];
let failAt: number | null;
let malformedLink = false;

beforeEach(() => {
  localStorage.clear();
  useBackupStore.setState({ byUser: {} });
  for (let i = 0; i < 50; i++) recordBackupChange(userId);
  rangeCalls.length = 0;
  failAt = null;
  malformedLink = false;
  from.mockImplementation((table: string) => ({
    select: (_cols: string, opts?: { count?: string }) => ({
      eq: (field: string, value: string) => {
        expect([field, value]).toEqual(["user_id", userId]);
        const rows = tables[table] ?? [];
        if (opts?.count !== "exact") return Promise.resolve({ data: rows.slice(0, 1000), error: null });
        return {
          order: (column: string) => {
            expect(column).toBe("id");
            return {
              range: async (start: number, end: number) => {
                rangeCalls.push([table, start]);
                if (table === "topic_notes" && start === failAt) return { data: null, count: null, error: { message: "offline" } };
                const data = rows.slice(start, Math.min(end + 1, start + 400));
                if (malformedLink && table === "topic_notes" && start === 800) data[0] = { ...data[0], id: "duplicate", note_id: "missing" } as (typeof data)[number];
                return { data, count: rows.length, error: null };
              },
            };
          },
        };
      },
    }),
  }));
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:backup-reminder-test");
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

it("uses verified owner-scoped pages for both entities and links before clearing the reminder", async () => {
  await exportData(full);
  const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
  const payload = JSON.parse(await blob.text());
  expect(payload.notes.map((note: { id: string }) => note.id)).toEqual(ids("note", 1001));
  expect(payload.topicNotes.map((link: { id: string }) => link.id)).toEqual(linkIds);
  expect(rangeCalls.filter(([table]) => table === "topic_notes")).toEqual([
    ["topic_notes", 0], ["topic_notes", 400], ["topic_notes", 800],
  ]);
  expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 0, lastBackupAt: expect.any(String) });
});

it("does not download or reset if a later page fails, and an explicit partial export never resets", async () => {
  failAt = 800;
  await expect(exportData(full)).rejects.toThrow("complete backup of topic_notes");
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 50, lastBackupAt: null });
  await exportData(input);
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 50, lastBackupAt: null });
});

it("refuses to clear the reminder when the last page has an orphaned relationship", async () => {
  malformedLink = true;
  await expect(exportData(full)).rejects.toThrow("related records changed");
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(beginBackup(userId)).toMatchObject({ changesSinceBackup: 50, lastBackupAt: null });
});
