import type { Idea, Note, Paper } from "../../types/database";
import { convertIdeasToMarkdown, downloadFile } from "../../utils/export";
import { listIdeaEvidence, type IdeaEvidenceRef } from "./ideaResearch";

// Linked titles and annotations are labels, not authored Markdown.
function label(value: string): string {
  return value.replace(/\s+/g, " ").trim().replace(/[\\\x60*_[\]<>#!]/g, "\\$&");
}

function formatEvidence(ref: IdeaEvidenceRef, note?: Note, paper?: Paper): string {
  const kind = ref.kind === "note" ? "Note" : "Paper";
  const title = note
    ? note.title?.trim() || "Untitled note"
    : paper ? paper.title?.trim() || "Untitled paper" : null;
  const { stance, rationale } = ref.annotation;
  const stanceLabel = stance === "supports" ? "Supports" : stance === "challenges" ? "Challenges" : "Unclassified";
  const details = [stanceLabel, rationale && label(rationale)].filter(Boolean);
  return [
    `- ${kind}: ${title ? label(title) : "Unavailable (removed or not loaded)"}`,
    title ? `  - Workspace record: /${ref.kind}s/${encodeURIComponent(ref.id)}` : `  - Linked ID: ${label(ref.id)}`,
    paper && formatPaperCitation(paper),
    `  - Evidence: ${details.join(" — ")}`,
  ].filter(Boolean).join("\n");
}

function formatPaperCitation(paper: Paper): string {
  const fields = [
    paper.authors?.map(label).join(", "),
    paper.publication_date && label(paper.publication_date),
    paper.doi && `DOI: ${label(paper.doi)}`,
  ].filter(Boolean);
  return fields.length ? `  - ${fields.join("; ")}` : "";
}

/** A read-only snapshot of the idea and evidence loaded for its current owner. */
export function buildIdeaBrief(
  idea: Idea,
  notes: readonly Note[],
  papers: readonly Paper[],
  owner: string | undefined,
): string | null {
  if (!owner || idea.user_id !== owner) return null;
  const notesById = new Map(notes.filter((note) => note.user_id === owner).map((note) => [note.id, note]));
  const papersById = new Map(papers.filter((paper) => paper.user_id === owner).map((paper) => [paper.id, paper]));
  const seen = new Set<string>();
  const sources: string[] = [];
  for (const ref of listIdeaEvidence(idea)) {
    const identity = `${ref.kind}:${ref.id}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    const note = ref.kind === "note" ? notesById.get(ref.id) : undefined;
    const paper = ref.kind === "paper" ? papersById.get(ref.id) : undefined;
    sources.push(formatEvidence(ref, note, paper));
  }
  return [
    convertIdeasToMarkdown([idea]),
    "## Linked evidence",
    sources.length ? sources.join("\n") : "No notes or papers linked.",
    "Availability reflects the currently loaded workspace; linked note bodies and paper abstracts are not included.",
  ].join("\n\n") + "\n";
}

export function downloadIdeaBrief(
  idea: Idea,
  notes: readonly Note[],
  papers: readonly Paper[],
  owner: string | undefined,
  baseName: string,
): boolean {
  const markdown = buildIdeaBrief(idea, notes, papers, owner);
  if (markdown === null) return false;
  downloadFile(markdown, `${baseName}-brief-${new Date().toISOString().split("T")[0]}.md`, "text/markdown");
  return true;
}
