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
import {
  convertPapersToCSV,
  convertPapersToJSON,
  convertPapersToMarkdown,
} from "../../utils/export";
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

describe("paper work types in bibliography output", () => {
  const lookup = (type: string, container: string) =>
    toPaper(
      buildPaperPayload(
        formatCrossrefWork({
          DOI: `10.1000/${type}`,
          title: ["Typed work"],
          author: [{ given: "Ada", family: "Lovelace" }],
          issued: { "date-parts": [[2019]] },
          "container-title": [container],
          publisher: "Example Press",
          type,
        })!,
      ),
    );

  it("emits article for a journal article and inproceedings for a conference paper", () => {
    const article = generateBibTeX(lookup("journal-article", "Journal of Examples"));
    expect(article).toMatch(/^@article\{/);
    expect(article).toContain("journal = {Journal of Examples}");

    const conference = generateBibTeX(lookup("proceedings-article", "Proc. Example"));
    expect(conference).toMatch(/^@inproceedings\{/);
    expect(conference).toContain("booktitle = {Proc. Example}");
    expect(conference).not.toContain("journal =");
  });

  it("maps the other supported types", () => {
    const entry = (type: string) =>
      generateBibTeX(lookup(type, "Container")).match(/^@(\w+)\{/)?.[1];
    expect(entry("book-chapter")).toBe("incollection");
    expect(entry("monograph")).toBe("book");
    expect(entry("posted-content")).toBe("misc");
    expect(entry("dissertation")).toBe("phdthesis");
    expect(entry("report")).toBe("techreport");
  });

  it("falls back to misc for unknown provider types and article for legacy rows", () => {
    expect(generateBibTeX(lookup("peer-review", "X"))).toMatch(/^@misc\{/);
    const legacy: Paper = { ...lookup("journal-article", "X"), work_type: undefined };
    expect(generateBibTeX(legacy)).toMatch(/^@article\{/);
  });

  it("maps BibTeX entry types when importing", () => {
    const [entry] = parseBibTeX("@inproceedings{k, title={T}, booktitle={Proc.}}");
    expect(buildPaperPayloadFromBibTeX(entry!).work_type).toBe("proceedings-article");
  });

  it("round-trips through the BibTeX parser", () => {
    const paper = lookup("proceedings-article", "Proc. Example");
    const [parsed] = parseBibTeX(generateBibTeX(paper));
    expect(parsed?.type).toBe("inproceedings");
    expect(buildPaperPayloadFromBibTeX(parsed!).work_type).toBe("proceedings-article");
    expect(buildPaperPayloadFromBibTeX(parsed!).venue).toBe("Proc. Example");
  });
});

describe("multi-paragraph abstracts in structured exports", () => {
  const abstract = "First paragraph.\n\nSecond paragraph.";
  const paper = toPaper({ title: "Two paragraphs", authors: ["Ada Lovelace"], abstract });

  it("keeps both paragraphs in JSON, Markdown and CSV", () => {
    expect(JSON.parse(convertPapersToJSON([paper]))[0].abstract).toBe(abstract);
    expect(convertPapersToMarkdown([paper])).toContain(`\n\n${abstract}`);
    expect(convertPapersToCSV([paper])).toContain(`"${abstract}"`);
  });
});

describe("missing abstracts versus literal placeholder text", () => {
  const missing = toPaper({ title: "No abstract", authors: ["Ada Lovelace"] });
  const literal = toPaper({
    title: "Literal",
    authors: ["Ada Lovelace"],
    abstract: "No abstract provided.",
  });

  it("keeps Markdown, JSON and CSV outputs distinguishable", () => {
    const md = (p: Paper) => convertPapersToMarkdown([p]);
    expect(md(missing)).toContain("Abstract: not available");
    expect(md(missing)).not.toContain("No abstract provided.");
    expect(md(literal)).toContain("\n\nNo abstract provided.");
    expect(md(literal)).not.toContain("Abstract: not available");
    expect(md(missing)).not.toBe(md({ ...literal, title: missing.title }));

    const json = (p: Paper) => JSON.parse(convertPapersToJSON([p]))[0].abstract;
    expect(json(missing)).toBeNull();
    expect(json(literal)).toBe("No abstract provided.");

    const status = (p: Paper) => convertPapersToCSV([p]).split("\n")[1]!.split(",").pop();
    expect(status(missing)).toBe("not available");
    expect(status(literal)).toBe("available");
  });
});
