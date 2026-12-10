import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { beginBackup, recordBackupChange, useBackupStore } from "../../store/backupStore";
import { exportData } from "../../utils/export";

const { eq } = vi.hoisted(() => ({ eq: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ supabase: { from: () => ({ select: () => ({ eq }) }) } }));
const input = { userId: "backup-user", user: null, notes: [], papers: [], ideas: [], tasks: [], topics: [] };

beforeEach(() => {
  localStorage.clear();
  useBackupStore.setState({ byUser: {} });
  recordBackupChange(input.userId);
  eq.mockResolvedValue({ data: [], error: null });
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:backup-reminder-test");
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it("does not reset on failed or intentionally partial downloads, but resets on success", async () => {
  eq.mockRejectedValueOnce(new Error("offline"));
  await expect(exportData(input)).rejects.toThrow("offline");
  await exportData({ ...input, partial: true });
  expect(beginBackup(input.userId)).toMatchObject({ changesSinceBackup: 1, lastBackupAt: null });
  eq.mockResolvedValueOnce({ error: { message: "incomplete links" }, data: null });
  await exportData(input);
  expect(beginBackup(input.userId)).toMatchObject({ changesSinceBackup: 1, lastBackupAt: null });
  await exportData(input);
  expect(beginBackup(input.userId)).toMatchObject({ changesSinceBackup: 0, lastBackupAt: expect.any(String) });
});
