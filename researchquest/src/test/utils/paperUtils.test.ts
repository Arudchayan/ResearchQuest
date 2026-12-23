import { expect, it } from "vitest";
import { buildPaperPayload, buildPaperPayloadFromBibTeX, doisMatch, findLibraryPaperByDoi, normalizeDoi } from "../../utils/paperUtils";

it.each([
  ["  DOI: 10.1/ÉTUDE ", "10.1/étude"],
  ["https://doi.org/10.1/ABC", "10.1/abc"],
  ["http://dx.doi.org/10.1/B", "10.1/b"],
  [" ", ""],
])("normalizes DOI %s", (input, expected) => {
  expect(normalizeDoi(input)).toBe(expected);
});

it.each([
  ["doi:10.1/Test", "https://doi.org/10.1/test", true],
  ["10.1/A", "10.1/B", false],
  [" ", "", false],
])("compares %s with %s", (left, right, expected) => {
  expect(doisMatch(left, right)).toBe(expected);
});

it("returns the first matching library paper", () => {
  const first = { doi: "10.1/A", title: "First" };
  expect(findLibraryPaperByDoi([{ doi: undefined }, first, { doi: "10.1/a" }], "doi:10.1/a")).toBe(first);
});

it.each([undefined, null, "  ", "10.1/other"])("returns no match for %s", doi => {
  expect(findLibraryPaperByDoi([{ doi: "10.1/A" }], doi)).toBeUndefined();
});

const paper = {
  title: "Étude", authors: ["李 明"], doi: " 10.1/ABC ", abstract: " Résumé ",
  publicationDate: 2024, sourceUrl: "https://example.com/paper",
  containerTitle: "Journal", publisher: "Publisher", type: "journal-article",
};

it("builds a Crossref draft with only supported fields", () => {
  expect(buildPaperPayload(paper)).toEqual({
    title: "Étude", authors: ["李 明"], doi: "10.1/ABC", abstract: "Résumé",
    publication_date: "2024", source_url: "https://example.com/paper",
    venue: "Journal", publisher: "Publisher", work_type: "journal-article",
    captured_from: "crossref",
  });
});

it.each([24, null])("omits unusable Crossref metadata with year %s", publicationDate => {
  expect(buildPaperPayload({
    ...paper, authors: [], doi: " ", abstract: "", sourceUrl: "invalid URL", publicationDate,
  })).toEqual({
    title: "Étude", authors: [], venue: "Journal", publisher: "Publisher", work_type: "journal-article",
    captured_from: "crossref",
  });
});

const entry = { id: "test", type: "article" };

it("builds a BibTeX draft with its venue and entry type", () => {
  expect(buildPaperPayloadFromBibTeX({
    ...entry, title: "Étude", authors: ["李 明"], doi: " 10.1/ABC ",
    abstract: " Résumé ", url: " https://example.com/paper ", year: "2024", journal: "Journal",
  })).toEqual({
    title: "Étude", authors: ["李 明"], doi: "10.1/ABC", abstract: "Résumé",
    publication_date: "2024", source_url: "https://example.com/paper",
    venue: "Journal", work_type: "journal-article", citation_key: "test", captured_from: "bibtex",
  });
});

it.each([entry, { ...entry, year: "2024–25", url: "invalid URL", doi: " ", abstract: " " }])(
  "uses defaults and omits unusable BibTeX fields",
  input => expect(buildPaperPayloadFromBibTeX(input)).toEqual({
    title: "Untitled", authors: [], work_type: "journal-article",
    citation_key: "test", captured_from: "bibtex",
  }),
);
