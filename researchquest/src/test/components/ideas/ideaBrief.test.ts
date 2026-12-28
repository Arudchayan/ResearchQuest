import { describe, expect, it } from "vitest";
import type { Idea, Note, Paper } from "../../../types/database";
import { buildIdeaBrief } from "../../../components/ideas/ideaBrief";
import { convertIdeasToMarkdown } from "../../../utils/export";

const dates = { created_at: "2026-12-25T12:00:00Z", updated_at: "2026-12-25T12:00:00Z" };
const idea: Idea = {
  id: "i", user_id: "a", title: "A hypothesis", description: "First line\n\n**Preserved** final paragraph.", stage: "Supported",
  success_criteria: "Replicate", falsification_criteria: "Null result",
  linked_note_ids: ["n", "gone", "n"], linked_paper_ids: ["p1", "p2", "foreign"],
  evidence_annotations: { n: { stance: "supports", rationale: "Evidence [not a link](https://example.test)" }, p2: { stance: "challenges", rationale: "Conflicting findings" } },
  ...dates,
};
const note: Note = { id: "n", user_id: "a", title: "Lab notebook", markdown_body: "private note body", tags: [], ...dates };
const paper: Paper = { id: "p1", user_id: "a", title: "First study", authors: ["A. Author"], doi: "10.1234/001", publication_date: "2025-01-02", status: "Read", abstract: "private abstract", ...dates };
const second: Paper = { ...paper, id: "p2", title: "Second study", doi: null };
const foreign: Paper = { ...paper, id: "foreign", user_id: "b", title: "Foreign account confidential" };
const brief = (value = idea) => buildIdeaBrief(value, [note, { ...note, id: "other" }], [paper, second, foreign], "a")!;
describe("idea research brief", () => {
  it("preserves the complete standard Markdown and adds each distinct linked source", () => {
    const result = brief();
    expect(result.startsWith(convertIdeasToMarkdown([idea]))).toBe(true);
    expect(result).toContain("Stage: Supported");
    expect(result).toContain("**Preserved** final paragraph.");
    expect(result).toContain("## Linked evidence");
    expect(result.match(/Note: Lab notebook/g)).toHaveLength(1);
    expect(result).toContain("Paper: First study");
    expect(result).toContain("Paper: Second study");
    expect(result).toContain("DOI: 10.1234/001");
    expect(result).toContain("A. Author");
    expect(result).toContain("2025-01-02");
    expect(result).toContain("/notes/n");
    expect(result).toContain("/papers/p2");
    expect(result).toContain("Challenges — Conflicting findings");
    expect(result).toContain("Supports — Evidence \\[not a link\\]");
  });

  it("marks missing and foreign records unavailable, not deleted or resolved", () => {
    const result = brief();
    expect(result.match(/Unavailable \(removed or not loaded\)/g)).toHaveLength(2);
    expect(result).toContain("Linked ID: gone");
    expect(result).toContain("Linked ID: foreign");
    expect(result).not.toContain("Foreign account confidential");
    expect(result).not.toContain("/papers/foreign");
    expect(result).not.toContain("private note body");
    expect(result).not.toContain("private abstract");
    expect(result).not.toContain("/notes/other");
  });

  it("fails closed without the matching active owner and does not modify inputs", () => {
    const original = JSON.stringify([idea, note, paper]);
    expect(buildIdeaBrief(idea, [note], [paper], undefined)).toBeNull();
    expect(buildIdeaBrief(idea, [note], [paper], "b")).toBeNull();
    expect(brief()).toContain("Lab notebook");
    expect(JSON.stringify([idea, note, paper])).toBe(original);
  });

  it("truthfully labels empty and untitled evidence and escapes label markup", () => {
    expect(brief({ ...idea, linked_note_ids: [], linked_paper_ids: [] })).toContain("No notes or papers linked.");
    const result = buildIdeaBrief({ ...idea, linked_note_ids: ["n"], linked_paper_ids: ["p1"] }, [{ ...note, title: "" }], [{ ...paper, title: "[a] <b>\n# heading" }], "a")!;
    expect(result).toContain("Note: Untitled note");
    expect(result).toContain("Paper: \\[a\\] \\<b\\> \\# heading");
  });
});
