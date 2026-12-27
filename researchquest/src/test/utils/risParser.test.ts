import { describe, expect, it } from "vitest";
import { parseRIS } from "../../utils/risParser";

const parse = (...lines: string[]) => parseRIS([...lines, "ER  - "].join("\r\n")).entries[0]!;

describe("parseRIS", () => {
  it("reads a record as a reference manager writes it, and says what it leaves out", () => {
    const { draft, notes } = parse(
      "TY  - JOUR", "AU  - King, Martin Luther, Jr.", "AU  - van Gogh, Vincent", "A1  - World Health Organization,",
      "T1  - A title that", "wraps", "JO  - Nat.", "JF  - Nature", "T2  - Nature", "VL  - 12", "SP  - 100", "EP  - 110",
      "PY  - 2021/03/05/", "DO  - https://doi.org/10.1038%2FABC", "UR  - https://x.org/1", "UR  - https://x.org/2",
      "KW  - one", "KW  - two", "AB  - First.", "", "Second.", "DB  - PubMed",
    );
    expect(draft).toEqual({
      title: "A title that wraps",
      authors: ["King, Jr., Martin Luther", "Vincent van Gogh", "{World Health Organization}"],
      work_type: "journal-article",
      venue: "Nature",
      volume: "12",
      pages: "100-110",
      publication_date: "2021-03-05",
      doi: "10.1038/abc",
      source_url: "https://x.org/1",
      abstract: "First.\n\nSecond.",
      captured_from: "ris",
    });
    expect(notes).toEqual(["Not imported: short journal name (JO), second UR, keywords (KW)."]);
  });

  it.each([
    [["TI  - T", "VL  - 2", "ET  - 2", "A2  - T"], "Not imported: edition (ET), editors (A2)."],
    [["TI  - T", "PY  - 2020", "DA  - 2021/01/02/"], "Not imported: date (DA)."],
    [["TI  - T", "PY  - 2020/13/45/"], "Of the date “2020/13/45” only 2020 is kept."],
    [["TI  - T", "T1  - T", "JF  - J", "T2  - J", "UR  - https://a.b", "UR  - https://a.b", "PY  - 2020", "DA  - 2020///"], undefined],
  ])("lists what it leaves out by its tag, whatever else has its value: %j", (lines, note) => {
    expect(parse("TY  - JOUR", ...lines).notes).toEqual(note && [note]);
  });

  it("reads HTML that publishers leave in titles", () => {
    expect(parse("TY  - JOUR", "TI  - <i>E. coli</i> &amp; more", "SP  - 5").draft).toMatchObject({
      title: "E. coli & more", pages: "5",
    });
  });

  it("does not treat values as TeX", () => {
    expect(parse("TY  - JOUR", "TI  - 50% of $x_1$ {b} \\o").draft.title).toBe("50% of $x_1$ {b} \\o");
  });

  it.each([
    [["PY  - 2020", "DA  - 2020/05/"], "2020-05"],
    [["PY  - 2020", "DA  - 2020-05-07"], "2020-05-07"],
    [["Y1  - 2020///Spring"], "2020"],
    [["PY  - 2020", "DA  - 2021/01/02/"], "2020"],
    [["DA  - 2020/13/40"], "2020"],
    [["PY  - in press"], undefined],
  ])("dates %j", (lines, expected) => {
    expect(parse("TY  - JOUR", "TI  - T", ...lines).draft.publication_date).toBe(expected);
  });

  it("puts a book title where it belongs", () => {
    expect(parse("TY  - CHAP", "TI  - Chapter", "BT  - Book").draft).toMatchObject({ title: "Chapter", venue: "Book" });
    expect(parse("TY  - BOOK", "BT  - Book").draft.title).toBe("Book");
  });

  it("names a type it has no place for", () => {
    const entry = parse("TY  - VIDEO", "TI  - T");
    expect(entry.draft.work_type).toBe("other");
    expect(entry.notes).toEqual(["Type “video” is saved as “Other”."]);
  });

  it("reads a last record without its end, and keeps repeated ids apart", () => {
    const { entries, warnings } = parseRIS("TY  - BOOK\nID  - 5\nTI  - A\nTY  - BOOK\nID  - 5\nTI  - B");
    expect(entries.map((entry) => [entry.id, entry.draft.title])).toEqual([["5", "A"], ["5-2", "B"]]);
    expect(warnings).toHaveLength(1);
  });
});
