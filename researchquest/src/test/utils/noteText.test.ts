import { describe, expect, it } from "vitest";

import { noteExcerpt } from "../../utils/noteExcerpt";
import { referenceListChange } from "../../utils/noteReferences";
import type { Paper } from "../../types/database";

describe("noteExcerpt", () => {
  it("reads past headings, code and markup to the first sentence", () => {
    expect(noteExcerpt("# Title\n\n```\ncode\n```\n- [x] See [the paper](https://x.test) on `BERT`. More.")).toBe("See the paper on BERT.");
  });

  it("does not end a sentence inside a citation", () => {
    expect(noteExcerpt("Lewis et al. (2020). Parametric memory.")).toBe("Lewis et al. (2020).");
  });

  it("shows the passage a search matched", () => {
    expect(noteExcerpt("First line.\n\nLater we found the kernel trick.", "kernel")).toContain("kernel trick");
  });
});

describe("referenceListChange", () => {
  const paper = { id: "p", title: "Attention", authors: ["Ashish Vaswani"], publication_date: "2017" } as Paper;
  const apply = (text: string) => {
    const { from, to, insert } = referenceListChange(text, [paper], "apa");
    return text.slice(0, from) + insert + text.slice(to);
  };

  it("adds the section at the end of a note", () => {
    expect(apply("Body")).toMatch(/^Body\n\n## References\n\n- Vaswani.*Attention/);
  });

  it("replaces only the section a note already has", () => {
    const result = apply("A\n\n## References\n\n- stale\n\n## Next\n\nkeep");
    expect(result).not.toContain("stale");
    expect(result).toContain("## Next\n\nkeep");
    expect(result.match(/## References/g)).toHaveLength(1);
  });
});
