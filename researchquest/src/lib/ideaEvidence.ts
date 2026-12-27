import type { Idea, IdeaEvidenceChange } from "../types/database";

type Evidence = Pick<Idea, "linked_note_ids" | "linked_paper_ids" | "evidence_annotations">;

/** The columns one evidence change alters on `idea`; null when the item it annotates is no longer linked. */
export function applyEvidenceChange(idea: Evidence, change: IdeaEvidenceChange): Evidence | null {
  const annotations = idea.evidence_annotations ?? {};
  if ("link" in change) {
    const column = change.kind === "note" ? "linked_note_ids" : "linked_paper_ids";
    return { [column]: [...new Set([...(idea[column] ?? []), ...change.link])] };
  }
  const id = "unlink" in change ? change.unlink : change.annotate;
  const column = idea.linked_note_ids?.includes(id) ? "linked_note_ids" : "linked_paper_ids";
  const { [id]: annotated, ...others } = annotations;
  if ("unlink" in change) {
    return {
      [column]: (idea[column] ?? []).filter((linked) => linked !== id),
      ...(annotated ? { evidence_annotations: others } : {}),
    };
  }
  if (!idea[column]?.includes(id)) return null;
  const { stance, rationale } = change.annotation;
  return { evidence_annotations: stance || rationale ? { ...others, [id]: change.annotation } : others };
}
