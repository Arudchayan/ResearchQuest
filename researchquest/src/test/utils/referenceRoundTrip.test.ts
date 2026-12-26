import { describe, expect, it } from "vitest";
import oracle from "../fixtures/citations.json";
import { MORE_AUTHORS } from "../../utils/authorName";
import { convertPapersToBibTeX } from "../../utils/bibtexWriter";
import { parseBibTeX } from "../../utils/bibtexParser";
import { convertPapersToRIS } from "../../utils/paperBibliography";
import { parseRIS } from "../../utils/risParser";
import type { Paper, PaperDraft } from "../../types/database";

const FORMATS = [
  { source: "bibtex", write: convertPapersToBibTeX, read: parseBibTeX },
  { source: "ris", write: convertPapersToRIS, read: parseRIS },
];

const saved = (draft: PaperDraft, i: number): Paper => ({
  ...draft,
  id: `0b6f7a52-1111-4222-8333-${String(i).padStart(12, "0")}`,
  user_id: "u",
  status: "To Read",
  created_at: "2024-01-01",
  updated_at: "2024-01-01",
});

/** The corpus as an import stores it: canonical author spellings and a type. */
const corpus = oracle.works.map((work, i): PaperDraft => ({
  work_type: "journal-article",
  ...work.paper,
  authors: ("stored" in work && work.stored) || work.paper.authors,
  citation_key: `key${i}`,
}));

const bits =
  `a Bc DNA é ß \\ { } ~ ^ $ % & # _ -- - ' '' \` \`\` " < | > = , and ? ! . : / ( ) [ ] * ’ “ ” … α 漢字 5 @article{x, \\alpha \\' TI\u00a0- %20`.split(" ");

/** The same strings every run. */
function* strings() {
  let seed = 7;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (;;) {
    const parts = Array.from({ length: 1 + next(9) }, () => bits[next(bits.length)]! + (next(3) ? "" : " "));
    yield parts.join("").replace(/\s+/g, " ").trim() || "x";
  }
}

describe.each(FORMATS)("export and import again: $source", ({ source, write, read }) => {
  const again = (drafts: PaperDraft[]) => read(write(drafts.map(saved)));

  it("returns every real and awkward work of the corpus unchanged", () => {
    const { entries, warnings } = again(corpus);
    expect(entries.map((entry) => entry.draft)).toEqual(
      corpus.map((draft) => ({ ...draft, captured_from: source })),
    );
    expect(entries.filter((entry) => entry.notes)).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it("returns text with any mix of special characters unchanged", () => {
    const text = strings();
    const take = () => text.next().value as string;
    const drafts = Array.from({ length: 400 }, (_, i): PaperDraft => ({
      title: take(),
      authors: [],
      work_type: "journal-article",
      venue: take(),
      publisher: take(),
      abstract: `${take()}\n\n${take()}`,
      citation_key: `key${i}`,
      captured_from: source,
    }));
    expect(again(drafts).entries.map((entry) => entry.draft)).toEqual(drafts);
  });

  it("keeps saying that an author list is incomplete", () => {
    const [entry] = again([{ title: "T", authors: ["Ada Fixture", MORE_AUTHORS] }]).entries;
    expect(entry!.draft.authors).toEqual(["Ada Fixture", MORE_AUTHORS]);
    expect(entry!.notes).toEqual(["The file names only some of the authors. The list ends in “et al.”."]);
  });
});
