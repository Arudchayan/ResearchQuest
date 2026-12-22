import { describe, it, expect } from "vitest";
import { parseArxivUrl } from "../../utils/arxiv";

describe("parseArxivUrl", () => {
  it("resolves the abstract and PDF URLs of one version to the same identity", () => {
    const expected = {
      doi: "10.48550/arXiv.1706.03762",
      url: "https://arxiv.org/abs/1706.03762v2",
      version: "v2",
    };
    for (const url of [
      "https://arxiv.org/abs/1706.03762v2",
      "https://arxiv.org/pdf/1706.03762v2",
      "http://www.arxiv.org/pdf/1706.03762v2.pdf",
      "arxiv.org/abs/1706.03762v2?context=cs#top",
    ]) {
      expect(parseArxivUrl(url)).toEqual(expected);
    }
  });

  it("reads old-style identifiers without a version", () => {
    expect(parseArxivUrl("https://arxiv.org/abs/math.GT/0309136")).toEqual({
      doi: "10.48550/arXiv.math.GT/0309136",
      url: "https://arxiv.org/abs/math.GT/0309136",
      version: undefined,
    });
  });

  it("leaves DOIs, listings and look-alike hosts alone", () => {
    for (const input of [
      "10.1038/nature12373",
      "https://arxiv.org/list/cs.AI/recent",
      "https://notarxiv.org/abs/1706.03762",
      "https://evil.test/arxiv.org/abs/1706.03762",
    ]) {
      expect(parseArxivUrl(input)).toBeNull();
    }
  });
});
