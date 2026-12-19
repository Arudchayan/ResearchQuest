import { describe, it, expect } from "vitest";
import { formatCrossrefWork } from "../../utils/doiLookup";
import {
  buildPaperPayload,
  buildPaperPayloadFromBibTeX,
} from "../../utils/paperUtils";
import {
  generateAPA,
  generateBibTeX,
  generateChicago,
  generateHarvard,
  generateMLA,
} from "../../utils/citation";
import { convertPapersToCSV, convertPapersToMarkdown } from "../../utils/export";
import { parseBibTeX } from "../../utils/bibtexParser";
import type { Paper } from "../../types/database";

const toPaper = (draft: ReturnType<typeof buildPaperPayload>): Paper => ({
  id: "p1",
  user_id: "u1",
  status: "To Read",
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
  ...draft,
});

describe("venue and publisher from paper lookups", () => {
  const journal = formatCrossrefWork({
    DOI: "10.1000/journal",
    title: ["A Journal Study"],
    author: [{ given: "Ada", family: "Lovelace" }],
    issued: { "date-parts": [[2021]] },
    "container-title": ["Journal of Examples"],
    publisher: "Example Press",
    type: "journal-article",
  })!;
  const proceedings = formatCrossrefWork({
    DOI: "10.1000/proc",
    title: ["A Conference Study"],
    author: [{ given: "Grace", family: "Hopper" }],
    issued: { "date-parts": [[2019]] },
    "container-title": ["Proceedings of the Example Symposium"],
    publisher: "Symposium Society",
    type: "proceedings-article",
  })!;

  it("persists the container title and publisher in the draft", () => {
    expect(buildPaperPayload(journal)).toMatchObject({
      venue: "Journal of Examples",
      publisher: "Example Press",
    });
    expect(buildPaperPayload(proceedings)).toMatchObject({
      venue: "Proceedings of the Example Symposium",
      publisher: "Symposium Society",
    });
  });

  it("omits blank venue and publisher", () => {
    const draft = buildPaperPayload({ ...journal, containerTitle: " ", publisher: "" });
    expect(draft).not.toHaveProperty("venue");
    expect(draft).not.toHaveProperty("publisher");
  });

  it("carries journal, booktitle and publisher from BibTeX", () => {
    const [article] = parseBibTeX(
      "@article{a, title={T}, journal={Journal of Examples}, publisher={Example Press}, year={2020}}",
    );
    expect(buildPaperPayloadFromBibTeX(article!)).toMatchObject({
      venue: "Journal of Examples",
      publisher: "Example Press",
    });
    const [conf] = parseBibTeX(
      "@inproceedings{b, title={T}, booktitle={Proc. Example}, year={2020}}",
    );
    expect(buildPaperPayloadFromBibTeX(conf!).venue).toBe("Proc. Example");
  });

  it("reaches every citation style and the structured exports", () => {
    const paper = toPaper(buildPaperPayload(proceedings));
    for (const text of [
      generateAPA(paper),
      generateMLA(paper),
      generateChicago(paper),
      generateHarvard(paper),
    ]) {
      expect(text).toContain("Proceedings of the Example Symposium.");
      expect(text).toContain("Symposium Society.");
    }
    const bib = generateBibTeX(paper);
    expect(bib).toContain("Proceedings of the Example Symposium");
    expect(bib).toContain("publisher = {Symposium Society}");
    expect(convertPapersToMarkdown([paper])).toContain(
      "Venue: Proceedings of the Example Symposium",
    );
    expect(convertPapersToCSV([paper])).toContain("Symposium Society");
  });

  it("leaves citations unchanged when no venue is stored", () => {
    const paper = toPaper({ title: "Plain", authors: ["Ada Lovelace"], publication_date: "2020-01-01" });
    expect(generateAPA(paper)).toBe("Lovelace, A. (2020). Plain.");
  });
});
