/** The demo is shown to researchers as example scholarship, so it has to be right. */
import { describe, expect, it, vi } from "vitest";
import fixture from "../fixtures/demo-papers.json";
import { buildDemoTables, type Row } from "../../lib/demoData";

const tables = buildDemoTables();
const rows = (table: string) => tables[table] ?? [];
const ids = (table: string) => new Set(rows(table).map((row) => row.id as string));
const list = (row: Row, field: string) => (row[field] ?? []) as string[];

describe("demo publications", () => {
  it("shows exactly the checked works, with their checked details", () => {
    expect(rows("papers").map((p) => p.doi).sort()).toEqual(Object.keys(fixture.works).sort());
    for (const paper of rows("papers")) {
      const { checked_against: source, ...expected } =
        fixture.works[paper.doi as keyof typeof fixture.works] as Record<string, unknown>;
      expect(source).toMatch(/^https:\/\//);
      const shown = Object.fromEntries(
        ["title", "authors", "doi", "publication_date", "venue", "volume", "issue", "pages", "work_type"]
          .flatMap((field) => (paper[field] === undefined ? [] : [[field, paper[field]]])),
      );
      expect({ id: paper.id, ...shown }).toEqual({ id: paper.id, ...expected });
      // A paraphrase must never sit where the authors' abstract belongs.
      expect(paper.abstract).toBeUndefined();
    }
  });

  it("offers only real, checked publications as sample leads", () => {
    expect(rows("feed_items").length).toBeGreaterThan(0);
    for (const item of rows("feed_items")) {
      const { doi, authors } = item.payload as { doi: string; authors: string[] };
      expect({ title: item.title, authors, publication_date: String(item.published_at).slice(0, 10) })
        .toEqual(fixture.leads[doi as keyof typeof fixture.leads]);
      expect(rows("papers").map((p) => p.doi)).not.toContain(doi);
    }
  });
});

describe("demo consistency", () => {
  it("links only records that exist", () => {
    const entities = new Set(["papers", "notes", "ideas", "topics"].flatMap((t) => [...ids(t)]));
    for (const note of rows("notes")) {
      for (const id of list(note, "linked_entity_ids")) expect(entities).toContain(id);
    }
    for (const idea of rows("ideas")) {
      for (const id of list(idea, "linked_paper_ids")) expect(ids("papers")).toContain(id);
      for (const id of list(idea, "linked_note_ids")) expect(ids("notes")).toContain(id);
      const linked = [...list(idea, "linked_paper_ids"), ...list(idea, "linked_note_ids")];
      for (const id of Object.keys((idea.evidence_annotations ?? {}) as object)) expect(linked).toContain(id);
    }
    for (const paper of rows("papers")) {
      const filed = rows("topic_papers").filter((l) => l.paper_id === paper.id).map((l) => l.topic_id);
      expect([paper.id, list(paper, "topic_ids").sort()]).toEqual([paper.id, filed.sort()]);
    }
    for (const [table, column, target] of [
      ["topic_notes", "note_id", "notes"], ["topic_papers", "paper_id", "papers"], ["topic_ideas", "idea_id", "ideas"],
    ] as const) {
      for (const link of rows(table)) {
        expect(ids("topics")).toContain(link.topic_id);
        expect(ids(target)).toContain(link[column]);
      }
    }
    const focused = rows("focus_sessions").flatMap((session) => session.target_id ?? []);
    for (const id of focused) expect(entities).toContain(id);
  });

  it("states profile totals that match the records", () => {
    const [profile] = rows("user_profiles");
    expect(profile).toMatchObject({
      papers_count: rows("papers").length,
      notes_count: rows("notes").length,
      tasks_completed_count: rows("tasks").filter((t) => t.completed).length,
      current_streak: rows("daily_logs").length,
      longest_streak: rows("daily_logs").length,
      current_level: Math.floor((profile!.total_xp as number) / 500) + 1,
    });
    // No badge may claim more than the workspace holds.
    expect(rows("research_achievements").map((a) => a.achievement_type)).not.toContain("task_warrior");
  });

  it("reads as a live workspace: one overdue task, reasoned evidence on both sides", () => {
    vi.useFakeTimers({ now: new Date(2026, 0, 1, 0, 30) });
    try {
      const seeded = buildDemoTables();
      const open = seeded.tasks!.filter((t) => !t.completed);
      expect(open.filter((t) => (t.due_date as string) < "2026-01-01")).toHaveLength(1);
      expect(open.filter((t) => t.due_date === "2026-01-01")).toHaveLength(1);
      for (const idea of seeded.ideas!) {
        expect((idea.next_review_date as string | undefined) ?? "2026-01-02").not.toBe("2026-01-01");
      }
    } finally {
      vi.useRealTimers();
    }
    const annotations = rows("ideas").flatMap((idea) =>
      Object.values((idea.evidence_annotations ?? {}) as Record<string, { rationale: string }>));
    expect(annotations.every((a) => a.rationale.length > 0)).toBe(true);
  });

  it("tells one story: finished work, evidence in the library first, everything filed", () => {
    const papers = new Map(rows("papers").map((p) => [p.id as string, p]));
    const added = (id: string) => String(papers.get(id)!.created_at);
    // A task about reading a paper is done exactly when that paper is.
    for (const [taskId, paperId] of [
      ["task-0001", "paper-0001"], ["task-0005", "paper-0008"], ["task-0007", "paper-0006"],
    ] as const) {
      const done = rows("tasks").find((t) => t.id === taskId)!.completed;
      expect([taskId, done]).toEqual([taskId, papers.get(paperId)!.status === "Read"]);
    }
    for (const note of rows("notes")) {
      for (const id of list(note, "linked_entity_ids").filter((id) => papers.has(id))) {
        expect([note.id, id, added(id) <= String(note.created_at)]).toEqual([note.id, id, true]);
      }
    }
    for (const idea of rows("ideas")) {
      for (const stage of (idea.stage_history ?? []) as { at: string }[]) {
        for (const id of list(idea, "linked_paper_ids")) {
          expect([idea.id, id, added(id) <= stage.at]).toEqual([idea.id, id, true]);
        }
      }
    }
    // A finding cannot be quoted from a paper nobody has opened.
    for (const idea of rows("ideas")) {
      for (const id of Object.keys((idea.evidence_annotations ?? {}) as object).filter((id) => papers.has(id))) {
        expect([idea.id, id, papers.get(id)!.status]).not.toEqual([idea.id, id, "To Read"]);
      }
    }
    const filed = (table: string, column: string) => new Set(rows(table).map((link) => link[column]));
    for (const idea of rows("ideas")) {
      expect(filed("topic_ideas", "idea_id")).toContain(idea.id);
      for (const id of Object.keys((idea.evidence_annotations ?? {}) as object).filter((id) => papers.has(id))) {
        expect(filed("topic_papers", "paper_id")).toContain(id);
      }
    }
  });

  it("opens on a claim with a supporting and a challenging paper", () => {
    const [first] = rows("topic_ideas").filter((link) => link.topic_id === "topic-ai-agents");
    const hero = rows("ideas").find((idea) => idea.id === first!.idea_id)!;
    const evidence = Object.entries(hero.evidence_annotations as Record<string, { stance: string }>);
    expect(evidence.map(([, a]) => a.stance).sort()).toEqual(["challenges", "supports"]);
    const filed = rows("topic_papers").filter((l) => l.topic_id === "topic-ai-agents").map((l) => l.paper_id);
    for (const [paperId] of evidence) expect(filed).toContain(paperId);
  });

  it("claims no more support than it holds", () => {
    // Nothing here has two independent tests of its claim, so nothing is past Developing.
    for (const idea of rows("ideas")) expect(["Seed", "Developing"]).toContain(idea.stage);
  });

  it("quotes figures and locators exactly as checked", () => {
    const figure = /\d|\bhalf\b|\bquarter|three in four/i;
    const prose = [
      ...rows("notes")
        .filter((note) => list(note, "linked_entity_ids").some((id) => id.startsWith("paper-")))
        .flatMap((note) => String(note.markdown_body).split("\n")),
      ...rows("ideas").flatMap((idea) =>
        Object.values((idea.evidence_annotations ?? {}) as Record<string, { rationale: string }>)
          .map((a) => a.rationale)),
    ];
    expect(prose.filter((line) => figure.test(line))).toEqual(fixture.statements.map((s) => s.text));
    const sources = fixture.statements.flatMap((statement) => statement.checked_against ?? []);
    expect(sources.filter((source) => !source.startsWith("https://"))).toEqual([]);
  });
});
