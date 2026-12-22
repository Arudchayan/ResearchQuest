import { describe, expect, it } from "vitest";
import { displayAuthor, parseAuthorName, storedAuthorName } from "../../utils/authorName";
import { generateAPA, generateBibTeX, generateChicago, generateHarvard, generateMLA } from "../../utils/citation";
import { parseBibTeX } from "../../utils/bibtexParser";
import type { Paper } from "../../types/database";

const paper = (authors: string[]): Paper => ({
  id: "1",
  user_id: "u",
  title: "Work",
  authors,
  publication_date: "2020",
  status: "To Read",
  created_at: "2020-01-01",
  updated_at: "2020-01-01",
});

describe("author names", () => {
  it("renders a multiword surname and a consortium without invented initials", () => {
    const cited = paper(["García Márquez, Gabriel", "{Synthetic Genome Project}", "ATLAS Collaboration"]);

    expect(generateAPA(cited)).toMatch(/^García Márquez, G\., Synthetic Genome Project, & ATLAS Collaboration \(2020\)/);
    expect(generateHarvard(cited)).toMatch(/^García Márquez, G, Synthetic Genome Project and ATLAS Collaboration \(2020\)/);
    expect(generateMLA(paper(["{Synthetic Genome Project}", "García Márquez, Gabriel"]))).toMatch(
      /^Synthetic Genome Project, and Gabriel García Márquez /,
    );
    expect(generateChicago(cited)).toMatch(
      /^García Márquez, Gabriel, and Synthetic Genome Project, and ATLAS Collaboration /,
    );
    expect(generateBibTeX(cited)).toContain(
      "author = {García Márquez, Gabriel and {Synthetic Genome Project} and {ATLAS Collaboration}}",
    );
  });

  it.each([
    ["Ludwig van Beethoven", "van Beethoven", "Ludwig"],
    ["Juan de la Cruz", "de la Cruz", "Juan"],
    ["Jane Q. Smith", "Smith", "Jane Q."],
    ["King, Jr., Martin Luther", "King", "Martin Luther"],
    ["Plato", "Plato", ""],
  ])("splits the legacy or comma form %s", (name, family, given) => {
    expect(parseAuthorName(name)).toMatchObject({ family, given });
  });

  it("reads back in byline order without braces", () => {
    expect(displayAuthor("García Márquez, Gabriel")).toBe("Gabriel García Márquez");
    expect(displayAuthor("{Synthetic Genome Project}")).toBe("Synthetic Genome Project");
    expect(displayAuthor("Martin King, Jr.")).toBe("Martin King, Jr.");
  });

  it("stores provider structure only where the plain form would lose it", () => {
    expect(storedAuthorName({ given: "Ada", family: "Fixture" })).toBe("Ada Fixture");
    expect(storedAuthorName({ given: "Vincent", family: "Van Gogh" })).toBe("Van Gogh, Vincent");
    expect(storedAuthorName({ given: "Vincent", family: "van Gogh" })).toBe("Vincent van Gogh");
    expect(storedAuthorName({ name: "ATLAS Collaboration" })).toBe("{ATLAS Collaboration}");
    expect(storedAuthorName({})).toBe("");
  });

  it("keeps BibTeX structure through import", () => {
    const [entry] = parseBibTeX(
      "@article{k, author = {{Synthetic Genome Project} and García Márquez, Gabriel and LeCun, Yann}}",
    );
    expect(entry!.authors).toEqual([
      "{Synthetic Genome Project}",
      "García Márquez, Gabriel",
      "Yann LeCun",
    ]);
  });
});
