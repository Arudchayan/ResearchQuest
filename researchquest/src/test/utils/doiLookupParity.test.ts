import { describe, expect, it } from "vitest";
import fullRecord from "../../../../supabase/functions/fetch-paper/fixtures/crossref-full.json";
import { formatCrossrefWork } from "../../utils/doiLookup";
import { buildPaperPayload } from "../../utils/paperUtils";
import { displayAuthor } from "../../utils/authorName";

describe("demo-mode Crossref mapping", () => {
  const paper = formatCrossrefWork(fullRecord.work)!;

  it("agrees with the fetch-paper function on the shared record", () => {
    expect(paper).toMatchObject(fullRecord.expected);
  });

  it("keeps the locators on the paper draft, and never the notices", () => {
    const draft = buildPaperPayload(paper);
    expect(draft).toMatchObject({ volume: "12", issue: "3", pages: "e0042", captured_from: "crossref" });
    expect(draft).not.toHaveProperty("notices");
    expect(displayAuthor(draft.authors[0]!)).toBe("Martin Luther King, Jr.");
    expect(buildPaperPayload({ ...paper, registry: "datacite" }).captured_from).toBe("datacite");
  });
});
