import { describe, expect, it } from "vitest";
import {
  buildReviewQueue,
  listIdeaEvidence,
  localDateISO,
  readStageHistory,
  stageNeedsReadinessReview,
  summarizeIdeaEvidence,
} from "../../../components/ideas/ideaResearch";
import type { Idea } from "../../../types/database";

const idea = (overrides: Partial<Idea> = {}): Idea => ({
  id: "i",
  user_id: "u",
  title: "Idea",
  stage: "Seed",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  ...overrides,
});

describe("stageNeedsReadinessReview", () => {
  it("reviews forward moves into Supported and Mature only", () => {
    expect(stageNeedsReadinessReview("Developing", "Supported")).toBe(true);
    expect(stageNeedsReadinessReview("Seed", "Mature")).toBe(true);
    expect(stageNeedsReadinessReview("Seed", "Developing")).toBe(false);
    expect(stageNeedsReadinessReview("Supported", "Developing")).toBe(false);
    expect(stageNeedsReadinessReview("Mature", "Supported")).toBe(false);
  });
});

describe("evidence summary", () => {
  it("counts stances and keeps legacy links readable as unclassified", () => {
    const legacy = idea({ linked_note_ids: ["n1"], linked_paper_ids: ["p1"] });
    expect(listIdeaEvidence(legacy).map((ref) => ref.annotation)).toEqual([{}, {}]);
    expect(summarizeIdeaEvidence(legacy)).toMatchObject({ total: 2, unclassified: 2 });

    const classified = idea({
      linked_note_ids: ["n1", "n2"],
      linked_paper_ids: ["p1"],
      evidence_annotations: {
        n1: { stance: "supports", rationale: "Replicates" },
        p1: { stance: "challenges" },
      },
    });
    expect(summarizeIdeaEvidence(classified)).toEqual({
      total: 3,
      notes: 2,
      papers: 1,
      supporting: 1,
      challenging: 1,
      unclassified: 1,
    });
  });

  it("is empty for an idea with no links", () => {
    expect(summarizeIdeaEvidence(idea())).toMatchObject({ total: 0, supporting: 0 });
  });
});

describe("readStageHistory", () => {
  it("returns well-formed events and ignores malformed stored ones", () => {
    const events = readStageHistory(
      idea({
        stage_history: [
          { from: "Seed", to: "Developing", at: "2026-02-01T00:00:00Z" },
          { from: "Nope", to: "Developing", at: "x" } as never,
        ],
      }),
    );
    expect(events).toHaveLength(1);
    expect(readStageHistory(idea())).toEqual([]);
  });
});

describe("review queue", () => {
  it("splits due from upcoming, drops cleared and archived ideas, and sorts by date", () => {
    const today = "2026-06-15";
    const queue = buildReviewQueue(
      [
        idea({ id: "yesterday", next_review_date: "2026-06-14" }),
        idea({ id: "today", next_review_date: "2026-06-15" }),
        idea({ id: "next-week", next_review_date: "2026-06-22" }),
        idea({ id: "cleared", next_review_date: null }),
        idea({ id: "never" }),
        idea({ id: "archived", next_review_date: "2026-06-01", archived_at: "2026-06-02T00:00:00Z" }),
        idea({ id: "older", next_review_date: "2026-05-01" }),
      ],
      today,
    );
    expect(queue.due.map((i) => i.id)).toEqual(["older", "yesterday", "today"]);
    expect(queue.upcoming.map((i) => i.id)).toEqual(["next-week"]);
  });

  it("formats the local calendar date, not the UTC one", () => {
    expect(localDateISO(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
  });
});
