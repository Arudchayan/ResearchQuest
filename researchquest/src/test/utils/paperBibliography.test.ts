import { describe, expect, it } from "vitest";
import { convertPapersToReferences, convertPapersToRIS } from "../../utils/paperBibliography";
import type { Paper } from "../../types/database";

const paper = (over: Partial<Paper>): Paper => ({
  id: "p1",
  user_id: "u",
  title: "A title",
  authors: [],
  status: "To Read",
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
  ...over,
});

/** A strict reader of the RIS grammar: `XX  - value` lines, TY first, ER last. */
function readRIS(text: string) {
  const records: Record<string, string[]>[] = [];
  let open: Record<string, string[]> | null = null;
  for (const line of text.split("\r\n").filter(Boolean)) {
    const match = /^([A-Z][A-Z0-9]) {2}- (.*)$/.exec(line);
    if (!match) throw new Error(`Not a RIS line: ${line}`);
    const [, tag, value] = match as unknown as [string, string, string];
    if (tag === "TY") {
      if (open) throw new Error("Record not ended");
      open = {};
    }
    if (!open) throw new Error("Tag outside a record");
    if (tag === "ER") {
      records.push(open);
      open = null;
    } else (open[tag] ??= []).push(value);
  }
  if (open) throw new Error("Record not ended");
  return records;
}

describe("convertPapersToRIS", () => {
  it("writes journal and conference works with authors, identifiers and links", () => {
    const records = readRIS(convertPapersToRIS([
      paper({
        id: "j1", title: "Deep residual learning", work_type: "journal-article",
        authors: ["Kaiming He", "Smith, Jr., John", "World Health Organization"],
        venue: "Journal of Vision", publisher: "Acme", publication_date: "2016-06-27",
        doi: "10.1109/cvpr.2016.90", source_url: "https://example.org/a?b=1",
      }),
      paper({
        id: "c1", title: "Attention is all you need", work_type: "proceedings-article",
        authors: ["Vaswani, Ashish", "Noam Shazeer"], venue: "NeurIPS", publication_date: "2017",
      }),
    ]));
    expect(records).toEqual([
      {
        TY: ["JOUR"], ID: ["j1"], AU: ["He, Kaiming", "Smith, John, Jr.", "World Health Organization,"],
        TI: ["Deep residual learning"], T2: ["Journal of Vision"], PB: ["Acme"], PY: ["2016"],
        DA: ["2016/06/27/"], DO: ["10.1109/cvpr.2016.90"], UR: ["https://example.org/a?b=1"],
      },
      {
        TY: ["CPAPER"], ID: ["c1"], AU: ["Vaswani, Ashish", "Shazeer, Noam"],
        TI: ["Attention is all you need"], T2: ["NeurIPS"], PY: ["2017"],
      },
    ]);
  });

  it("types older records as articles and keeps a value from starting a new tag", () => {
    const [record] = readRIS(convertPapersToRIS([
      paper({ abstract: "First line\r\nER  - \nTY  - BOOK" }),
    ]));
    expect(record).toEqual({ TY: ["JOUR"], ID: ["p1"], TI: ["A title"], AB: ["First line ER - TY - BOOK"] });
  });
});

describe("convertPapersToReferences", () => {
  const smith = (id: string, title: string, over: Partial<Paper> = {}) =>
    paper({ id, title, authors: ["John Smith"], publication_date: "2020", ...over });
  const works = [
    smith("3", "Zeta methods"),
    paper({ id: "4", title: "Early work", authors: ["Ada Abbott"], publication_date: "2022" }),
    smith("1", "Alpha methods", { venue: "Journal of _Tests_", source_url: "https://example.org/a_b" }),
    smith("2", "Alpha methods revisited", { publication_date: "2018" }),
  ];

  it("lists every work once, in an order that ignores how they were selected", () => {
    const text = convertPapersToReferences(works, "apa");
    expect(text).toBe(convertPapersToReferences([...works].reverse(), "apa"));
    expect(text).toBe([
      "## References",
      "Abbott, A. (2022). *Early work*.",
      "Smith, J. (2018). *Alpha methods revisited*.",
      "Smith, J. (2020a). Alpha methods. *Journal of \\_Tests\\_*. https://example.org/a_b",
      "Smith, J. (2020b). *Zeta methods*.",
    ].join("\n\n") + "\n");
  });

  it("orders one author's works by title in MLA and Chicago, without year letters", () => {
    for (const style of ["mla", "chicago"] as const) {
      const text = convertPapersToReferences(works, style);
      const at = ["Early work", "Alpha methods.", "Alpha methods revisited", "Zeta methods"].map((t) => text.indexOf(t));
      expect(at).toEqual([...at].sort((a, b) => a - b));
      expect(at).not.toContain(-1);
      expect(text).not.toContain("2020a");
    }
  });

  it("marks undated works from one author apart", () => {
    const text = convertPapersToReferences(
      [smith("1", "One", { publication_date: undefined }), smith("2", "Two", { publication_date: undefined })],
      "harvard",
    );
    expect(text).toContain("(no date a) ‘One’.");
    expect(text).toContain("(no date b) ‘Two’.");
  });
});
