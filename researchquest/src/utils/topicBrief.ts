import type { Note, Paper, TopicWithCounts } from "../types/database";
import { citationText } from "./citation";
import { normalizeDoi } from "./paperUtils";
import { deriveTitleFromMarkdown } from "./text";

export function topicBriefNoteTitle(note: Note, includeBody = true): string {
  const title = note.title?.trim();
  if (!title) return "Untitled note";
  // An originally untitled note persists its first body line as the title.
  // With bodies excluded, that line must not leak through the heading.
  if (!includeBody && title === deriveTitleFromMarkdown(note.markdown_body ?? "")) {
    return "Untitled note";
  }
  return title;
}

function encodeDoiSegment(segment: string): string {
  // Stored DOIs may already be percent-encoded; decode first so "%2F" is not "%252F".
  try {
    return encodeURIComponent(decodeURIComponent(segment));
  } catch {
    return encodeURIComponent(segment);
  }
}

// Treat metadata as text. Note bodies are intentionally preserved as Markdown.
const htmlEscapes: Record<string, string> = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
};

function markdownText(value: string): string {
  // Escape Markdown first: escaping afterwards would break the "#" in "&#39;".
  return value.replace(/\s+/g, " ").trim()
    .replace(/[\\`*_{}[\]()#+!|~]/g, "\\$&")
    .replace(/[&<>"']/g, (char) => htmlEscapes[char] ?? char);
}

function sourceLink(paper: Paper): string | null {
  const doi = normalizeDoi(paper.doi ?? "");
  try {
    if (/^10\.\d{4,9}\/\S+$/i.test(doi)) {
      return "https://doi.org/" + doi.split("/").map(encodeDoiSegment).join("/");
    }
    const url = new URL(paper.source_url ?? "");
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) {
      return url.href.replace(/[<>]/g, (char) => encodeURIComponent(char));
    }
  } catch {
    // A citation without a usable public URL is still useful.
  }
  return null;
}

export function buildTopicBrief(
  topic: Pick<TopicWithCounts, "name" | "description">,
  notes: readonly Note[],
  papers: readonly Paper[],
  selection: {
    noteIds: ReadonlySet<string>;
    paperIds: ReadonlySet<string>;
    includeNoteBodies: boolean;
  },
): string {
  const lines = [`# ${markdownText(topic.name)}`];
  if (topic.description?.trim()) lines.push(markdownText(topic.description));
  const includedNotes = notes.filter((note) => selection.noteIds.has(note.id));
  const includedPapers = papers.filter((paper) => selection.paperIds.has(paper.id));
  if (includedNotes.length) {
    lines.push("## Notes");
    for (const note of includedNotes) {
      lines.push(`### ${markdownText(topicBriefNoteTitle(note, selection.includeNoteBodies))}`);
      if (selection.includeNoteBodies && note.markdown_body.trim()) {
        lines.push(note.markdown_body);
      }
    }
  }
  if (includedPapers.length) {
    lines.push("## References");
    lines.push(includedPapers.map((paper) => {
      const citation = markdownText(citationText({ ...paper, doi: "", source_url: null }, "apa"));
      const url = sourceLink(paper);
      return `- ${citation}${url ? ` <${url}>` : ""}`;
    }).join("\n"));
  }
  return lines.join("\n\n") + "\n";
}
