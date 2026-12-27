import { describe, expect, it, vi } from "vitest";
import { doisMatch, normalizeDoi, resolveIdentifier } from "../../utils/identifier";

describe("resolveIdentifier", () => {
  it.each([
    "10.1038/nature12373",
    "  10.1038/NATURE12373. ",
    "doi:10.1038/nature12373",
    "DOI: 10.1038/nature12373",
    "doi 10.1038/nature12373",
    "https://doi.org/10.1038/nature12373",
    "http://dx.doi.org/10.1038/nature12373?utm_source=x#y",
    "https://www.doi.org/10.1038/nature12373",
    "doi.org/10.1038/nature12373",
    "dx.doi.org/10.1038/nature12373",
    "DOI: https://doi.org/10.1038/nature12373",
    "https://doi.org/10.1038%2Fnature12373",
    "10.1038%2fnature12373",
    "info:doi/10.1038/nature12373",
    "(https://doi.org/10.1038/nature12373)",
    "<10.1038/nature12373>,",
  ])("reads the DOI in %s", (input) => {
    expect(resolveIdentifier(input)).toEqual({ doi: "10.1038/nature12373" });
  });

  it("keeps brackets and symbols that belong to the DOI", () => {
    for (const doi of [
      "10.1016/s0140-6736(05)67889-0",
      "10.1002/(sici)1097-4571(199806)49:8<693::aid-asi4>3.0.co;2-o",
      "10.1000/abc(1)",
    ]) {
      expect(normalizeDoi(doi)).toBe(doi);
      expect(normalizeDoi(`https://doi.org/${encodeURIComponent(doi)}`)).toBe(doi);
    }
    expect(normalizeDoi("10.1000/abc(1))")).toBe("10.1000/abc(1)");
  });

  it.each([
    "arXiv:1706.03762v2",
    "arxiv: 1706.03762v2",
    "1706.03762v2",
    "arXiv:1706.03762v2 [cs.CL]",
    "https://arxiv.org/abs/1706.03762v2",
    "https://arxiv.org/html/1706.03762v2",
    "https://arxiv.org/pdf/1706.03762v2",
    "http://www.arxiv.org/pdf/1706.03762v2.pdf",
    "arxiv.org/abs/1706.03762v2?context=cs#top",
  ])("reads the arXiv paper and version in %s", (input) => {
    expect(resolveIdentifier(input)).toEqual({
      doi: "10.48550/arxiv.1706.03762",
      arxivUrl: "https://arxiv.org/abs/1706.03762v2",
      arxivVersion: "v2",
    });
  });

  it("reads numbers from before 2007, and drops a version arXiv does not register", () => {
    for (const input of ["arXiv:math.GT/0309136", "https://arxiv.org/abs/math.GT/0309136"]) {
      expect(resolveIdentifier(input)).toEqual({
        doi: "10.48550/arxiv.math.gt/0309136",
        arxivUrl: "https://arxiv.org/abs/math.GT/0309136",
      });
    }
    expect(normalizeDoi("10.48550/arXiv.1706.03762v5")).toBe("10.48550/arxiv.1706.03762");
  });

  it.each([
    "", "nature12373", "10.1038", "a sentence with 10.1038/x in it", "https://example.org/10.1038/x",
    "https://arxiv.org/list/cs.AI/recent", "https://notarxiv.org/abs/1706.03762",
    "https://evil.test/arxiv.org/abs/1706.03762", "https://evil.test/doi.org/10.1038/x", "%E0%A4%A",
  ])("finds nothing in %j", (input) => {
    expect(resolveIdentifier(input)).toBeNull();
  });

  it("matches two spellings of one work", () => {
    expect(doisMatch("arXiv:1706.03762", "https://doi.org/10.48550/arXiv.1706.03762")).toBe(true);
    expect(doisMatch("10.1234/a", "10.1234/b")).toBe(false);
    expect(doisMatch("", "")).toBe(false);
  });
});

describe("punctuation around an identifier", () => {
  it("goes, unless a closing bracket has its opening one", () => {
    expect(resolveIdentifier("(10.1000/a(b)c(d)).")?.doi).toBe("10.1000/a(b)c(d)");
    expect(resolveIdentifier("<10.1000/x>;]")?.doi).toBe("10.1000/x");
  });

  it("is counted once, however long it is", () => {
    const split = vi.spyOn(String.prototype, "split");
    expect(resolveIdentifier(`10.1000/x${")".repeat(50_000)}`)?.doi).toBe("10.1000/x");
    expect(split.mock.calls.length).toBeLessThan(50);
    split.mockRestore();
  });
});
