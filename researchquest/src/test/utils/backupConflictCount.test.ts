import { beforeEach, expect, it, vi } from "vitest";
import { countBackupConflicts } from "../../utils/backupConflictCount";

const { countIds, select, from } = vi.hoisted(() => {
  const countIds = vi.fn();
  const select = vi.fn(() => ({ in: countIds }));
  return { countIds, select, from: vi.fn(() => ({ select })) };
});
vi.mock("../../lib/supabase", () => ({ supabase: { from } }));

const ids = Array.from({ length: 1_001 }, (_, index) =>
  `00000000-0000-4000-8000-${index.toString(16).padStart(12, "0")}`);

beforeEach(() => vi.clearAllMocks());

it("counts every distinct ID in bounded exact HEAD requests", async () => {
  const existing = new Set(ids.slice(0, 500));
  countIds.mockImplementation(async (_key, batch: string[]) => ({
    count: batch.filter((id) => existing.has(id)).length, error: null,
  }));
  await expect(countBackupConflicts("notes", [...ids, ids[0]])).resolves.toBe(500);
  expect(from).toHaveBeenCalledTimes(11);
  expect(select).toHaveBeenCalledWith("id", { count: "exact", head: true });
  expect(countIds.mock.calls.flatMap(([, batch]) => batch)).toEqual(ids);
  expect(countIds.mock.calls.every(([, batch]) => batch.length <= 100)).toBe(true);
});

it("does not return a partial result if a late batch fails or cannot report its count", async () => {
  countIds.mockResolvedValueOnce({ count: 100, error: null })
    .mockResolvedValueOnce({ count: null, error: null });
  await expect(countBackupConflicts("notes", ids)).rejects.toThrow("Could not verify");
  countIds.mockResolvedValueOnce({ count: 100, error: null })
    .mockResolvedValueOnce({ count: null, error: new Error("Offline") });
  await expect(countBackupConflicts("notes", ids)).rejects.toThrow("Offline");
  expect(countIds).toHaveBeenCalledTimes(4);
});
