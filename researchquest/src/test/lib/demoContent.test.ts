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
      Object.values((idea.evidence_annotations ?? {}) as Record<string, { stance: string; rationale: string }>));
    expect(annotations.every((a) => a.rationale.length > 0)).toBe(true);
    const both = rows("ideas").filter((idea) => {
      const stances = new Set(Object.values((idea.evidence_annotations ?? {}) as Record<string, { stance: string }>)
        .map((a) => a.stance));
      return stances.has("supports") && stances.has("challenges");
    });
    expect(both.length).toBeGreaterThanOrEqual(3);
  });
});
