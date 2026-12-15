import { expect, it } from "vitest";
import { decodeMatrixDraft, encodeMatrixDraft } from "../../utils/claimMatrixDraft";
import type { MatrixEvidence } from "../../utils/claimMatrixNote";

const topic = { id: "topic-a", name: "Topic A" };
const edge: MatrixEvidence = {
  paperId: "paper-1", direction: "disputes", confidence: "high", rationale: "Independent finding", locator: "Page 4",
  source: { title: "Prior revision", doi: "10.1234/first", url: "https://example.invalid/paper-v1.pdf#page=4" },
};
const claims = [{ text: "Claim", edges: [edge, { ...edge, locator: "Figure 2" }] }];

it("round trips distinct locators and their pinned metadata without looking up the paper", () => {
  expect(decodeMatrixDraft(encodeMatrixDraft(topic, claims), topic.id)).toEqual(claims);
});

it("rejects a wrong topic, wrong version, and a partially invalid draft", () => {
  const exported = JSON.parse(encodeMatrixDraft(topic, claims));
  expect(() => decodeMatrixDraft(JSON.stringify(exported), "topic-b")).toThrow(/different topic/);
  expect(() => decodeMatrixDraft(JSON.stringify({ ...exported, version: 9 }), topic.id)).toThrow(/valid/);
  exported.claims.push({ text: "Bad", evidence: [{ paperId: "paper-2", direction: "unknown" }] });
  expect(() => decodeMatrixDraft(JSON.stringify(exported), topic.id)).toThrow(/valid/);
});

it("opens earlier v1 downloads that lacked original URLs without inventing a source", () => {
  const exported = JSON.parse(encodeMatrixDraft(topic, claims));
  const evidence = exported.claims[0].evidence;
  delete evidence[0].sourceUrl;
  expect(decodeMatrixDraft(JSON.stringify(exported), topic.id)[0]?.edges[0]?.source.url).toBeNull();
});

it("enforces the reopen cap on the final UTF-8 download, not its character count", () => {
  const longEdge = { ...edge, source: { ...edge.source, title: "界".repeat(2000) } };
  const half = [{ text: "Large but valid draft", edges: Array.from({ length: 190 }, () => longEdge) }];
  const encoded = encodeMatrixDraft(topic, half);
  expect(decodeMatrixDraft(encoded, topic.id)[0]?.edges).toHaveLength(190);
  expect(encoded.length * 2).toBeLessThan(2 * 1024 * 1024);
  expect(() => encodeMatrixDraft(topic, [...half, ...half])).toThrow(/2 MiB reopen limit/);
  const oversized = JSON.parse(encoded);
  oversized.claims.push(oversized.claims[0]);
  expect(() => decodeMatrixDraft(JSON.stringify(oversized), topic.id)).toThrow(/valid/);
});
