import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { describe, expect, it } from "vitest";
import { evidenceOf } from "../../lib/ideaEvidence";
import { buildIdeaDraft } from "../../utils/ideaDraft";
import { remarkGfmParse } from "../../utils/remarkGfmParse";
import type { CitationStyle } from "../../utils/citation";
import type { Idea, IdeaEvidenceAnnotation, Note, Paper } from "../../types/database";

const stamps = { user_id: "u", created_at: "2026-01-01", updated_at: "2026-01-01" };
const paper = (id: string, fields: Partial<Paper> = {}): Paper => ({
  id, title: `The study of ${id}`, authors: ["Lee, Bea"], status: "Read", venue: "Journal", publication_date: "2020", ...stamps, ...fields,
});
const note = (id: string, title: string): Note => ({ id, title, markdown_body: "", tags: [], ...stamps });

/** An idea with evidence, given as source id and what is recorded; ids of notes start with "n". */
function idea(evidence: Record<string, IdeaEvidenceAnnotation> = {}, fields: Partial<Idea> = {}): Idea {
  const ids = Object.keys(evidence);
  return {
    id: "idea", title: "Rest helps memory", stage: "Seed", ...stamps,
    linked_note_ids: ids.filter((id) => id.startsWith("n")), linked_paper_ids: ids.filter((id) => !id.startsWith("n")),
    evidence_annotations: evidence, ...fields,
  };
}
const draft = (of: Idea, papers: Paper[] = [], notes: Note[] = [], style: CitationStyle = "apa") =>
  buildIdeaDraft(of, { papers, notes }, style).markdown_body;
/** The text under a heading, up to the next one. */
const section = (body: string, heading: string) =>
  body.split(/^## /m).find((part) => part.startsWith(`${heading}\n`))?.slice(heading.length).trim();
const html = (body: string) => renderToStaticMarkup(<ReactMarkdown remarkPlugins={[remarkGfmParse]}>{body}</ReactMarkdown>);

describe("a draft from the evidence of an idea", () => {
  it("states the idea and says plainly what is missing when nothing is recorded", () => {
    expect(buildIdeaDraft(idea(), { papers: [paper("p")], notes: [] }, "apa")).toEqual({
      title: "Rest helps memory",
      linked_entity_ids: ["idea"],
      markdown_body: [
        "# Rest helps memory", "",
        "## The case for", "", "No evidence for this idea has been recorded yet.", "",
        "## The case against", "", "No evidence against this idea has been recorded yet.", "",
        "## What would change my mind", "", "No criteria have been recorded yet.", "",
      ].join("\n"),
    });
  });

  it("writes both sides from the user's reasons, quotations and places, with the references they cite", () => {
    const of = idea({
      a: { stance: "supports", rationale: "Recall improved after a rest.", locator: "p. 4" },
      b: { stance: "challenges", rationale: "No effect in older adults", locator: "section 3", quote: "We found no difference." },
    }, {
      description: "A rest *after* learning.",
      success_criteria: "Two independent replications", falsification_criteria: "No effect in a larger sample",
    });
    const built = buildIdeaDraft(of, { papers: [paper("a"), paper("b", { authors: ["Roe, Ray"], publication_date: "2021" }), paper("unused")], notes: [] }, "apa");
    expect(built.linked_entity_ids).toEqual(["idea", "a", "b"]);
    expect(built.markdown_body).toBe(`# Rest helps memory

A rest *after* learning.

## The case for

Recall improved after a rest (Lee, 2020, p. 4).

## The case against

No effect in older adults (Roe, 2021).

> We found no difference. (Roe, 2021, Section 3)

## What would change my mind

- Success criterion: Two independent replications
- Falsification criterion: No effect in a larger sample

## References

Lee, B. (2020). The study of a. *Journal*.

Roe, R. (2021). The study of b. *Journal*.
`);
  });

  it.each([
    ["supports", "The case for", "The case against", "No evidence against this idea has been recorded yet."],
    ["challenges", "The case against", "The case for", "No evidence for this idea has been recorded yet."],
  ] as const)("does not hide that a side is empty when every source %s", (stance, filled, empty, line) => {
    const papers = Array.from({ length: 12 }, (_, i) => paper(`p${i}`, { authors: [`Author${String.fromCharCode(65 + i)}, X`] }));
    const body = draft(idea(Object.fromEntries(papers.map(({ id }) => [id, { stance, rationale: `Reason ${id}` }]))), papers);
    expect(section(body, empty)).toBe(line);
    expect(section(body, filled)!.split("\n\n")).toEqual(papers.map(({ id }, i) => `Reason ${id} (Author${String.fromCharCode(65 + i)}, 2020).`));
    expect(section(body, "References")!.split("\n\n")).toHaveLength(12);
  });

  it("lists sources without a judgement as such, and on neither side", () => {
    const of = idea({ p: { rationale: "Tests something else", locator: "p. 2", quote: "Two\nlines" }, q: {}, n: {} });
    const body = draft(of, [paper("p"), paper("q", { authors: ["Roe, Ray"], title: "eLife and *rest*" })], [note("n", "Seminar")]);
    expect(section(body, "The case for")).toBe("No evidence for this idea has been recorded yet.");
    expect(section(body, "What would change my mind")).toBe([
      "No criteria have been recorded yet.", "", "Not yet judged:", "",
      "- The study of p (Lee, 2020, p. 2): Tests something else", "", "  > Two", "  > lines",
      "- eLife and \\*rest\\* (Roe, 2020)",
      "- [Seminar](/notes/n)",
    ].join("\n"));
    expect(section(body, "References")!.split("\n\n")).toHaveLength(2);
  });

  it("cites the user's own note by a link, and keeps it out of the references", () => {
    const body = draft(idea({ n: { stance: "supports", rationale: "Seen twice", locator: "end" } }), [], [note("n", "Lab [diary]")]);
    expect(section(body, "The case for")).toBe("Seen twice (note: [Lab \\[diary\\]](/notes/n), end).");
    expect(body).not.toContain("## References");
  });

  it("matches the letters in the text to those in the list, for one author and year and for no date", () => {
    const of = idea({ z: { stance: "supports", rationale: "First" }, a: { stance: "challenges", rationale: "Second" }, u: { stance: "supports", rationale: "Third" } });
    const body = draft(of, [paper("z"), paper("a"), paper("u", { publication_date: "" })]);
    expect(section(body, "The case for")).toBe("First (Lee, 2020b).\n\nThird (Lee, n.d.).");
    expect(section(body, "The case against")).toBe("Second (Lee, 2020a).");
    expect(section(body, "References")).toBe(
      "Lee, B. (n.d.). The study of u. *Journal*.\n\nLee, B. (2020a). The study of a. *Journal*.\n\nLee, B. (2020b). The study of z. *Journal*.");
  });

  it("keeps the reason of a source that cannot be found, and says that it is missing", () => {
    const of = idea({ gone: { stance: "challenges", rationale: "It failed", locator: "p. 9" }, ngone: { stance: "supports" }, lost: {} });
    const body = draft(of);
    expect(section(body, "The case against")).toBe("It failed (paper not found in your library, p. 9).");
    expect(section(body, "The case for")).toBe("[No reason recorded] (note not found in your library).");
    expect(section(body, "What would change my mind")).toMatch(/\n- Paper not found in your library$/);
    expect(buildIdeaDraft(of, { papers: [], notes: [] }, "apa").linked_entity_ids).toEqual(["idea"]);
  });

  it("cites in numbered notes in Chicago, clear of the notes in the description", () => {
    const of = idea({
      a: { stance: "supports", rationale: "Recall improved", locator: "p. 4", quote: "It rose." },
      n: { stance: "challenges", rationale: "Did it?" }, gone: { stance: "challenges", rationale: "It failed." },
    }, { description: "Known since 1900.[^1]\n\n[^1]: Old." });
    const body = draft(of, [paper("a", { title: "The study of rest" })], [note("n", "Seminar")], "chicago");
    expect(section(body, "The case for")).toBe("Recall improved.[^2]\n\n> It rose.[^3]");
    expect(section(body, "The case against")).toBe("It failed.[^4]\n\nDid it?[^5]");
    expect(body.trimEnd().split("\n").slice(-4)).toEqual([
      "[^2]: Lee, “The Study of Rest.”", "[^3]: Lee, “The Study of Rest,” 4.",
      "[^4]: Paper not found in your library.", "[^5]: Note: [Seminar](/notes/n).",
    ]);
    expect(html(body).match(/data-footnote-ref/g)).toHaveLength(5);
  });

  it("follows the chosen style in the text and in the list", () => {
    const of = idea({ a: { stance: "supports", rationale: "Recall improved", locator: "pp. 4-6" } });
    expect(section(draft(of, [paper("a")], [], "mla"), "The case for")).toBe("Recall improved (Lee 4–6).");
    expect(section(draft(of, [paper("a")], [], "harvard"), "References")).toBe("Lee, B. (2020) ‘The study of a’, *Journal*.");
  });

  it.each([
    ["Is it so?", "Is it so? (Lee, 2020)"],
    ["It rose, fell, etc.", "It rose, fell, etc. (Lee, 2020)."],
    ["So it goes...", "So it goes... (Lee, 2020)"],
  ])("ends the reason %j well", (rationale, sentence) => {
    expect(section(draft(idea({ a: { stance: "supports", rationale } }), [paper("a")]), "The case for")).toBe(sentence);
  });

  it.each([
    "# not a heading", "1. not a list", "- not a list either", "> not a quotation", "p < 0.05 and *N* = 12 [sic] `x` <b>", "---", "~~~",
  ])("prints %j as the user wrote it", (text) => {
    const page = html(draft(idea({ a: { stance: "supports", rationale: text, quote: text } }), [paper("a")]));
    const escaped = text.replace(/</g, "&lt;").replace(/>/g, "&gt;");
    expect(page).toContain(`<p>${escaped} (Lee, 2020).</p>`);
    expect(page).toContain(`<blockquote>\n<p>${escaped} (Lee, 2020)</p>\n</blockquote>`);
  });

  it("cites every reference and lists every citation", () => {
    const papers = ["a", "b", "c", "d"].map((id, i) => paper(id, { publication_date: String(2015 + i) }));
    const of = idea({ a: { stance: "supports" }, b: { stance: "challenges" }, c: {}, d: { stance: "supports", quote: "Q" } });
    const [text, list] = draft(of, papers).split("## References");
    const years = (part: string) => [...new Set(part.match(/\b20\d\d\b/g))].sort();
    expect(years(text!)).toEqual(years(list!));
    expect(years(list!)).toHaveLength(evidenceOf(of).length);
  });
});
