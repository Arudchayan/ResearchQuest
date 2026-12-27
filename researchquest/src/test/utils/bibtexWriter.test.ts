import { describe, expect, it } from "vitest";
import { convertPapersToBibTeX, generateBibTeX, makeKey } from "../../utils/bibtexWriter";
import { parseBibTeX } from "../../utils/bibtexParser";
import type { Paper } from "../../types/database";

const paper = (over: Partial<Paper> = {}): Paper => ({
  id: "1",
  user_id: "user1",
  title: "Quantum Computing Advances",
  authors: ["John Doe"],
  publication_date: "2023-01-01",
  status: "To Read",
  created_at: "2023-01-01",
  updated_at: "2023-01-01",
  ...over,
});

describe("generateBibTeX", () => {
  it("writes a full paper", () => {
    expect(
      generateBibTeX(
        paper({
          authors: ["John Doe", "Jane Smith"],
          doi: "10.1234/5678",
          source_url: "https://example.com/paper",
          abstract: "This is an abstract.\nIt has multiple lines.\n\nAnd two paragraphs.",
          venue: "Journal of Examples",
          volume: "12",
          issue: "3",
          pages: "45-67",
        }),
      ),
    ).toBe(`@article{Doe2023Quantum,
  title = {Quantum Computing Advances},
  author = {Doe, John and Smith, Jane},
  year = {2023},
  month = jan,
  day = {1},
  journal = {Journal of Examples},
  volume = {12},
  number = {3},
  pages = {45--67},
  doi = {10.1234/5678},
  url = {https://example.com/paper},
  abstract = {This is an abstract. It has multiple lines.

And two paragraphs.}
}`);
  });

  it("leaves out what a paper does not have", () => {
    expect(generateBibTeX(paper({ authors: [], publication_date: undefined }))).toBe(
      "@article{anonndQuantum,\n  title = {Quantum Computing Advances}\n}",
    );
  });

  it("takes the year from a date written in words", () => {
    expect(generateBibTeX(paper({ publication_date: "Winter 1999" }))).toContain("year = {1999}");
  });

  it("puts every name in an order BibTeX cannot misread", () => {
    const authors = [
      "Gabriel García Márquez", "García Márquez, Gabriel", "Vincent van Gogh", "Martin Luther King, Jr.",
      "Plato", "{Rock and Roll Band}", "ATLAS Collaboration", "{IEEE, Inc.}", "Anderson Cooper", "others",
    ];
    expect(generateBibTeX(paper({ authors }))).toContain(
      "author = {Márquez, Gabriel García and García Márquez, Gabriel and van Gogh, Vincent and " +
        "King, Jr., Martin Luther and Plato and {Rock and Roll Band} and {ATLAS Collaboration} and " +
        "{IEEE, Inc.} and Cooper, Anderson and others}",
    );
  });

  it("escapes text with commands TeX prints, and keeps braces balanced", () => {
    const bib = generateBibTeX(
      paper({ title: "R&D: 50% of $5 #1 a_b ~x ^y \\z {", venue: "a--b ''c'' <d|e>" }),
    );
    expect(bib).toContain(
      "title = {{R\\&D:} 50\\% of \\$5 \\#1 a\\_b \\textasciitilde{}x \\textasciicircum{}y " +
        "\\textbackslash{}z \\textbraceleft{}}",
    );
    expect(bib).toContain("journal = {a-{}-b '{}'c'{}' \\textless{}d\\textbar{}e\\textgreater{}}");
  });

  it("writes a DOI and an address as they are", () => {
    const bib = generateBibTeX(
      paper({ doi: "10.1002/(sici)1_2<3::aid>4#5", source_url: "https://example.org/~a/b_c?d=%20&e#f" }),
    );
    expect(bib).toContain("doi = {10.1002/(sici)1_2<3::aid>4#5}");
    expect(bib).toContain("url = {https://example.org/~a/b_c?d=%20&e#f}");
  });

  it("protects the capitals a bibliography style would lose", () => {
    const title = (text: string) => /title = \{(.*)\}/.exec(generateBibTeX(paper({ title: text })))![1];
    expect(title("How DNA and iPhones changed the city of Paris")).toBe(
      "How {DNA} and {iPhones} changed the city of {Paris}",
    );
    // In a title in title case only these are certain.
    expect(title("Ain't I a \"DNA\" Woman with T5")).toBe("Ain't {I} a {\"DNA\"} Woman with {T5}");
  });

  it("names an arXiv preprint the way LaTeX styles look for it", () => {
    const bib = generateBibTeX(paper({ work_type: "preprint", doi: "10.48550/arxiv.1706.03762" }));
    expect(bib).toMatch(/^@misc\{/);
    expect(bib).toContain("eprint = {1706.03762}");
    expect(bib).toContain("archiveprefix = {arXiv}");
  });
});

describe("citation keys", () => {
  it("are surname, year and first title word", () => {
    expect(makeKey(paper(), new Set())).toBe("Doe2023Quantum");
    expect(makeKey(paper({ authors: ["Ludwig van der Berg"] }), new Set())).toBe("Berg2023Quantum");
  });

  it("fall back to words BibTeX accepts for other scripts", () => {
    const other = paper({ title: "日本語タイトル", authors: ["王小明"] });
    expect(makeKey(other, new Set())).toBe("anon2023untitled");
    expect(parseBibTeX(generateBibTeX(other)).entries[0]!.draft.title).toBe("日本語タイトル");
  });

  it("tell collisions apart with letters, not the numbers an import adds", () => {
    const used = new Set<string>();
    const keys = Array.from({ length: 28 }, () => makeKey(paper(), used));
    expect([keys[0], keys[1], keys[2], keys[27]]).toEqual([
      "Doe2023Quantum", "Doe2023Quantum-a", "Doe2023Quantum-b", "Doe2023Quantum-aa",
    ]);
  });

  it("are unique in one file", () => {
    const bulk = convertPapersToBibTeX([paper({ id: "a" }), paper({ id: "b" })]);
    expect(parseBibTeX(bulk).entries.map((entry) => entry.id)).toEqual(["Doe2023Quantum", "Doe2023Quantum-a"]);
  });
});
