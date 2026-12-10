import type { Note, Paper, TopicWithCounts } from "../types/database";
import { generateAPA } from "./citation";
import { normalizeDoi } from "./paperUtils";

export function topicBriefNoteTitle(note: Note): string {
  return note.title?.trim() || "Untitled note";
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
      return "https://doi.org/" + doi.split("/").map(encodeURIComponent).join("/");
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
      lines.push(`### ${markdownText(topicBriefNoteTitle(note))}`);
      if (selection.includeNoteBodies && note.markdown_body.trim()) {
        lines.push(note.markdown_body);
      }
    }
  }
  if (includedPapers.length) {
    lines.push("## References");
    lines.push(includedPapers.map((paper) => {
      const citation = markdownText(generateAPA({ ...paper, doi: "", source_url: null }));
      const url = sourceLink(paper);
      return `- ${citation}${url ? ` <${url}>` : ""}`;
    }).join("\n"));
  }
  return lines.join("\n\n") + "\n";
}
