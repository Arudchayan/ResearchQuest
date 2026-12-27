import { describe, expect, it, vi } from "vitest";
import { keywordPaperKey, knownKeywordPaper, saveKeywordBatch, uniqueKeywordPapers, type BatchAdd } from "../../components/entities/AddPaperTabs/keywordBatch";
import type { CrossrefPaper, Paper } from "../../types/database";

const paper = (title: string, doi = `10.5555/${title}`): CrossrefPaper => ({
  title, doi, authors: ["Example Researcher"], abstract: "", publicationDate: 2024,
  sourceUrl: `https://doi.org/${doi}`, containerTitle: "Test", publisher: "Test", type: "journal-article",
});
const a = paper("A"), b = paper("B"), c = paper("C");
const choices = [{ paper: a, id: "stable-a" }, { paper: b, id: "stable-b" }, { paper: c, id: "stable-c" }];
const existing = { id: "existing-b", doi: b.doi, user_id: "owner" } as Paper;

describe("keyword batch receipt planning", () => {
  it("deduplicates DOI aliases across pages and preserves distinct DOI-less works", () => {
    expect(keywordPaperKey(a)).toBe(keywordPaperKey({ ...a, doi: "https://DOI.org/10.5555/A" }));
    expect(uniqueKeywordPapers([a, b, { ...a, doi: "doi:10.5555/a" }, c])).toEqual([a, b, c]);
    expect(uniqueKeywordPapers([paper("Unnumbered", ""), paper("Different", "")]).length).toBe(2);
  });
  it("does not use a foreign owner's library for DOI detection", () => {
    expect(knownKeywordPaper(b, [existing], "owner")?.id).toBe("existing-b");
    expect(knownKeywordPaper(b, [existing], "other")).toBe(undefined);
  });
  it("sends only eligible unique drafts using their stable IDs", async () => {
    const add = vi.fn<BatchAdd>(async (_drafts, options) => {
      options?.onRow?.(0, { outcome: "imported", paperId: "stable-a" });
      options?.onRow?.(1, { outcome: "failed" });
      return [];
    });
    const receipt = await saveKeywordBatch([...choices, choices[0]], [existing], "owner", add, () => true);
    expect(add.mock.calls[0][0].map(row => row.title)).toEqual(["A", "C"]);
    expect(add.mock.calls[0][1]?.ids).toEqual(["stable-a", "stable-c"]);
    expect([...receipt!.values()].map(row => row.result.outcome)).toEqual(["imported", "existing", "failed"]);
  });
  it("preserves explicit success and invalid receipts when transport fails, treating unknown as failed", async () => {
    const receipt = await saveKeywordBatch(choices, [], "owner", async (_drafts, options) => {
      options?.onRow?.(0, { outcome: "imported" });
      options?.onRow?.(1, { outcome: "invalid" });
      throw new Error("transport");
    }, () => true);
    expect([...receipt!.values()].map(row => row.result.outcome)).toEqual(["imported", "invalid", "failed"]);
  });
  it("does not submit zero eligible rows or a retired selection", async () => {
    const add = vi.fn(async () => []);
    await saveKeywordBatch([choices[1]], [existing], "owner", add, () => true);
    expect(await saveKeywordBatch(choices, [], "owner", add, () => false)).toBe(null);
    expect(add).not.toHaveBeenCalled();
  });
  it("returns no stale receipt after an issued request retires", async () => {
    let current = true;
    const result = await saveKeywordBatch(choices, [], "owner", async (_drafts, options) => {
      current = false;
      options?.onRow?.(0, { outcome: "imported" });
      return [];
    }, () => current);
    expect(result).toBe(null);
  });
});
