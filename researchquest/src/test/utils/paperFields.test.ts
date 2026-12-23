import { expect, it, vi } from "vitest";
import {
  cleanAccessLinks,
  parseAccessLinks,
  parseReadingPosition,
  positionPercent,
  withoutLaterColumns,
} from "../../utils/paperFields";
import { lookupDoiList, splitDoiList } from "../../utils/doiList";
import { parseBibTeX } from "../../utils/bibtexParser";
import { parseRIS } from "../../utils/risParser";
import { convertPapersToCSV, convertPapersToJSON, convertPapersToBibTeX } from "../../utils/export";
import { convertPapersToRIS } from "../../utils/paperBibliography";
import { generateAPA, generateMLA } from "../../utils/citation";
import { buildPaperPayloadFromBibTeX } from "../../utils/paperUtils";
import { classifyImportRows } from "../../utils/importPreflight";
import type { Paper, PaperDraft } from "../../types/database";

const saved = (draft: PaperDraft, id: string, created = "2026-01-01"): Paper => ({
  ...draft, id, user_id: "u", status: "To Read", created_at: created, updated_at: created,
});

const BIB = `@article{alpha2020, title={First}, author={Doe, Jane}, year={2020},
  journal={J}, volume={12}, number={3}, pages={45--67}}
@article{beta2023, title={Second}, author={Roe, Sam}, year={2023}}`;

it("keeps imported keys and locators through BibTeX, and twins never take the first key", () => {
  const papers = parseBibTeX(BIB).map((entry, i) => saved(buildPaperPayloadFromBibTeX(entry), `p${i}`));
  expect(papers[0]).toMatchObject({ volume: "12", issue: "3", pages: "45-67", citation_key: "alpha2020" });

  const twin = saved({ title: "Other", authors: [], citation_key: "alpha2020" }, "p9", "2026-02-01");
  // Listed first, saved later: the earlier paper still owns the key.
  const out = parseBibTeX(convertPapersToBibTeX([twin, ...papers]));
  expect(out.map((entry) => [entry.title, entry.id])).toEqual([
    ["Other", "alpha2020-a"],
    ["First", "alpha2020"],
    ["Second", "beta2023"],
  ]);
  expect(out[1]).toMatchObject({ volume: "12", number: "3", pages: "45--67" });
});

it("round-trips locators and keys through RIS, not treating database ids as keys", () => {
  const paper = saved(buildPaperPayloadFromBibTeX(parseBibTeX(BIB)[0]!), "p");
  const ris = convertPapersToRIS([paper]);
  expect(buildPaperPayloadFromBibTeX(parseRIS(ris)[0]!)).toMatchObject({
    volume: "12", issue: "3", pages: "45-67", citation_key: "alpha2020", captured_from: "ris",
  });
  const own = convertPapersToRIS([saved({ title: "T", authors: [] }, "0b6f7a52-1111-4222-8333-944444444444")]);
  expect(buildPaperPayloadFromBibTeX(parseRIS(own)[0]!).citation_key).toBeUndefined();
});

it("puts locators into formatted references, JSON and CSV", () => {
  const paper = saved({
    title: "T", authors: ["Jane Doe"], venue: "J", volume: "12", issue: "3", pages: "45-67",
    publication_date: "2020", access_links: [{ label: "Repo", url: "https://example.org/r" }],
  }, "p");
  expect(generateAPA(paper)).toContain("J, 12(3), 45–67.");
  expect(generateMLA(paper)).toContain("J, vol. 12, no. 3, pp. 45–67.");
  expect(JSON.parse(convertPapersToJSON([paper]))[0].access_links).toEqual(paper.access_links);
  expect(convertPapersToCSV([paper])).toContain("12,3,45-67,,Repo https://example.org/r,");
});

it.each([
  ["14", "14"], ["p. 14 of 32", "14 of 32"], ["14/32", "14 of 32"], ["45 %", "45%"],
  ["", null], ["33 of 32", undefined], ["101%", undefined], ["soon", undefined],
])("reads position %j", (input, stored) => {
  expect(parseReadingPosition(input)).toBe(stored);
});

it("derives a percentage only when the position says how far", () => {
  expect(["14 of 32", "45%", "14", null].map(positionPercent)).toEqual([44, 45, null, null]);
});

it("accepts labelled web links only", () => {
  expect(parseAccessLinks("Publisher page: https://a.example/x\n\nhttps://b.example").links).toEqual([
    { label: "Publisher page", url: "https://a.example/x" },
    { label: "Link", url: "https://b.example" },
  ]);
  expect(parseAccessLinks("Bad javascript:alert(1)").error).toMatch(/http/);
  expect(cleanAccessLinks([{ label: "x", url: "mailto:a@b.c" }])).toBeNull();
});

it("strips only the later columns", () => {
  expect(withoutLaterColumns({ title: "T", captured_from: "manual" })).toEqual({ row: { title: "T" }, lost: false });
  expect(withoutLaterColumns({ title: "T", volume: "1" })).toEqual({ row: { title: "T" }, lost: true });
  expect(withoutLaterColumns({ title: "T" })).toBeNull();
});

it("adds one of a pasted unique, saved and invalid DOI, with an outcome for each", async () => {
  const library = [saved({ title: "Kept", authors: [], doi: "10.1234/saved" }, "s")];
  const search = vi.fn().mockResolvedValue({
    doi: "10.1234/new", title: "Found", authors: [], abstract: "", publicationDate: 2020,
    sourceUrl: "", containerTitle: "", publisher: "", type: "journal-article",
  });
  const tokens = splitDoiList("10.1234/new\ndoi: 10.1234/saved\nnot-a-doi\nhttps://doi.org/10.1234/NEW");
  const rows = classifyImportRows(await lookupDoiList(tokens, library, search), library);
  expect(rows.map((row) => [row.status, row.problem])).toEqual([
    ["new", undefined], ["existing", undefined], ["incomplete", "Not a DOI"], ["repeat", undefined],
  ]);
  expect(search.mock.calls).toEqual([["10.1234/new"]]);
});

it("stops asking once the lookup service is rate limited", async () => {
  const search = vi.fn().mockRejectedValue(new Error("Too many requests"));
  const tokens = Array.from({ length: 8 }, (_, i) => `10.1234/${i}`);
  const entries = await lookupDoiList(tokens, [], search);
  expect(search.mock.calls.length).toBeLessThanOrEqual(3);
  expect(entries.every((entry) => /too many requests/.test(entry.problem!))).toBe(true);
});
