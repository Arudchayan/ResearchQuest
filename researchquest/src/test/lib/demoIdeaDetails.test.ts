import { beforeEach, describe, expect, it } from "vitest";
import { demoSupabase, resetDemoTablesToSeed } from "../../lib/demoSupabase";
import { DEMO_USER_ID } from "../../lib/demoData";

type IdeaRow = {
  id: string;
  stage: string;
  success_criteria: string | null;
  next_review_date: string | null;
  archived_at: string | null;
  evidence_annotations: Record<string, { stance?: string; rationale?: string; locator?: string; quote?: string }>;
  stage_history: { from: string; to: string; reason?: string }[];
  linked_note_ids: string[];
};

const save = async (args: Record<string, unknown>) => {
  const { data, error } = await demoSupabase.rpc("save_idea_with_links", {
    p_user_id: DEMO_USER_ID,
    p_title: "Details idea",
    p_description: null,
    p_stage: "Seed",
    p_linked_note_ids: [],
    p_linked_paper_ids: [],
    ...args,
  });
  expect(error).toBeNull();
  return data as unknown as IdeaRow;
};

describe("demo save_idea_with_links research details", () => {
  beforeEach(() => resetDemoTablesToSeed());

  it("records a stage event only when the stage changes, with the optional reason", async () => {
    const created = await save({});
    expect(created.stage_history).toEqual([]);

    const renamed = await save({ p_idea_id: created.id, p_title: "Renamed" });
    expect(renamed.stage_history).toEqual([]);

    const forward = await save({
      p_idea_id: created.id,
      p_stage: "Developing",
      p_stage_reason: "  Pilot looked good  ",
    });
    const back = await save({ p_idea_id: created.id, p_stage: "Seed" });
    expect(back.stage_history).toEqual([
      expect.objectContaining({ from: "Seed", to: "Developing", reason: "Pilot looked good" }),
      expect.objectContaining({ from: "Developing", to: "Seed" }),
    ]);
    expect(forward.stage_history[1]?.reason).toBeUndefined();
    expect(back.stage_history[1]).not.toHaveProperty("reason");
  });

  it("keeps absent details, clears null ones, and prunes annotations of unlinked ids", async () => {
    const created = await save({
      p_linked_note_ids: ["note-0001"],
      p_details: {
        success_criteria: " Beats baseline ",
        next_review_date: "2026-03-04",
        evidence_annotations: {
          "note-0001": { stance: "supports", rationale: " Replicated " },
          "gone": { stance: "challenges" },
          "bad-stance": { stance: "maybe" },
        },
      },
    });
    expect(created.success_criteria).toBe("Beats baseline");
    expect(created.next_review_date).toBe("2026-03-04");
    expect(created.evidence_annotations).toEqual({
      "note-0001": { stance: "supports", rationale: "Replicated" },
    });

    const kept = await save({
      p_idea_id: created.id,
      p_linked_note_ids: ["note-0001"],
    });
    expect(kept.success_criteria).toBe("Beats baseline");
    expect(kept.next_review_date).toBe("2026-03-04");
    expect(kept.evidence_annotations["note-0001"]?.stance).toBe("supports");

    const archived = await save({
      p_idea_id: created.id,
      p_linked_note_ids: ["note-0001"],
      p_details: { next_review_date: null, archived_at: "2026-03-05T10:00:00.000Z" },
    });
    expect(archived.next_review_date).toBeNull();
    expect(archived.archived_at).toBe("2026-03-05T10:00:00.000Z");
    expect(archived.stage).toBe("Seed");

    const unlinked = await save({ p_idea_id: created.id, p_linked_note_ids: [] });
    expect(unlinked.evidence_annotations).toEqual({});
    expect(unlinked.archived_at).toBe("2026-03-05T10:00:00.000Z");
  });

  // The same cases as ideaEvidencePlaceQuote.test.ts runs on PostgreSQL.
  it("keeps the place and quotation of evidence as the database does", async () => {
    const create = (annotations: object) => save({
      p_linked_note_ids: ["note-0001"], p_linked_paper_ids: ["paper-0009"], p_details: { evidence_annotations: annotations },
    });
    const bounded = await create({
      "paper-0009": { stance: "supports", locator: " p. 4\n", quote: `\n${"q".repeat(2100)}`, colour: "red" },
      "note-0001": { stance: "maybe", locator: " ", quote: "\n" },
    });
    expect(bounded.evidence_annotations).toEqual({ "paper-0009": { stance: "supports", locator: "p. 4", quote: "q".repeat(2000) } });

    const sparse = await create({ "note-0001": { quote: "Only a quotation" }, "paper-0009": { locator: "x".repeat(101) } });
    const expected = { "note-0001": { quote: "Only a quotation" }, "paper-0009": { locator: "x".repeat(100) } };
    expect(sparse.evidence_annotations).toEqual(expected);
    const renamed = await save({ p_idea_id: sparse.id, p_title: "Renamed", p_linked_note_ids: null, p_linked_paper_ids: null });
    expect(renamed.evidence_annotations).toEqual(expected);
  });
});
