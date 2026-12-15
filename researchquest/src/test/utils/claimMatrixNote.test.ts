import { describe, expect, it } from "vitest";
import { buildClaimMatrixNote, CLAIM_MATRIX_NOTE_TAG, recordMatrixSource, type MatrixEvidence } from "../../utils/claimMatrixNote";

const edge: MatrixEvidence = {
  source: recordMatrixSource({ title: "Trial report", doi: "10.1000/trial", source_url: "https://example.invalid/v1.pdf" }),
  paperId: "paper-1", direction: "disputes", confidence: "high",
  rationale: "The result was [not significant].", locator: "Figure 2",
};

describe("claim matrix note snapshot", () => {
  it("stores all evidence locators and links each available paper only once", () => {
    const note = buildClaimMatrixNote(
      { id: "topic-1", name: "Trial data" },
      [
        { text: "Claim A", edges: [{ ...edge, direction: "supports", locator: "Page 4" }] },
        { text: "Claim B", edges: [edge, { ...edge, paperId: "gone" }] },
      ],
      new Set(["paper-1"]),
    );
    expect(note).toMatchObject({
      title: "Evidence matrix: Trial data",
      tags: [CLAIM_MATRIX_NOTE_TAG],
      linked_entity_ids: ["topic-1", "paper-1"],
    });
    expect(note.markdown_body).toContain("**Supports** · high confidence · Locator: Page 4");
    expect(note.markdown_body).toContain("**Disputes** · high confidence · Locator: Figure 2");
    expect(note.markdown_body).toContain("../papers/paper-1?fromTopic=topic-1");
    expect(note.markdown_body).toContain("Paper no longer linked to this topic");
    expect(note.markdown_body).not.toContain("/papers/gone");
    expect(note.markdown_body.match(/Recorded at attachment: Trial report/g)).toHaveLength(3);
    expect(note.markdown_body.match(/Original URL:/g)).toHaveLength(3);
    expect(note.markdown_body.match(/DOI:/g)).toHaveLength(3);
  });

  it("keeps user-authored Markdown punctuation literal and escapes IDs in destinations", () => {
    const source = recordMatrixSource({ title: "Paper [1]", source_url: "https://example.invalid/v1" });
    const note = buildClaimMatrixNote({ id: "t#1", name: "A & B" },
      [{ text: "# not another heading", edges: [{ ...edge, paperId: "paper?1", source }] }], new Set(["paper?1"]));
    expect(note.markdown_body).toContain("## \\# not another heading");
    expect(note.markdown_body).toContain("Paper \\[1\\]");
    expect(note.markdown_body).toContain("../papers/paper%3F1?fromTopic=t%231");
    expect(note.markdown_body).toContain("Original URL:");
    expect(note.markdown_body).toContain("The result was \\[not significant\\]\\.");
  });
});
