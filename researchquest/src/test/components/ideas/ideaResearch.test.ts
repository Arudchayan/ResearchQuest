import { describe, expect, it } from "vitest";
import {
  isReviewDue,
  localDateISO,
  readStageHistory,
  stageNeedsReadinessReview,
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

describe("review date", () => {
  it("is due from its own day on, and never for an archived idea or one without a date", () => {
    const due = (overrides: Partial<Idea>) => isReviewDue(idea(overrides), "2026-06-15");
    expect(["2026-05-01", "2026-06-15", "2026-06-16"].map((date) => due({ next_review_date: date }))).toEqual([true, true, false]);
    expect([due({}), due({ next_review_date: null })]).toEqual([false, false]);
    expect(due({ next_review_date: "2026-05-01", archived_at: "2026-06-02T00:00:00Z" })).toBe(false);
  });

  it("formats the local calendar date, not the UTC one", () => {
    expect(localDateISO(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
  });
});
