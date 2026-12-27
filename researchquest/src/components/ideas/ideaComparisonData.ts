import type { Idea, Note, Paper } from "../../types/database";
import { listIdeaEvidence } from "./ideaResearch";

/** Resolve exactly two distinct, loaded, active ideas for the current owner. */
export function comparisonPair(
  owner: string | undefined,
  selectedIds: ReadonlySet<string>,
  ideas: readonly Idea[],
): [Idea, Idea] | null {
  if (!owner || selectedIds.size !== 2) return null;
  const [first, second] = [...selectedIds].map(id =>
    ideas.find(idea => idea.id === id && idea.user_id === owner && !idea.archived_at),
  );
  return first && second ? [first, second] : null;
}

/** The same source can support one hypothesis and challenge the other. */
export function comparisonEvidence(
  idea: Idea,
  owner: string | undefined,
  notes: readonly Note[],
  papers: readonly Paper[],
) {
  if (!owner || idea.user_id !== owner) return [];
  const ownNotes = new Map(notes.filter(note => note.user_id === owner).map(note => [note.id, note]));
  const ownPapers = new Map(papers.filter(paper => paper.user_id === owner).map(paper => [paper.id, paper]));
  return listIdeaEvidence(idea).map(ref => {
    const source = ref.kind === "note" ? ownNotes.get(ref.id) : ownPapers.get(ref.id);
    return {
      key: `${ref.kind}:${ref.id}`,
      label: source ? source.title?.trim() || `Untitled ${ref.kind}` : `Unavailable ${ref.kind}`,
      kind: ref.kind,
      stance: ref.annotation.stance === "supports" ? "Supports" : ref.annotation.stance === "challenges" ? "Challenges" : "Unclassified",
      rationale: ref.annotation.rationale,
    };
  });
}
