import { describe, expect, it } from "vitest";
import {
  annotationProblem, applyEvidenceChange, evidenceBySide, evidenceOf, evidenceOn, evidenceSummary, evidenceTally,
  judgedOver, lostEvidence, notesAbout, usesOf,
} from "../../lib/ideaEvidence";
import { mergeFields } from "../../lib/rowMerge";
import type { Idea, IdeaEvidenceChange, Note } from "../../types/database";

const idea = (fields: Partial<Idea> = {}): Idea => ({
  id: "i", user_id: "u", title: "Idea", stage: "Seed", created_at: "2026-01-01", updated_at: "2026-01-01", ...fields,
});

describe("reading the evidence of an idea", () => {
  const full = idea({
    linked_note_ids: ["n1"],
    linked_paper_ids: ["p1", "p2"],
    evidence_annotations: {
      p1: { stance: "supports", rationale: "Fewer errors", locator: "p. 4", quote: "We found fewer." },
      p2: { stance: "challenges" },
      gone: { stance: "supports" },
    },
  });

  it("pairs each linked source with what is recorded about it", () => {
    expect(evidenceOf(full)).toEqual([
      { kind: "paper", id: "p1", stance: "supports", rationale: "Fewer errors", locator: "p. 4", quote: "We found fewer." },
      { kind: "paper", id: "p2", stance: "challenges" },
      { kind: "note", id: "n1" },
    ]);
    expect(evidenceOn(full, "p2")).toEqual({ kind: "paper", id: "p2", stance: "challenges" });
    expect(evidenceOn(full, "gone")).toBeUndefined();
    expect(evidenceBySide(full)).toEqual({
      supports: [expect.objectContaining({ id: "p1" })],
      challenges: [expect.objectContaining({ id: "p2" })],
      unjudged: [{ kind: "note", id: "n1" }],
    });
  });

  it("reads links without annotations, and annotations it does not understand, as not yet judged", () => {
    expect(evidenceOf(idea())).toEqual([]);
    expect(evidenceOf(idea({ linked_paper_ids: ["p"], evidence_annotations: null }))).toEqual([{ kind: "paper", id: "p" }]);
    const odd = idea({ linked_paper_ids: ["p", "q"], evidence_annotations: { p: { stance: "maybe", rationale: 3, quote: " " }, q: "text" } as never });
    expect(evidenceBySide(odd).unjudged).toEqual([{ kind: "paper", id: "p" }, { kind: "paper", id: "q" }]);
  });

  it.each([
    [[], "", "No evidence yet."],
    [[{}], "", "1 not yet judged."],
    [["supports", "supports", "supports"], "3 for, 0 against", "3 for, 0 against. You have not recorded any counter-evidence."],
    [["challenges"], "0 for, 1 against", "0 for, 1 against. You have not recorded any supporting evidence."],
    [["supports", "challenges", "challenges", {}, {}], "1 for, 2 against", "1 for, 2 against. 2 not yet judged."],
    [["supports", {}], "1 for, 0 against", "1 for, 0 against. 1 not yet judged. You have not recorded any counter-evidence."],
  ])("sums up %j without a verdict", (stances, tally, summary) => {
    const ids = stances.map((_, at) => `p${at}`);
    const counted = idea({
      linked_paper_ids: ids,
      evidence_annotations: Object.fromEntries(stances.flatMap((stance, at) =>
        typeof stance === "string" ? [[ids[at], { stance }]] : [])) as Idea["evidence_annotations"] & object,
    });
    expect(evidenceTally(counted)).toBe(tally);
    expect(evidenceSummary(counted)).toBe(summary);
  });

  it("finds where a source is used, and the notes about a paper", () => {
    const other = idea({ id: "j", linked_paper_ids: ["p9"], evidence_annotations: { p1: { stance: "supports" } } });
    expect(usesOf([full, other], "p1")).toEqual([{ idea: full, evidence: evidenceOn(full, "p1") }]);
    expect(usesOf([full, other], "n1").map((use) => use.idea.id)).toEqual(["i"]);
    const note = (id: string, linked?: string[]): Note => ({
      id, user_id: "u", markdown_body: "", tags: [], created_at: "", updated_at: "", ...(linked ? { linked_entity_ids: linked } : {}),
    });
    expect(notesAbout([note("a", ["p1"]), note("b"), note("c", ["p2", "p1"])], "p1").map(({ id }) => id)).toEqual(["a", "c"]);
  });
});

describe("changing the evidence of an idea", () => {
  it("links a source and records what it shows in one change, also on a new idea", () => {
    const change = { kind: "paper", use: "p", annotation: { stance: "supports", rationale: " Why ", locator: " p. 4 ", quote: "  " } } as const;
    expect(applyEvidenceChange({}, change)).toEqual({
      linked_paper_ids: ["p"], evidence_annotations: { p: { stance: "supports", rationale: "Why", locator: "p. 4" } },
    });
    expect(applyEvidenceChange({ linked_paper_ids: ["o", "p"], evidence_annotations: { o: { stance: "challenges" }, p: { quote: "Old" } } }, change)).toEqual({
      linked_paper_ids: ["o", "p"],
      evidence_annotations: { o: { stance: "challenges" }, p: { stance: "supports", rationale: "Why", locator: "p. 4" } },
    });
  });

  it("keeps a place or a quotation without a stance, and drops an empty record", () => {
    const linked = { linked_note_ids: ["n"], evidence_annotations: { n: { stance: "supports" as const } } };
    expect(applyEvidenceChange(linked, { annotate: "n", annotation: { locator: "p. 4" } })).toEqual({ evidence_annotations: { n: { locator: "p. 4" } } });
    expect(applyEvidenceChange(linked, { annotate: "n", annotation: { rationale: " " } })).toEqual({ evidence_annotations: {} });
    expect(applyEvidenceChange(linked, { annotate: "elsewhere", annotation: { locator: "p. 4" } })).toBeNull();
  });

  it("unlinks a source with its record", () => {
    expect(applyEvidenceChange({ linked_note_ids: ["n", "m"], evidence_annotations: { n: { stance: "supports" } } }, { unlink: "n" }))
      .toEqual({ linked_note_ids: ["m"], evidence_annotations: {} });
  });

  it("names the limit a text breaks", () => {
    expect(annotationProblem({ rationale: "x".repeat(500), locator: "x".repeat(100), quote: "x".repeat(2000) })).toBeNull();
    expect(annotationProblem({ locator: "x".repeat(101) })).toBe("The place in the source exceeds 100 characters");
    expect(annotationProblem({ quote: "x".repeat(2001) })).toBe("The quotation exceeds 2000 characters");
  });
});

describe("what a database without place and quotation lost", () => {
  const sent = { linked_paper_ids: ["p", "q"], evidence_annotations: { p: { stance: "supports", locator: "p. 4 ", quote: "Q" }, q: { rationale: "Why" } } } as const;
  const asStored = (p: object) => ({ linked_paper_ids: ["p", "q"], evidence_annotations: { p, q: { rationale: "Why" } } });

  it("is sent again beside what was kept", () => {
    expect(lostEvidence(asStored({ stance: "supports" }), structuredClone(sent) as never)).toEqual({
      p: { stance: "supports", locator: "p. 4", quote: "Q" }, q: { rationale: "Why" },
    });
  });

  it("is nothing once it is stored, or when the source itself is gone", () => {
    expect(lostEvidence(asStored({ stance: "supports", locator: "p. 4", quote: "Q" }), structuredClone(sent) as never)).toBeNull();
    expect(lostEvidence({ linked_paper_ids: ["q"], evidence_annotations: { q: { rationale: "Why" } } }, structuredClone(sent) as never)).toBeNull();
  });
});

describe("a judgement written while its idea was not on screen", () => {
  const read = { linked_note_ids: ["a", "b"], evidence_annotations: { a: { rationale: "Recorded" }, b: { rationale: "Other" } } };
  const change: IdeaEvidenceChange = { annotate: "a", annotation: { rationale: "Mine" } };
  /** Saved over what another device stored after `read`. */
  const saved = (stored: object, seen?: object) => mergeFields(
    { ...applyEvidenceChange(read, change) }, [{ evidence_annotations: judgedOver(read, change, seen) }], { evidence_annotations: stored },
  );

  it("asks before it replaces one its writer had not seen, and not when they had", () => {
    expect(saved(read.evidence_annotations).conflicts).toEqual(["evidence_annotations"]);
    expect(saved(read.evidence_annotations, { evidence_annotations: { a: { rationale: "Recorded" } } })).toEqual({
      conflicts: [], fields: { evidence_annotations: { a: { rationale: "Mine" }, b: { rationale: "Other" } } },
    });
  });

  it("leaves what another device does to other sources alone, and does not ask about it", () => {
    const seen = { evidence_annotations: { a: { rationale: "Recorded" }, b: { rationale: "Older still" } } };
    expect(saved({ a: { rationale: "Recorded" }, b: { rationale: "Changed elsewhere" } }, seen)).toEqual({
      conflicts: [], fields: { evidence_annotations: { a: { rationale: "Mine" }, b: { rationale: "Changed elsewhere" } } },
    });
    expect(saved({ a: { rationale: "Recorded" } }, seen)).toEqual({
      conflicts: [], fields: { evidence_annotations: { a: { rationale: "Mine" } } },
    });
  });
});
