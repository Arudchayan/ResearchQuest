// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportData } from "../../utils/export";
import { importBackup } from "../../utils/import";
import { splitProjectPair } from "../../utils/projectBackup";
import { jsonbBytes } from "../../utils/jsonbBytes";
import { RESTORE_CALL_BYTES, splitPlan } from "../../utils/restoreWorkspace";
import { createRestoreDatabase } from "../mocks/restoreDatabase";

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ supabase: { rpc, from }, isDemoMode: false }));
vi.mock("sonner", () => ({ toast: { loading: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const owner = "a1234567-1234-4123-8123-123456789abc";
const uuid = (kind: number, index: number) => `${String(kind).repeat(8)}-0000-4000-8000-${String(index).padStart(12, "0")}`;
const at = "2026-01-01T00:00:00+00:00";
const row = (kind: number, index: number, values: object) => ({ id: uuid(kind, index), user_id: owner, created_at: at, updated_at: at, ...values });

/** One topic with every paper connected to it. */
function library(papers: number, abstract: string) {
  const numbers = Array.from({ length: papers }, (_, index) => index);
  return {
    user: { id: owner }, notes: [], ideas: [], tasks: [], topicNotes: [], topicIdeas: [], topicQuests: [], researchGoals: [],
    researchProjects: [], researchMilestones: [],
    topics: [row(1, 0, { name: "Sleep and memory" })],
    papers: numbers.map((index) => row(2, index, { title: `Paper ${index}`, authors: ["Ada Lovelace"], abstract, status: "To Read" })),
    topicPapers: numbers.map((index) => row(3, index, { topic_id: uuid(1, 0), paper_id: uuid(2, index) })),
  };
}

let database: ReturnType<typeof createRestoreDatabase>;
beforeEach(() => {
  database = createRestoreDatabase();
  rpc.mockReset();
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

async function exported(snapshot: object) {
  rpc.mockResolvedValueOnce({ data: snapshot, error: null });
  await exportData({ userId: owner, completeWorkspace: true, includeResearchGoals: true, user: null, notes: [], papers: [], ideas: [], tasks: [], topics: [] });
  const file = vi.mocked(URL.createObjectURL).mock.lastCall![0] as Blob;
  rpc.mockImplementation(async (_name: string, { p_data }: { p_data: never }) => database.restore(owner, p_data));
  return { size: file.size, contents: JSON.parse(await file.text()) as object };
}

describe("a large workspace", () => {
  it("exports 5,000 papers with abstracts and restores them in parts that finish in time", async () => {
    const { size, contents } = await exported(library(5000, "Sleep strengthens recall, but only for: some tasks. ".repeat(34)));
    expect(size).toBeGreaterThan(5 * 1024 * 1024);
    await expect(importBackup(contents, owner)).resolves.toMatchObject({ success: true, imported: 10_001, skipped: 0 });
    // Measured on PostgreSQL: 2.4 MiB finished within the usual 8 seconds, 4.9 MiB did not.
    expect(Math.max(...database.calls.map(jsonbBytes))).toBeLessThanOrEqual(2.4 * 1024 * 1024);
    expect(database.rows("papers", owner)).toHaveLength(5000);
    expect(database.rows("topic_papers", owner)).toHaveLength(5000);
  }, 60_000);

  it("adds only the rest after a failure", async () => {
    const { contents } = await exported(library(900, "é, :".repeat(12_000)));
    database.intercept = (_plan, call) => call === 2 ? { data: null, error: { code: "40000", message: "connection lost" } } : undefined;
    const first = await importBackup(contents, owner);
    const kept = database.rows("papers", owner).length;
    expect(kept).toBeGreaterThan(0);
    expect(first).toEqual({ success: false, error: expect.stringMatching(new RegExp(`Already imported ${kept + 1} records\\..*did not confirm`)) });

    database.intercept = undefined;
    await expect(importBackup(contents, owner)).resolves.toMatchObject({ success: true, imported: 1801 - kept - 1, skipped: kept + 1 });
    expect(database.rows("topic_papers", owner)).toHaveLength(900);
    expect(database.calls.every((plan) => jsonbBytes(plan) <= RESTORE_CALL_BYTES)).toBe(true);
  }, 60_000);

  it("says that nothing was imported when the only part is rolled back", async () => {
    const { contents } = await exported(library(3, "Short"));
    database.intercept = () => ({ data: null, error: { code: "23514", message: "check" } });
    await expect(importBackup(contents, owner)).resolves.toEqual({
      success: false, error: "Nothing was imported; the restore was rolled back.",
    });
  });

  it("uses smaller parts when the database runs out of time", async () => {
    const { contents } = await exported(library(40, "Short"));
    database.intercept = (plan) => Object.values(plan).flat().length > 30
      ? { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } } : undefined;
    await expect(importBackup(contents, owner)).resolves.toMatchObject({
      success: true, imported: 81,
      tables: { papers: { added: 40, alreadyPresent: 0 }, topic_papers: { added: 40, alreadyPresent: 0 } },
    });
  });
});

describe("splitting a restore", () => {
  it("keeps the order of the tables, so a link never comes before its records", () => {
    const plan = { topics: [{ id: 1 }], papers: [{ id: 2 }, { id: 3 }], topic_papers: [{ id: 4 }] };
    const parts = splitPlan(plan, jsonbBytes({ topics: [], papers: [], topic_papers: [] }) + 24);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.flatMap((part) => Object.entries(part).flatMap(([table, rows]) => rows.map(({ id }) => `${table}:${id}`))))
      .toEqual(["topics:1", "papers:2", "papers:3", "topic_papers:4"]);
  });

  it("sends every milestone with its project", () => {
    const projects = [row(4, 0, { name: "A" }), row(4, 1, { name: "B" })];
    const milestones = Array.from({ length: 11_000 }, (_, index) =>
      row(5, index, { title: "M", project_id: index % 11 === 0 ? null : projects[index % 2]!.id }));
    const parts = splitProjectPair({ sourceOwner: owner, researchProjects: projects, researchMilestones: milestones });
    expect(parts.length).toBeGreaterThan(2);
    for (const part of parts) {
      expect(part.researchProjects.length + part.researchMilestones.length).toBeLessThanOrEqual(5000);
      const included = new Set<unknown>([null, ...part.researchProjects.map(({ id }) => id)]);
      expect(part.researchMilestones.every(({ project_id }) => included.has(project_id))).toBe(true);
    }
    expect(new Set(parts.flatMap((part) => part.researchMilestones.map(({ id }) => id))).size).toBe(11_000);
  });
});
