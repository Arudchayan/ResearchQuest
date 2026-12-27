import { describe, expect, it } from "vitest";
import authorNames from "../../../../supabase/functions/fetch-paper/fixtures/author-names.json";
import fullRecord from "../../../../supabase/functions/fetch-paper/fixtures/crossref-full.json";
import { formatCrossrefWork } from "../../utils/doiLookup";
import { buildPaperPayload } from "../../utils/paperUtils";
import { displayAuthor, parseAuthorName, storedAuthorName, surname } from "../../utils/authorName";

describe("demo-mode Crossref mapping", () => {
  const paper = formatCrossrefWork(fullRecord.work)!;

  it("agrees with the fetch-paper function on the shared record", () => {
    expect(paper).toMatchObject(fullRecord.expected);
  });

  it("stores author names as the fetch-paper function does, and reads them back", () => {
    for (const { author, stored } of authorNames) {
      expect(storedAuthorName(author)).toBe(stored);
      const read = parseAuthorName(stored);
      const { family, given = "", name = "" } = author;
      expect([surname(read), read.given]).toEqual(family ? [family, given] : [given || name, ""]);
    }
  });

  it("keeps the locators on the paper draft, and never the notices", () => {
    const draft = buildPaperPayload(paper);
    expect(draft).toMatchObject({ volume: "12", issue: "3", pages: "e0042", captured_from: "crossref" });
    expect(draft).not.toHaveProperty("notices");
    expect(displayAuthor(draft.authors[0]!)).toBe("Martin Luther King, Jr.");
    expect(buildPaperPayload({ ...paper, registry: "datacite" }).captured_from).toBe("datacite");
  });
});

describe("demo-mode Crossref mapping edge cases", () => {
  const map = (work: Record<string, unknown>) => formatCrossrefWork({ DOI: "10.5555/x", title: ["T"], ...work })!;

  it("keeps a less-than sign that is not a known tag", () => {
    expect(map({ title: ["Testing whether x<y holds"] }).title).toBe("Testing whether x<y holds");
    expect(map({ title: ['<i>In vivo</i> tests where a<b and <mml:math display="inline"><mml:mi>n</mml:mi></mml:math>>2'] }).title)
      .toBe("In vivo tests where a<b and n>2");
  });

  it("strips every face tag Crossref documents from a title", () => {
    const tags = ["b", "i", "u", "ovl", "sup", "sub", "scp", "tt", "em", "strong", "sc"];
    expect(map({ title: [tags.map((tag) => `<${tag}>a</${tag}>`).join("")] }).title).toBe("a".repeat(tags.length));
  });

  it("drops a retraction that was later reinstated, and names a partial one", () => {
    const update = (type: string, year: number) => ({ type, DOI: `10.5555/${type}`, updated: { "date-parts": [[year]] } });
    expect(map({ "updated-by": [update("retraction", 2020), update("reinstatement", 2021)] }).notices).toBeUndefined();
    expect(map({ "updated-by": [update("reinstatement", 2019), update("retraction", 2020)] }).notices)
      .toMatchObject([{ type: "retraction" }]);
    expect(map({ "updated-by": [update("partial_retraction", 2020)] }).notices)
      .toMatchObject([{ type: "partial-retraction" }]);
  });

  it("falls back to the issued date as the server does", () => {
    expect(map({ issued: { "date-parts": [[2019, 4]] } })).toMatchObject({ publicationDate: 2019, publicationDateText: "2019-04" });
  });
});
