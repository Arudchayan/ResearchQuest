import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toOwnBackup } from "../../utils/backupOwner";
import { importBackup } from "../../utils/import";
import { md5 } from "../../utils/md5";
import { createRestoreDatabase } from "../mocks/restoreDatabase";

const { rpc, from, getSession } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), getSession: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ supabase: { rpc, from, auth: { getSession } }, isDemoMode: false }));
vi.mock("sonner", () => ({ toast: { loading: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const A = "a1234567-1234-4123-8123-123456789abc";
const B = "b1234567-1234-4123-8123-123456789abc";
const uuid = (digit: string) => `${digit.repeat(8)}-1111-4111-8111-${digit.repeat(12)}`;
const [NOTE, OTHER_NOTE, PAPER, IDEA, TASK, TOPIC, PROJECT, STRANGER] = ["1", "2", "3", "4", "5", "6", "7", "8"].map(uuid) as [
  string, string, string, string, string, string, string, string];
const at = "2026-01-01T00:00:00+00:00";
const row = (id: string, values: object) => ({ id, user_id: A, created_at: at, updated_at: at, ...values });
const EVIDENCE = { stance: "challenges", rationale: "Small sample", locator: "p. 4", quote: "Twelve people\ntook part." };
const backup = {
  metadata: { appName: "ResearchQuest", version: "1.0" },
  user: { id: A },
  notes: [
    row(NOTE, {
      title: "Reading", tags: [], linked_entity_ids: [PAPER, IDEA],
      markdown_body: `See [notes](/notes/${OTHER_NOTE}#method), [it](https://app.example/papers/${PAPER.toUpperCase()}) and https://example.com/${STRANGER}`,
    }),
    row(OTHER_NOTE, { title: "Method", markdown_body: "", tags: [], linked_entity_ids: [] }),
  ],
  papers: [row(PAPER, { title: "Paper", authors: [], status: "To Read", topic_ids: [TOPIC] })],
  ideas: [row(IDEA, {
    title: "Idea", description: `From /papers/${PAPER}`, stage: "Seed", linked_note_ids: [NOTE], linked_paper_ids: [PAPER],
    evidence_annotations: { [NOTE]: { stance: "supports" }, [PAPER]: EVIDENCE },
  })],
  tasks: [row(TASK, { title: "Task", completed: false, priority: "low", source_idea_id: IDEA, project_id: PROJECT })],
  topics: [row(TOPIC, { name: "Topic", description: "" })],
  topicNotes: [row(uuid("a"), { topic_id: TOPIC, note_id: NOTE, pinned_at: at })],
  topicPapers: [row(uuid("b"), { topic_id: TOPIC, paper_id: PAPER, memo: "Start here" })],
  topicIdeas: [row(uuid("c"), { topic_id: TOPIC, idea_id: IDEA })],
  topicQuests: [row(uuid("d"), { topic_id: TOPIC, objective: "Read", target_count: 3, progress_count: 1, status: "active" })],
  researchGoals: [],
};

let database: ReturnType<typeof createRestoreDatabase>;
beforeEach(() => {
  database = createRestoreDatabase();
  rpc.mockReset().mockImplementation(async (_name: string, { p_data }: { p_data: never }) => database.restore(B, p_data));
  const empty = { data: [], error: null };
  const chain: object = Object.assign(Promise.resolve(empty), { eq: () => chain, in: () => chain, limit: () => chain });
  from.mockReset().mockReturnValue({ select: () => chain });
});

const plan = { topics: backup.topics, notes: backup.notes, papers: backup.papers, ideas: backup.ideas };

describe("a backup made by another account", () => {
  it("restores while that account still has its records, with every link intact", async () => {
    // The first account's rows are there, and invisible to the second one.
    expect(database.restore(A, plan as never)).toMatchObject({ error: null });
    await expect(importBackup(backup, B)).resolves.toMatchObject({ success: true, imported: 10, skipped: 0 });

    const only = (table: string) => database.rows(table, B)[0]!;
    const [reading, method] = ["Reading", "Method"].map((title) => database.rows("notes", B).find((note) => note.title === title)!);
    const [paper, idea, task, topic] = ["papers", "ideas", "tasks", "topics"].map(only) as [typeof reading, typeof reading, typeof reading, typeof reading];
    expect(reading!.linked_entity_ids).toEqual([paper!.id, idea!.id]);
    expect(reading!.markdown_body).toBe(
      `See [notes](/notes/${method!.id}#method), [it](https://app.example/papers/${paper!.id}) and https://example.com/${STRANGER}`);
    expect(paper!.topic_ids).toEqual([topic!.id]);
    expect(idea).toMatchObject({
      description: `From /papers/${paper!.id}`, linked_note_ids: [reading!.id], linked_paper_ids: [paper!.id],
      evidence_annotations: { [reading!.id]: { stance: "supports" }, [paper!.id]: EVIDENCE },
    });
    expect(task).toMatchObject({ source_idea_id: idea!.id });
    expect(only("topic_notes")).toMatchObject({ topic_id: topic!.id, note_id: reading!.id, pinned_at: at });
    expect(only("topic_papers")).toMatchObject({ topic_id: topic!.id, paper_id: paper!.id, memo: "Start here" });
    expect(only("topic_ideas")).toMatchObject({ topic_id: topic!.id, idea_id: idea!.id });
    expect(only("topic_quests").topic_id).toBe(topic!.id);
    // Nothing of the first account changed.
    expect(database.rows("notes", A).map(({ id }) => id)).toEqual([NOTE, OTHER_NOTE]);
  });

  it("adds nothing when it is restored again", async () => {
    await importBackup(backup, B);
    await expect(importBackup(backup, B)).resolves.toMatchObject({ success: true, imported: 0, skipped: 10 });
  });

  it("connects records that are restored one kind at a time", async () => {
    // As the dialog does it: the whole file is read, then kinds are left out.
    const mine = toOwnBackup(backup, B);
    const none = { topics: [], topicNotes: [], topicPapers: [], topicIdeas: [], topicQuests: [], tasks: [] };
    await importBackup({ ...mine, ...none, papers: [], ideas: [] }, B);
    await importBackup({ ...mine, ...none, notes: [] }, B);
    const note = database.rows("notes", B).find(({ title }) => title === "Reading")!;
    expect(note.linked_entity_ids).toEqual([database.rows("papers", B)[0]!.id, database.rows("ideas", B)[0]!.id]);
  });

  it("points a task at the project under the ID the database gives it", () => {
    const project = { id: PROJECT.toUpperCase(), user_id: A, name: "Thesis" };
    const mine = toOwnBackup({ ...backup, researchProjects: [project], researchMilestones: [] }, B);
    const stored = createHash("md5").update(`rq-project:${B}:${A}:${PROJECT}`).digest("hex");
    expect((mine.tasks[0] as { project_id?: string }).project_id!.replace(/-/g, "")).toBe(stored);
    // The restore function checks these against the account they came from.
    expect(mine.researchProjects).toEqual([project]);
  });
});

it("leaves the account's own backup as it is", () => {
  expect(toOwnBackup(backup, A)).toBe(backup);
});

it.each(["", "abc", "a".repeat(55), "a".repeat(56), "a".repeat(64), "rq-project:1:2:".repeat(20)])("matches the database's md5 for %j", (text) => {
  expect(md5(text)).toBe(createHash("md5").update(text).digest("hex"));
});
