import { describe, expect, it } from "vitest";
import { scannedText } from "../helpers/scannedText";
import { parseBibTeX } from "../../utils/bibtexParser";

const parse = (input: string) => parseBibTeX(input).entries;
/** The draft of the first entry of a file. */
const draft = (input: string) => parse(input)[0]!.draft;
const notes = (input: string) => parse(input)[0]!.notes ?? [];

describe("parseBibTeX", () => {
  it("reads an article into a draft", () => {
    const [entry] = parse(`
@article{key1,
  title = {Sample Title},
  author = {Smith, John and Doe, Jane},
  year = {2023},
  journal = {Journal of Testing},
  volume = 10, number = {3}, pages = {1--9},
  url = {https://example.com},
  abstract = {Contact test@example.com for
    more.

    Second paragraph.},
  doi = {10.1234/5678}
}`);
    expect(entry).toEqual({
      id: "key1",
      draft: {
        title: "Sample Title",
        authors: ["John Smith", "Jane Doe"],
        publication_date: "2023",
        venue: "Journal of Testing",
        volume: "10",
        issue: "3",
        pages: "1-9",
        source_url: "https://example.com",
        abstract: "Contact test@example.com for more.\n\nSecond paragraph.",
        doi: "10.1234/5678",
        work_type: "journal-article",
        citation_key: "key1",
        captured_from: "bibtex",
      },
    });
  });

  it("reads several entries, however they are spaced and delimited", () => {
    const { entries } = parseBibTeX(`
% Encoding: UTF-8. Written by someone@example (at work).
@article{one,title={Title 1}}@book{two, title = "Title {"}2{"}" }
@Article(three, title = {Title 3} year = 2020)
@comment{ @article{ignored, title={x}} }
@preamble{"\\newcommand{\\x}{y}"}
@misc{four}`);
    expect(entries.map((entry) => [entry.id, entry.draft.title, entry.draft.publication_date])).toEqual([
      ["one", "Title 1", undefined],
      ["two", 'Title "2"', undefined],
      ["three", "Title 3", "2020"],
      ["four", "", undefined],
    ]);
  });

  it("finds nothing in empty or unrelated text", () => {
    for (const input of ["", "   ", "not a bibtex file", "mail me@example.com"]) expect(parse(input)).toEqual([]);
  });

  it("survives field names that mean something to JavaScript", () => {
    const [entry] = parse("@constructor{k, __proto__ = {x}, constructor = {y}, prototype = {z}, title = {Safe}}");
    expect(entry!.draft).toMatchObject({ title: "Safe", work_type: "other" });
    expect(entry!.notes).toContain("Not imported: __proto__, constructor, prototype.");
  });
});

describe("TeX", () => {
  const title = (tex: string) => draft(`@article{k, title = {${tex}}}`).title;

  it.each([
    [String.raw`{\'E}t\'{e} {\`a} la c\^ote`, "Été à la côte"],
    [String.raw`G{\"{o}}del, \"Ozg\"ur, na{\"\i}ve, \"{\i}`, "Gödel, Özgür, naïve, ï"],
    [String.raw`Erd\H{o}s, \v{S}koda, Dvo{\v r}\'ak, \.Istanbul, \c{C}a, \k{e}`, "Erdős, Škoda, Dvořák, İstanbul, Ça, ę"],
    [String.raw`\L{}\'od\'z, \O rsted, stra{\ss}e, \aa ngstr\"om, {\AE}on, \th{}orn`, "Łódź, Ørsted, straße, ångström, Æon, þorn"],
    [String.raw`Nguy{\~{\^e}}n, \r{u}, \d{s}, \u{g}, \={a}`, "Nguyễn, ů, ṣ, ğ, ā"],
    ["1--2 --- ``quoted'' `one' it's", "1–2 — “quoted” ‘one’ it's"],
    [String.raw`R\&D 5\% \$5 \#1 a\_b \{x\} a~b`, "R&D 5% $5 #1 a_b {x} a b"],
    [String.raw`\emph{Homo} {\em sapiens} \textsc{dna} \href{https://x.org}{link}`, "Homo sapiens dna link"],
    [String.raw`$\alpha$-Synuclein, H$_2$O, $10^{-3}$, $n^{5/2}$, 19\textsuperscript{th}`, "α-Synuclein, H₂O, 10⁻³, n^{5/2}, 19th"],
    [String.raw`$x \leq \infty$ costs $5 and $10`, "x ≤∞ costs $5 and $10"],
    [String.raw`{{Case}} {P}reserved {{\em {Deep} {Nets}}}`, "Case Preserved Deep Nets"],
    [String.raw`A\\B\ C\,D\-E`, "A B C DE"],
  ])("decodes %s", (tex, text) => {
    expect(title(tex)).toBe(text);
  });

  it("reads the escapes older exports of this app wrote", () => {
    expect(title(String.raw`n\^\{5/2\} \~x`)).toBe("n^{5/2} x\u0303");
  });

  it("keeps and reports a command it does not know", () => {
    const input = String.raw`@article{k, title = {A \mystery{thing}}}`;
    expect(draft(input).title).toBe(String.raw`A \mysterything`);
    expect(notes(input)).toEqual([String.raw`Left as written, because the command is not known: \mystery.`]);
  });

  it("does not decode addresses, except for escapes that do not belong there", () => {
    const entry = draft(String.raw`@misc{k, title = {T}, doi = {10.1000/A\_b_c}, url = {http://x.org/~a\_b%20c--d}}`);
    expect(entry).toMatchObject({ doi: "10.1000/a_b_c", source_url: "http://x.org/~a_b%20c--d" });
  });

  it("does not run out of stack on absurd nesting", () => {
    const deep = `${"{\\'".repeat(50_000)}e${"}".repeat(50_000)}`;
    expect(() => parse(`@article{k, title = {${deep}}}`)).not.toThrow();
  });
});

describe("abbreviations", () => {
  it("joins pieces and resolves macros, wherever and in whichever case they are defined", () => {
    const entry = draft(`
@article{k, title = "One " # {Two}, journal = JACM # " and Friends", month = "10~" # jan, year = theyear}
@string{jacm = "Journal of the {ACM}"}
@string(theyear = 1999)`);
    expect(entry).toMatchObject({
      title: "One Two",
      venue: "Journal of the ACM and Friends",
      publication_date: "1999-01-10",
    });
  });

  it("keeps and reports an abbreviation the file does not define", () => {
    const input = "@article{k, title = {T}, journal = jacm}";
    expect(draft(input).venue).toBe("jacm");
    expect(notes(input)).toEqual(["The journal is the abbreviation “jacm”, which this file does not define."]);
  });
});

describe("dates", () => {
  const date = (fields: string) => draft(`@article{k, title = {T}, ${fields}}`).publication_date;

  it.each([
    ["year = {2023}", "2023"],
    ["year = {  2020  }", "2020"],
    ["year = 2020, month = may", "2020-05"],
    ["year = 2020, month = {May}, day = 7", "2020-05-07"],
    ["year = 2020, month = 11", "2020-11"],
    ["date = {2020-05-22}, year = 1990", "2020-05-22"],
    ["date = {2020-05/2020-07}", "2020-05"],
  ])("reads %s", (fields, expected) => {
    expect(date(fields)).toBe(expected);
  });

  it.each(["c. 1850", "May 2023", "in press"])("leaves out the year %s and says so", (year) => {
    const input = `@article{k, title = {T}, year = {${year}}}`;
    expect(draft(input).publication_date).toBeUndefined();
    expect(notes(input)).toEqual([`The date “${year}” does not start with a four-digit year and is left out.`]);
  });

  it.each([
    ["year = {2023a}", "2023", "Of the date “2023a” only 2023 is kept."],
    ["year = {2021-2022}", "2021", "Of the date “2021-2022” only 2021 is kept."],
    ["date = {2020-05/2020-07}", "2020-05", "Of the date “2020-05/2020-07” only 2020-05 is kept."],
    ["date = {2020-13-45}", "2020", "Of the date “2020-13-45” only 2020 is kept."],
    ["date = {2021-02-29}", "2021-02", "Of the date “2021-02-29” only 2021-02 is kept."],
    ["year = 2021, month = feb, day = 31", "2021-02", "The day “31” is left out."],
    ["year = 2021, month = {Spring}", "2021", "The month “spring” is left out."],
    ["year = 2021, month = {Nov/Dec}", "2021-11", "Of the months “nov/dec” only the first is kept."],
    ["date = {2020-05-22}, year = 1990, month = jan", "2020-05-22", "Not imported: year, month."],
  ])("keeps the possible part of %s and says so", (fields, kept, note) => {
    const input = `@article{k, title = {T}, ${fields}}`;
    expect(draft(input).publication_date).toBe(kept);
    expect(notes(input)).toEqual([note]);
  });

  it("does not report a year or month that only repeats the date", () => {
    expect(notes("@article{k, title = {T}, date = {2020-05-22}, year = 2020, month = may}")).toEqual([]);
  });
});

describe("authors", () => {
  const authors = (value: string) => draft(`@article{k, author = {${value}}}`).authors;

  it.each([
    ["LeCun, Yann and Yoshua Bengio", ["Yann LeCun", "Yoshua Bengio"]],
    ["O'Neil, T. AND {Corporate and Partners}", ["T. O'Neil", "{Corporate and Partners}"]],
    ["{{a and b}} and C", ["{a and b}", "C"]],
    ["{IEEE, Inc.} and Fish-and-Chips", ["{IEEE, Inc.}", "Fish-and-Chips"]],
    [String.raw`G{\"{o}}del, Kurt and {van der Berg}, Ludwig`, ["Kurt Gödel", "Ludwig van der Berg"]],
    [String.raw`Gabriel {Garc{\'\i}a M{\'a}rquez}`, ["García Márquez, Gabriel"]],
    ["Van der Waal, J.", ["Van der Waal, J."]],
    ["King, Jr., Martin Luther and Martin Luther King, Jr.", ["King, Jr., Martin Luther", "King, Jr., Martin Luther"]],
    ["Plato and {Plato}", ["Plato", "Plato"]],
  ])("reads %s", (value, expected) => {
    expect(authors(value)).toEqual(expected);
  });

  it("keeps “and others” as a sign that the list is incomplete", () => {
    const input = "@article{k, title = {T}, author = {LeCun, Yann and others}}";
    expect(draft(input).authors).toEqual(["Yann LeCun", "others"]);
    expect(notes(input)).toEqual(["The file names only some of the authors. The list ends in “et al.”."]);
  });

  it("points out authors separated by commas", () => {
    const input = "@article{k, title = {T}, author = {Smith, J., Doe, K., Roe, L.}}";
    expect(draft(input).authors).toEqual(["Smith, J., Doe, K., Roe, L."]);
    expect(notes(input)).toEqual([
      "“Smith, J., Doe, K., Roe, L.” is kept as one name. BibTeX separates authors with “and”.",
    ]);
  });
});

describe("biblatex and other programs' habits", () => {
  it("reads biblatex names for fields", () => {
    const [entry] = parse(`@article{k, title = {T}, subtitle = {S}, journaltitle = {J}, date = {2008-11},
      eprint = {2005.11401v4}, eprinttype = {arxiv}, eprintclass = {cs.CL}, doi = {10.1234/x},
      url = {https://example.org}, urldate = {2020-01-01}, location = {Paris}, keywords = {a, b}}`);
    expect(entry!.draft).toMatchObject({
      title: "T: S",
      venue: "J",
      publication_date: "2008-11",
      doi: "10.1234/x",
      source_url: "https://example.org",
      access_links: [{ label: "arXiv", url: "https://arxiv.org/abs/2005.11401v4" }],
    });
    expect(entry!.notes).toEqual(["Not imported: arXiv category, access date, location, keywords."]);
  });

  it("finds publisher and type of theses and reports", () => {
    expect(draft("@phdthesis{k, title = {T}, school = {UC Irvine}}")).toMatchObject({
      work_type: "dissertation", publisher: "UC Irvine",
    });
    expect(draft("@techreport{k, title = {T}, institution = {NASA}, number = {TR-7}}")).toMatchObject({
      work_type: "report", publisher: "NASA", issue: "TR-7",
    });
    expect(notes("@mastersthesis{k, title = {T}}")).toEqual([
      "Type “mastersthesis” is saved as “Thesis or dissertation”.",
    ]);
  });

  it.each([
    ["Google Scholar", "@article{k, title={T}, journal={arXiv preprint arXiv:1706.03762}, year={2017}}"],
    ["DBLP", "@article{k, title={T}, journal={CoRR}, volume={abs/1706.03762}, year={2017}}"],
    ["arXiv", "@misc{k, title={T}, year={2017}, eprint={1706.03762}, archivePrefix={arXiv}}"],
    ["DataCite", "@misc{k, title={T}, year={2017}, doi={10.48550/ARXIV.1706.03762}}"],
  ])("recognises an arXiv paper from %s", (_, input) => {
    expect(draft(input)).toMatchObject({ work_type: "preprint", doi: "10.48550/arxiv.1706.03762" });
    expect(notes(input)).toEqual([]);
  });

  it("does not give a journal article the DOI of its preprint", () => {
    const entry = draft("@article{k, title={T}, journal={Nature}, eprint={1706.03762}, archiveprefix={arXiv}}");
    expect(entry.doi).toBeUndefined();
    expect(entry.source_url).toBe("https://arxiv.org/abs/1706.03762");
  });

  it("takes an address or a DOI from where it is", () => {
    expect(draft(String.raw`@misc{k, title={T}, howpublished={Available at \url{https://a.b/c_d}}}`).source_url).toBe(
      "https://a.b/c_d",
    );
    expect(draft("@article{k, title={T}, url={https://dx.doi.org/10.1234/ABC}}").doi).toBe("10.1234/abc");
  });

  it("fills a chapter in from the book it refers to", () => {
    const [entry] = parse(`@inproceedings{c, title={Child}, crossref={P}}
@proceedings{p, title={Proceedings of X}, year={2015}, publisher={Press}}`);
    expect(entry!.draft).toMatchObject({
      title: "Child", venue: "Proceedings of X", publication_date: "2015", publisher: "Press",
    });
  });

  it("says what it leaves out", () => {
    expect(
      notes("@article{k, title={T}, title={Other}, editor={E}, doi={not one}, url={javascript:alert(1)}, issn={}}"),
    ).toEqual([
      "“not one” is not a DOI and is left out.",
      "“javascript:alert(1)” is not a web address and is left out.",
      "Not imported: editor, second title.",
    ]);
  });
});

describe("what is not imported", () => {
  it.each([
    [
      "@book{k, title={T}, author={A B}, volume={2}, edition={2}, year={1999}, origdate={1999}, translator={A B}}",
      "Not imported: edition, origdate, translator.",
    ],
    [
      "@incollection{k, title={T}, booktitle={Book}, number={3}, chapter={3}, series={Book}, maintitle={T}}",
      "Not imported: chapter, series, maintitle.",
    ],
    ["@article{k, title={T}, journal={J}, pages={12}, numpages={12}}", "Not imported: numpages."],
  ])("lists a field by its name, whatever else has its value: %s", (input, note) => {
    expect(notes(input)).toEqual([note]);
  });

  it("does not list another name for the same thing", () => {
    expect(
      notes(`@article{k, title={T}, journal={Nature}, journaltitle={Nature}, number={3}, issue={3},
        doi={10.1234/x}, url={https://a.b/c}, bdsk-url-1={https://a.b/c}, bdsk-url-2={https://doi.org/10.1234/X}}`),
    ).toEqual([]);
  });
});

describe("HTML in fields", () => {
  it.each([
    ["Deep <i>Homo sapiens</i> genomics &amp; more", "Deep Homo sapiens genomics & more"],
    [String.raw`R\&amp;D {\&}amp;D and &lt;5 &#8211; H<sub>2</sub>O`, "R&D &D and <5 – H2O"],
    ["The <b> element, a < b and c > d", "The <b> element, a < b and c > d"],
  ])("reads %s", (title, text) => {
    expect(draft(`@article{k, title = {${title}}, journal = {${title}}}`)).toMatchObject({ title: text, venue: text });
  });
});

describe("large and hostile files", () => {
  const scan = (input: string) => scannedText(() => parseBibTeX(input)) / input.length;

  it.each<[string, (n: number) => string]>([
    ["entries on one line each", (n) => "@article{k, title={A title}, author={Doe, Jane}, year={2000}}\n".repeat(n)],
    ["entries on one line", (n) => "@a{k,t={x}}".repeat(n)],
    ["entries that are never closed", (n) => "@a{k, title={x\n".repeat(n)],
    ["braces without a partner", (n) => `@a{k, ${"{".repeat(n)}`],
    ["values without an end", (n) => `@a{k${",\nf = {x".repeat(n)}`],
    ["blank lines in a value", (n) => `@a{k, title={x${"\n ".repeat(n)}`],
    ["a long word outside the fields", (n) => `@a{k, ${"x".repeat(n)}}`],
    ["comments that are never closed", (n) => "@comment{".repeat(n)],
    ["spaces between authors", (n) => `@a{k, author={A${" ".repeat(n)}B}}`],
  ])("reads each character a limited number of times: %s", (_, build) => {
    expect(scan(build(2_000))).toBeLessThan(scan(build(250)) * 1.5 + 1);
  });

  it("stops abbreviations that grow without end", () => {
    const { entries, warnings } = parseBibTeX(`${"@string{a = a # a # a}\n".repeat(60)}@book{k, title = a}`);
    expect(entries[0]!.draft.title).toHaveLength(2_000);
    expect(warnings).toContain("The abbreviation “a” is too long and is cut.");
  });
});

describe("damaged files", () => {
  it("does not let an escaped brace close a value or the entry", () => {
    expect(draft("@article{k, title = {left \\} right}, year = {2020}}")).toMatchObject({
      title: "left } right", publication_date: "2020",
    });
  });

  it("recovers the fields around a value that is never closed", () => {
    const { entries } = parseBibTeX(`@article{broken, title = {Unclosed title,
  author = {Someone, Else},
  year = {2001}
}

@article{after, title = {Fine}}`);
    expect(entries.map((entry) => entry.id)).toEqual(["broken", "after"]);
    expect(entries[0]!.draft).toMatchObject({
      title: "Unclosed title", authors: ["Else Someone"], publication_date: "2001",
    });
    expect(entries[0]!.notes).toEqual(["The title is never closed. Check this entry against the file."]);
    expect(entries[1]!.notes).toBeUndefined();
  });

  it("reads an entry without its closing brace, and one without a key", () => {
    const { entries } = parseBibTeX("@book{open, title = {One}\n\n@book{title = {Two}}");
    expect(entries.map((entry) => entry.draft.title)).toEqual(["One", "Two"]);
    expect(entries[0]!.notes).toEqual(["The entry is never closed. Check it against the file."]);
    expect(entries[1]!.draft.citation_key).toBeUndefined();
  });

  it("warns about fields cut off by an early closing brace", () => {
    const { warnings } = parseBibTeX("@article{k, title = {T}},\n  year = {2020}\n}\n@book{b, title = {B}}");
    expect(warnings).toEqual(["Some fields stand after the closing brace of their entry and were not read."]);
  });
});

describe("repeated keys", () => {
  it("renames repeats, keeps the key as written, and says so once", () => {
    const { entries, warnings } = parseBibTeX(
      "@article{dup, title={1}} @article{dup, title={2}} @article{dup, title={3}} @article{DUP, title={4}}",
    );
    expect(entries.map((entry) => [entry.id, entry.originalId, entry.draft.citation_key])).toEqual([
      ["dup", undefined, "dup"],
      ["dup-2", "dup", "dup-2"],
      ["dup-3", "dup", "dup-3"],
      ["DUP", undefined, "DUP"],
    ]);
    expect(warnings).toEqual(["Keys used more than once: “dup”. Later entries get a number after the key."]);
  });
});
