import { describe, expect, it } from "vitest";
import oracle from "../fixtures/citations.json";
import { inTextCitations } from "../../utils/inTextCitation";
import { convertPapersToReferences } from "../../utils/paperBibliography";
import type { CitationStyle } from "../../utils/citation";
import type { Paper } from "../../types/database";

const STYLES: CitationStyle[] = ["apa", "mla", "chicago", "harvard"];
let next = 0;
const saved = (fields: object): Paper => ({
  id: `p${++next}`, user_id: "u", status: "To Read", created_at: "", updated_at: "", authors: [], title: "Untitled", ...fields,
});
const html = (runs: { text: string; italic: boolean }[]) =>
  runs.map(({ text, italic }) => (italic ? `<i>${text}</i>` : text)).join("");
const plain = (runs: { text: string }[]) => runs.map(({ text }) => text).join("");
/** How each paper is cited when all of them share a list. */
const citeAll = (papers: Paper[], style: CitationStyle, place?: string) => {
  const cite = inTextCitations(papers, style);
  return papers.map((paper) => plain(cite(paper, place)));
};

type Work = { paper: object; place?: string; csl: Record<string, string>; ours?: Record<string, { text: string; reason: string }> };
const works = oracle.inText.works as Work[];

describe("citations in the text against the official CSL styles", () => {
  it.each(STYLES)("cites every work of the fixture in %s", (style) => {
    const papers = works.map(({ paper }) => saved(paper));
    const expected = works.map(({ csl, ours }) => ours?.[style]?.text ?? csl[style]);
    const cite = inTextCitations(papers, style);
    expect(papers.map((paper, i) => html(cite(paper, works[i]!.place)))).toEqual(expected);
    // Whatever order the papers come in.
    const reversed = inTextCitations([...papers].reverse(), style);
    expect(papers.map((paper, i) => html(reversed(paper, works[i]!.place)))).toEqual(expected);
  });

  it("differs only where the fixture gives a reason", () => {
    for (const { csl, ours } of works) {
      for (const [style, { text, reason }] of Object.entries(ours ?? {})) {
        expect(Object.keys(oracle.inText.reasons)).toContain(reason);
        expect(text).not.toBe(csl[style]);
      }
    }
  });
});

describe("citations in the text", () => {
  it.each(["apa", "harvard"] as const)("uses the letters of the reference list in %s", (style) => {
    const papers = ["Zeta", "Alpha", "Mid"].map((title) => saved({ title, authors: ["Smith, John"], publication_date: "2020" }));
    const list = convertPapersToReferences(papers, style).split("\n\n").slice(1);
    papers.forEach((paper, i) => {
      const letter = /2020([a-c])/.exec(citeAll(papers, style)[i]!)![1]!;
      expect(list.filter((entry) => entry.includes(`(2020${letter})`))).toEqual([expect.stringContaining(paper.title)]);
    });
  });

  it.each([
    ["p. 4", "(Lee, 2020, p. 4)", "(Lee 4)", "Lee, “Work,” 4."],
    ["4", "(Lee, 2020, p. 4)", "(Lee 4)", "Lee, “Work,” 4."],
    ["pages 14 -- 19", "(Lee, 2020, pp. 14–19)", "(Lee 14–19)", "Lee, “Work,” 14–19."],
    ["pp. xi-xii", "(Lee, 2020, pp. xi–xii)", "(Lee xi–xii)", "Lee, “Work,” xi–xii."],
    ["§ 3.2", "(Lee, 2020, Section 3.2)", "(Lee, sec. 3.2)", "Lee, “Work,” sec. 3.2."],
    ["  Table 2,  note b ", "(Lee, 2020, Table 2, note b)", "(Lee, Table 2, note b)", "Lee, “Work,” Table 2, note b."],
    ["abstract", "(Lee, 2020, abstract)", "(Lee, abstract)", "Lee, “Work,” abstract."],
    ["perspective box", "(Lee, 2020, perspective box)", "(Lee, perspective box)", "Lee, “Work,” perspective box."],
    [" ", "(Lee, 2020)", "(Lee)", "Lee, “Work.”"],
  ])("writes the place %j as each style does", (place, apa, mla, chicago) => {
    const paper = saved({ title: "Work", authors: ["Lee, Bea"], venue: "Journal", publication_date: "2020" });
    expect((["apa", "mla", "chicago"] as const).map((style) => citeAll([paper], style, place)[0])).toEqual([apa, mla, chicago]);
  });

  it("leaves a subtitle out unless two works would then read the same", () => {
    const title = (text: string) => saved({ title: text, venue: "Journal", publication_date: "2020" });
    const [alone, first, second] = [title("Whose memory? A history"), title("Attention: A survey of the field"), title("Attention: The limits")];
    expect(citeAll([alone, first], "chicago")).toEqual(["“Whose Memory?”", "“Attention.”"]);
    expect(citeAll([first, second], "chicago")).toEqual(["“Attention: A Survey of the Field.”", "“Attention: The Limits.”"]);
    expect(citeAll([first, second], "apa")).toEqual(["(“Attention: A Survey of the Field,” 2020)", "(“Attention: The Limits,” 2020)"]);
  });

  it("says that a list of authors is incomplete", () => {
    const paper = saved({ title: "Work", authors: ["Lee, Bea", "others"], publication_date: "2020" });
    expect(citeAll([paper], "apa")).toEqual(["(Lee et al., 2020)"]);
    expect(citeAll([paper], "mla")).toEqual(["(Lee et al.)"]);
  });
});
