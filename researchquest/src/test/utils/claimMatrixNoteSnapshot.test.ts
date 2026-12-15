import { expect, it } from "vitest";
import { attachMatrixNoteSnapshot, hasMatrixNoteSnapshot, readMatrixNoteSnapshot } from "../../utils/claimMatrixNoteSnapshot";

const topic = { id: "topic-a", name: "Topic" };
const claims = [{ text: "résumé --> original", edges: [{
  paperId: "paper-1", direction: "disputes" as const, confidence: "high" as const,
  locator: "Figure 2", rationale: "Not supported",
  source: { title: "Original title", doi: "10.123/example", url: "https://example.test/paper#page=4" },
}] }];

it("reopens original structured data, not later prose edits, without ending the HTML comment early", () => {
  const saved = attachMatrixNoteSnapshot("# Original\n", topic, claims);
  expect(saved.match(/-->/g)).toHaveLength(1);
  expect(hasMatrixNoteSnapshot(saved)).toBe(true);
  expect(readMatrixNoteSnapshot(saved.replace("# Original", "# Edited"), topic.id)).toEqual(claims);
});

it("restores both locators when later Markdown and an unrelated comment follow the block", () => {
  const pair = [{ ...claims[0], edges: [claims[0].edges[0], { ...claims[0].edges[0], locator: "Page 4" }] }];
  const saved = attachMatrixNoteSnapshot("# Original\n", topic, pair);
  const edited = saved + "\n## My follow-up\nCheck another paper next week.\n\n<!-- unrelated -->\n";
  expect(hasMatrixNoteSnapshot(edited)).toBe(true);
  expect(readMatrixNoteSnapshot(edited, topic.id)).toEqual(pair);
});

it("does not infer evidence from legacy prose or accept foreign-topic or broken snapshots", () => {
  expect(hasMatrixNoteSnapshot("# Legacy\n")).toBe(false);
  expect(() => readMatrixNoteSnapshot("# Legacy\n", topic.id)).toThrow();
  const saved = attachMatrixNoteSnapshot("# Original\n", topic, claims);
  expect(() => readMatrixNoteSnapshot(saved, "different")).toThrow(/different topic/);
  expect(() => readMatrixNoteSnapshot(saved.replace('"version":1', '"version":9'), topic.id)).toThrow();
  expect(() => readMatrixNoteSnapshot(saved.replace(" -->", "") + "\n<!-- unrelated -->", topic.id)).toThrow();
});
