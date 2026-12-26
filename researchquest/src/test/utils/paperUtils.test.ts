import { expect, it } from "vitest";
import { buildPaperPayload, doisMatch, findLibraryPaperByDoi, normalizeDoi } from "../../utils/paperUtils";

it.each([
  ["  DOI: 10.1000/ÉTUDE ", "10.1000/étude"],
  ["https://doi.org/10.1000/ABC", "10.1000/abc"],
  ["http://dx.doi.org/10.1000/B", "10.1000/b"],
  [" ", ""],
])("normalizes DOI %s", (input, expected) => {
  expect(normalizeDoi(input)).toBe(expected);
});

it.each([
  ["doi:10.1000/Test", "https://doi.org/10.1000/test", true],
  ["10.1000/A", "10.1000/B", false],
  [" ", "", false],
])("compares %s with %s", (left, right, expected) => {
  expect(doisMatch(left, right)).toBe(expected);
});

it("returns the first matching library paper", () => {
  const first = { doi: "10.1000/A", title: "First" };
  expect(findLibraryPaperByDoi([{ doi: undefined }, first, { doi: "10.1000/a" }], "doi:10.1000/a")).toBe(first);
});

it.each([undefined, null, "  ", "10.1000/other"])("returns no match for %s", doi => {
  expect(findLibraryPaperByDoi([{ doi: "10.1000/A" }], doi)).toBeUndefined();
});

const paper = {
  title: "Étude", authors: ["李 明"], doi: " 10.1000/ABC ", abstract: " Résumé ",
  publicationDate: 2024, sourceUrl: "https://example.com/paper",
  containerTitle: "Journal", publisher: "Publisher", type: "journal-article",
};

it("builds a Crossref draft with only supported fields", () => {
  expect(buildPaperPayload(paper)).toEqual({
    title: "Étude", authors: ["李 明"], doi: "10.1000/ABC", abstract: "Résumé",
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

