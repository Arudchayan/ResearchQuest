import { expect, it } from "vitest";
import { decodeMatrixDraft, encodeMatrixDraft, matrixTransferSourceKey, previewMatrixTransfer, rebaseMatrixTransfer } from "../../utils/claimMatrixDraft";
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

it("keeps recording data but only links explicitly mapped papers that are still in the destination", () => {
  const file = encodeMatrixDraft(topic, claims);
  const preview = previewMatrixTransfer(file);
  const active = new Set(["paper-1", "new-paper"]);
  expect(rebaseMatrixTransfer(preview.claims, new Map(), active)[0]?.edges.map((record) => record.paperId))
    .toEqual([null, null]);
  expect(rebaseMatrixTransfer(preview.claims, new Map([[matrixTransferSourceKey(edge, 0, 0), "removed"]]), active)[0]?.edges[0]?.paperId).toBeNull();
  const remapped = rebaseMatrixTransfer(preview.claims, new Map([[matrixTransferSourceKey(edge, 0, 0), "new-paper"]]), active);
  expect(remapped[0]?.edges).toEqual(claims[0].edges.map((record) => ({ ...record, paperId: "new-paper" })));
  const unlinked = rebaseMatrixTransfer(preview.claims, new Map(), active);
  const destination = { id: "destination", name: "Destination" };
  const transferred = encodeMatrixDraft(destination, unlinked);
  expect(JSON.parse(transferred).version).toBe(2);
  expect(decodeMatrixDraft(transferred, destination.id)).toEqual(unlinked);
  expect(() => decodeMatrixDraft(transferred, topic.id)).toThrow(/different topic/);
  expect(() => decodeMatrixDraft(transferred.replace('"version": 2', '"version": 1'), destination.id)).toThrow();
});

it("allows an explicit link after exporting a detached v2 draft and transferring again", () => {
  const first = rebaseMatrixTransfer(claims, new Map(), new Set(["paper-1"]));
  const v2 = encodeMatrixDraft({ id: "intermediate", name: "Intermediate" }, first);
  const { claims: reopened } = previewMatrixTransfer(v2);
  const available = new Set(["new-paper"]);
  const again = rebaseMatrixTransfer(reopened, new Map([["citation:0:1", "new-paper"]]), available);
  expect(again[0].edges).toEqual([
    { ...claims[0].edges[0], paperId: null },
    { ...claims[0].edges[1], paperId: "new-paper" },
  ]);
  expect(rebaseMatrixTransfer(reopened, new Map(), available)).toEqual(first);
});

it("does not group different recorded versions that shared one intermediate paper", () => {
  const publication = { ...edge, locator: "Figure 2", source: {
    ...edge.source, url: "https://example.invalid/record-of-version.pdf",
  } };
  const viaIntermediate = [{ text: "Claim", edges: [edge, publication] }];
  const preview = previewMatrixTransfer(encodeMatrixDraft(topic, viaIntermediate));
  const [preprint, published] = preview.claims[0].edges;
  expect(matrixTransferSourceKey(preprint, 0, 0)).not.toBe(matrixTransferSourceKey(published, 0, 1));
  const mapped = rebaseMatrixTransfer(preview.claims, new Map([
    [matrixTransferSourceKey(preprint, 0, 0), "destination-preprint"],
  ]), new Set(["destination-preprint"]));
  expect(mapped[0].edges).toEqual([{ ...preprint, paperId: "destination-preprint" }, { ...published, paperId: null }]);
});
