/**
 * A first draft written from the evidence of an idea. It arranges what the
 * user recorded and adds citations and headings, never an argument: where a
 * side or a reason is missing, it says so.
 */
import type { Idea, Note, Paper } from "../types/database";
import { evidenceBySide, evidenceOf, type Evidence } from "../lib/ideaEvidence";
import { pathForView } from "../lib/softNavigation";
import type { CitationStyle } from "./citation";
import { citesInNotes, inTextCitations } from "./inTextCitation";
import { markdownLink } from "./markdownLink";
import { citationMarkdown, convertPapersToReferences, escapeMarkdown } from "./paperBibliography";
import { displayNoteTitle } from "./text";

export interface DraftSources {
  papers: readonly Paper[];
  notes: readonly Note[];
}

export type IdeaDraft = Required<Pick<Note, "title" | "markdown_body" | "linked_entity_ids">>;

/** Text from a plain field, kept as it reads: no line of it turns into a heading, a list or a quotation. */
const literal = (text: string) =>
  text.trim().split(/\r\n?|\n/)
    .map((line) => escapeMarkdown(line.trim())
      .replace(/^(?:[#>]|[+-](?=\s|$)|[-=~]{2})/, "\\$&")
      .replace(/^(\d+)(?=[.)](?:\s|$))/, "$1\\"))
    .join("\n");

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const quotation = (text: string, citation: string) =>
  `${literal(text)}${citation}`.split("\n").map((line) => `> ${line}`.trimEnd()).join("\n");

export function buildIdeaDraft(idea: Idea, { papers, notes }: DraftSources, style: CitationStyle): IdeaDraft {
  const evidence = evidenceOf(idea);
  const used = new Set(evidence.map(({ id }) => id));
  const cited = papers.filter(({ id }) => used.has(id));
  const paperOf = new Map(cited.map((paper) => [paper.id, paper]));
  const noteOf = new Map(notes.map((note) => [note.id, note]));
  const cite = inTextCitations(cited, style);
  const inNotes = citesInNotes(style);
  const description = idea.description?.trim() ?? "";
  const footnotes: string[] = [];

  /** A marker for a note at the end that says `text`. */
  function footnote(text: string): string {
    let label = footnotes.length + 1;
    // The description can have notes of its own.
    while (description.includes(`[^${label}]`) || footnotes.some((note) => note.startsWith(`[^${label}]`))) label += 1;
    footnotes.push(`[^${label}]: ${text}`);
    return `[^${label}]`;
  }

  /** Names a source that is not in the reference list: the user's note, or one that cannot be found. */
  function unlisted({ kind, id, locator }: Evidence): string {
    const note = kind === "note" ? noteOf.get(id) : undefined;
    const name = note ? markdownLink(displayNoteTitle(note), pathForView("notes", id)).markdown : `${kind} not found in your library`;
    return `${name}${locator ? `, ${literal(locator)}` : ""}`;
  }

  /** " (Smith, 2020, p. 4)", or the marker of a note. */
  function citation(source: Evidence, place = source.locator): string {
    const paper = paperOf.get(source.id);
    const text = paper ? citationMarkdown(cite(paper, place))
      : `${source.kind === "note" && noteOf.has(source.id) ? "note: " : ""}${unlisted({ ...source, locator: place })}`;
    if (inNotes) return footnote(paper ? text : `${capital(text)}.`);
    return paper ? ` ${text}` : ` (${text})`;
  }

  /** The user's reason as a sentence that ends in its citation. */
  function sentence(text: string, source: Evidence, place?: string): string {
    if (inNotes) return `${/[.?!…]["'”’)]*$/.test(text) ? text : `${text}.`}${citation(source, place)}`;
    if (/[?!…]["'”’)]*$|\.\.$/.test(text)) return `${text}${citation(source, place)}`;
    return `${text.replace(/(?<!\b(?:al|etc))\.$/, "")}${citation(source, place)}.`;
  }

  function entry(source: Evidence): string {
    const { rationale, quote, locator } = source;
    const reason = rationale ? literal(rationale) : quote ? "" : "[No reason recorded]";
    return [
      // The place belongs to the quotation when there is one.
      reason && sentence(reason, source, quote ? "" : locator),
      quote && quotation(quote, citation(source)),
    ].filter(Boolean).join("\n\n");
  }

  function unjudgedItem(source: Evidence): string {
    const paper = paperOf.get(source.id);
    const name = paper ? `${literal(paper.title.trim() || "Untitled")}${citation(source)}` : capital(unlisted(source));
    const reason = source.rationale ? `: ${literal(source.rationale)}` : "";
    const quote = source.quote ? `\n\n${quotation(source.quote, "").replace(/^/gm, "  ")}` : "";
    return `- ${name}${reason}${quote}`;
  }

  const { supports, challenges, unjudged } = evidenceBySide(idea);
  const side = (sources: Evidence[], word: "for" | "against") =>
    sources.map(entry).join("\n\n") || `No evidence ${word} this idea has been recorded yet.`;
  const criteria = [
    idea.success_criteria?.trim() && `- Success criterion: ${literal(idea.success_criteria)}`,
    idea.falsification_criteria?.trim() && `- Falsification criterion: ${literal(idea.falsification_criteria)}`,
  ].filter(Boolean).join("\n");

  const sections = [
    `# ${literal(idea.title)}`,
    description,
    "## The case for",
    side(supports, "for"),
    "## The case against",
    side(challenges, "against"),
    "## What would change my mind",
    criteria || "No criteria have been recorded yet.",
    // Until they are judged, these can still turn out either way.
    ...(unjudged.length > 0 ? ["Not yet judged:", unjudged.map(unjudgedItem).join("\n")] : []),
    convertPapersToReferences(cited, style).trimEnd(),
  ];
  // Written last: the sections above add the notes.
  const body = [...sections, footnotes.join("\n")].filter(Boolean).join("\n\n");
  return { title: idea.title, markdown_body: `${body}\n`, linked_entity_ids: [idea.id, ...paperOf.keys()] };
}
