import { describe, expect, it } from "vitest";
import oracle from "../fixtures/citations.json";
import { scannedText } from "../helpers/scannedText";
import { parseAuthorName, type AuthorName } from "../../utils/authorName";
import {
  citationRuns,
  citationText,
  compareForList,
  type CitationStyle,
} from "../../utils/citation";
import { convertPapersToReferences } from "../../utils/paperBibliography";
import type { Paper, PaperDraft } from "../../types/database";

const STYLES: CitationStyle[] = ["apa", "mla", "chicago", "harvard"];

const saved = (draft: object, id = "p"): Paper => ({
  id,
  user_id: "u",
  status: "To Read",
  created_at: "2024-01-01",
  updated_at: "2024-01-01",
  ...(draft as PaperDraft),
});

const html = (paper: Paper, style: CitationStyle) =>
  citationRuns(paper, style)
    .map(({ text, italic }) => (italic ? `<i>${text}</i>` : text))
    .join("");

type Work = (typeof oracle.works)[number] & {
  ours?: Partial<Record<CitationStyle, { text: string; reason: string }>>;
};
const works = oracle.works as Work[];

describe("citations against the official CSL styles", () => {
  it.each(STYLES)("prints every work of the fixture in %s", (style) => {
    const ours = works.map(({ paper }) => html(saved(paper), style));
    expect(ours).toEqual(works.map((work) => work.ours?.[style]?.text ?? work.csl[style]));
  });

  it("differs only where the fixture gives a reason", () => {
    const reasons = Object.keys(oracle.about.reasons);
    for (const work of works) {
      for (const [style, { text, reason }] of Object.entries(work.ours ?? {})) {
        expect(reasons).toEqual(expect.arrayContaining(reason.split(" ")));
        expect(text).not.toBe(work.csl[style as CitationStyle]);
      }
    }
  });

  it("reads each author as the name it means", () => {
    const csl = ({ literal, family, given, particle, suffix }: AuthorName) =>
      literal
        ? { literal: family }
        : {
            family,
            ...(given && { given }),
            ...(particle && { "non-dropping-particle": particle }),
            ...(suffix && { suffix }),
          };
    for (const { paper, names } of works) {
      // A single word is the same name whether it is a person's or not.
      const whole = (name: object) =>
        Object.keys(name).length === 1 ? Object.values(name) : name;
      expect(paper.authors.map((author) => whole(csl(parseAuthorName(author))))).toEqual(
        names.map(whole),
      );
    }
  });

  it.each(STYLES)("orders lists as %s does, whatever order the papers come in", (style) => {
    for (const [papers, order] of [
      [works.slice(0, oracle.order[style].length).map((work) => work.paper), oracle.order[style]],
      [oracle.list.papers, oracle.list.order[style]],
    ] as const) {
      const rows = papers.map((paper, i) => saved(paper, String(i)));
      const ids = (list: Paper[]) => [...list].sort(compareForList(style)).map((row) => Number(row.id));
      expect(ids(rows)).toEqual(order);
      expect(ids([...rows].reverse())).toEqual(order);
    }
  });

  it.each(["apa", "harvard"] as const)("tells works of one author and year apart in %s", (style) => {
    const list = convertPapersToReferences(oracle.list.papers.map((paper, i) => saved(paper, String(i))), style);
    expect(list.split("\n\n").slice(1).map((line) => line.trim())).toEqual(
      oracle.list[style].map((line, i) =>
        (oracle.list.ours.find((ours) => ours.style === style && ours.at === i)?.text ?? line).replace(/<\/?i>/g, "*"),
      ),
    );
  });
});

describe("quotation marks and apostrophes", () => {
  const titled = (title: string) =>
    saved({ title, authors: [], work_type: "journal-article", venue: "Pop", volume: "9", publication_date: "2003" });

  it.each([
    ["After '68: rock 'n' roll and the '90s", "After ’68: Rock ’n’ Roll and the ’90s"],
    ["'Tis the season for the authors' 5' ends", "’Tis the Season for the Authors’ 5’ Ends"],
    ["The physics of 't Hooft and 'em all", "The Physics of ’t Hooft and ’Em All"],
    ["The end of 'history'", "The End of ‘History.’"],
    ["The heart of the lovers’", "The Heart of the Lovers’."],
    ["The \"last\" word of 'the '90s'", "The ‘Last’ Word of ‘the ’90s.’"],
  ])("prints %s", (title, printed) => {
    const quoted = /[.]’?$/.test(printed) ? printed : `${printed}.`;
    expect(citationText(titled(title), "mla")).toBe(`“${quoted}” Pop, vol. 9, 2003.`);
  });

  it("uses the other marks in Harvard", () => {
    expect(citationText(titled('After \'68: the "end" of rock \'n\' roll'), "harvard")).toBe(
      "Pop (2003) ‘After ’68: the “end” of rock ’n’ roll’, 9.",
    );
  });

  it("reads a long title in time that grows with its length", () => {
    const scan = (n: number) => scannedText(() => citationText(titled("'a \"b ".repeat(n)), "mla"));
    expect(scan(2_000)).toBeLessThan(scan(1_000) * 2.5);
  });
});

describe("initials", () => {
  const by = (author: string) => citationText(saved({ title: "Work", authors: [author], work_type: "book" }), "apa");

  it.each([
    ["Smith, JA", "Smith, J. A."],
    ["Smith, JRR", "Smith, J. R. R."],
    ["Smith, ANN", "Smith, A."],
    ["SMITH, ANN", "SMITH, A."],
    ["WANG, LI", "WANG, L."],
    ["Smith, J.R.R.", "Smith, J. R. R."],
    ["Smith, Jean-Paul R.", "Smith, J.-P. R."],
  ])("reads %s as %s", (author, printed) => {
    expect(by(author)).toBe(`${printed} (n.d.). Work.`);
  });
});

describe("page ranges", () => {
  it.each([
    ["S1-S12", "S1–S12", "S1–12"],
    ["100-104", "100–104", "100–04"],
    ["1003--1015", "1003–1015", "1003–15"],
  ])("prints %s", (pages, full, short) => {
    const work = saved({ title: "Work", authors: [], work_type: "journal-article", venue: "Pop", volume: "9", pages });
    expect(citationText(work, "apa")).toBe(`Work. (n.d.). Pop, 9, ${full}.`);
    expect(citationText(work, "mla")).toBe(`“Work.” Pop, vol. 9, pp. ${short}.`);
  });
});

describe("what no CSL item can say", () => {
  const paper = (authors: string[]) =>
    saved({ title: "Work", authors, publication_date: "2020", work_type: "book", publisher: "Press" });

  it("ends a list the source cut short in et al.", () => {
    const cut = paper(["Ada Fixture", "Bo Sample", "others"]);
    expect(citationText(cut, "apa")).toBe("Fixture, A., Sample, B., et al. (2020). Work. Press.");
    expect(citationText(cut, "mla")).toBe("Fixture, Ada, et al. Work. Press, 2020.");
    expect(citationText(cut, "chicago")).toBe("Fixture, Ada, Bo Sample, et al. Work. Press, 2020.");
    expect(html(cut, "harvard")).toBe("Fixture, A. <i>et al.</i> (2020) <i>Work</i>. Press.");
  });

  it("never prints “undefined”, an empty field or doubled punctuation", () => {
    const optional = {
      authors: ["Ada Fixture"], publication_date: "2020-05-22", venue: "Venue", publisher: "Press",
      volume: "4", issue: "2", pages: "1-9", doi: "10.1234/x", source_url: "https://example.org/x",
    };
    const names = Object.keys(optional) as (keyof typeof optional)[];
    const types = ["journal-article", "proceedings-article", "book-chapter", "book", "preprint", "dissertation", "report", "other"];
    for (const work_type of types) {
      for (let mask = 0; mask < 2 ** names.length; mask++) {
        const some = Object.fromEntries(names.filter((_, i) => mask & (1 << i)).map((name) => [name, optional[name]]));
        const work = saved({ title: "Is it?", authors: [], ...some, work_type });
        for (const style of STYLES) {
          const text = citationText(work, style);
          expect(text).toContain("Is it?");
          if (/undefined|null|\(\)|\[\]|^[\s,.]|\s[,.]|,[,.]|\?\.|(?<!et al|n\.d)\.[.,]| {2}/.test(text)) {
            throw new Error(`${style}, ${work_type}, ${JSON.stringify(some)}: ${text}`);
          }
        }
      }
    }
  });
});
