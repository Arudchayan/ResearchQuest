import { beforeEach, describe, expect, it, vi } from "vitest";
import { compareBackupRows } from "../../utils/backupDiff";

const rows = vi.hoisted(() => ({ current: [] as Record<string, unknown>[], error: null as null | { code: string }, owners: [] as string[] }));
vi.mock("../../lib/supabase", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: (_column: string, owner: string) => ({
          in: async (_id: string, ids: string[]) => {
            rows.owners.push(owner);
            return { data: rows.error ? null : rows.current.filter((row) => ids.includes(String(row.id))), error: rows.error };
          },
        }),
      }),
    }),
  },
}));

describe("compareBackupRows", () => {
  beforeEach(() => { rows.current = []; rows.error = null; rows.owners = []; });

  it("ignores the account and saved time, matches IDs without case, and reads only this account", async () => {
    rows.current = [{ id: "ab", user_id: "me", updated_at: "2", title: "T", tags: ["a"], archived_at: null }];
    const result = await compareBackupRows([{ table: "notes", rows: [{ id: "AB", user_id: "them", updated_at: "1", title: "T", tags: ["a"] }] }], "me");
    expect(result).toEqual({ records: [], differing: 0, identical: 1 });
    expect(rows.owners).toEqual(["me"]);
  });

  it("shows the text around a late difference and caps records and fields", async () => {
    const long = "x".repeat(5000);
    rows.current = Array.from({ length: 25 }, (_, i) => ({ id: `n${i}`, markdown_body: `${long}old` }));
    const extra = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`field_${i}`, i]));
    const result = await compareBackupRows([{ table: "notes", rows: rows.current.map(({ id }) => ({ id, markdown_body: `${long}new`, ...extra })) }], "me");
    expect(result.differing).toBe(25);
    expect(result.records).toHaveLength(20);
    expect(result.records[0]!.fields).toHaveLength(10);
    expect(result.records[0]!.fields[0]).toEqual({ field: "markdown_body", current: `…${"x".repeat(40)}old`, backup: `…${"x".repeat(40)}new` });
  });

  it("fails rather than reporting an unread table as matching", async () => {
    rows.error = { code: "08000" };
    await expect(compareBackupRows([{ table: "notes", rows: [{ id: "a" }] }], "me")).rejects.toThrow("Could not read");
  });
});
