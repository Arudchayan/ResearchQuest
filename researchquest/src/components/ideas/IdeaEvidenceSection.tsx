import { useMemo, useState } from "react";
import { FileText, BookOpen, Link2Off, X, Pencil } from "lucide-react";
import { useAppStore } from "../../store/appStore";
import { pathForView } from "../../lib/softNavigation";
import type {
  Idea,
  IdeaEvidenceAnnotation,
  IdeaEvidenceStance,
  IdeaStage,
  Note,
} from "../../types/database";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/button";
import {
  IDEA_RATIONALE_MAX_LENGTH,
  listIdeaEvidence,
  type IdeaEvidenceRef,
} from "./ideaResearch";

interface Props {
  idea: Idea;
  onUpdate: (
    ideaId: string,
    updates: Partial<Idea>,
    oldStage?: IdeaStage,
  ) => Promise<boolean>;
}

function noteLabel(note: Note): string {
  const firstLine = note.markdown_body.split("\n").find((line) => line.trim());
  return (
    note.title?.trim() ||
    firstLine?.replace(/^#+\s*/, "").trim() ||
    "Untitled note"
  );
}

const STANCE_LABEL: Record<IdeaEvidenceStance, string> = {
  supports: "Supports",
  challenges: "Challenges",
};

const selectClass =
  "w-full rounded-control border border-border-subtle bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus";

interface RowProps {
  ref_: IdeaEvidenceRef;
  resolved: { title: string; href: string } | null;
  editing: boolean;
  busy: boolean;
  stanceDraft: IdeaEvidenceStance | "";
  rationaleDraft: string;
  setStanceDraft: (value: IdeaEvidenceStance | "") => void;
  setRationaleDraft: (value: string) => void;
  onToggleEdit: () => void;
  onCancel: () => void;
  onRemove: () => void;
  onSave: () => void;
}

function EvidenceRow({
  ref_: ref,
  resolved,
  editing,
  busy,
  stanceDraft,
  rationaleDraft,
  setStanceDraft,
  setRationaleDraft,
  onToggleEdit,
  onCancel,
  onRemove,
  onSave,
}: RowProps) {
  const kindLabel = ref.kind === "note" ? "Note" : "Paper";
  const label = resolved?.title ?? `Unavailable ${ref.kind}`;
  const Icon = resolved ? (ref.kind === "note" ? FileText : BookOpen) : Link2Off;
  const { stance, rationale } = ref.annotation;
  return (
    <li className="rounded-control border border-border-subtle bg-bg-base p-3">
      <div className="flex items-start gap-2">
        <Icon
          className="mt-0.5 h-4 w-4 shrink-0 text-text-tertiary"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="text-caption text-text-tertiary">{kindLabel}</p>
          {resolved ? (
            <a
              href={resolved.href}
              className="break-words text-small font-medium text-primary-500 underline-offset-2 hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-focus"
            >
              {resolved.title}
            </a>
          ) : (
            <p className="text-small text-text-secondary">
              <span className="font-medium">{label}</span>
              {" — removed or not loaded, so it can't be opened."}
            </p>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {stance ? (
              <Badge variant={stance === "supports" ? "success" : "warning"}>
                {STANCE_LABEL[stance]}
              </Badge>
            ) : (
              <Badge variant="neutral">Unclassified</Badge>
            )}
            {rationale && (
              <span className="text-small text-text-secondary">{rationale}</span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggleEdit}
            aria-label={`Edit evidence details for ${label}`}
            aria-expanded={editing}
            disabled={busy}
          >
            <Pencil aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onRemove}
            aria-label={`Remove ${label} from idea`}
            disabled={busy}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      </div>
      {editing && (
        <form
          className="mt-3 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            onSave();
          }}
        >
          <label className="block text-small font-medium text-text-secondary">
            {`Stance for ${label}`}
            <select
              className={`mt-1 ${selectClass}`}
              value={stanceDraft}
              onChange={(event) =>
                setStanceDraft(event.target.value as IdeaEvidenceStance | "")
              }
            >
              <option value="">Unclassified</option>
              <option value="supports">Supports the idea</option>
              <option value="challenges">Challenges the idea</option>
            </select>
          </label>
          <label className="block text-small font-medium text-text-secondary">
            {`Rationale for ${label}`}
            <input
              type="text"
              className={`mt-1 ${selectClass}`}
              value={rationaleDraft}
              maxLength={IDEA_RATIONALE_MAX_LENGTH}
              onChange={(event) => setRationaleDraft(event.target.value)}
              placeholder="Why does this support or challenge the idea?"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onCancel}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              Save evidence details
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}

/**
 * Evidence linked to an idea: resolved links, a picker for existing notes and
 * papers, per-link removal, and an optional stance with a short rationale.
 */
export function IdeaEvidenceSection({ idea, onUpdate }: Props) {
  const notes = useAppStore((state) => state.notes);
  const papers = useAppStore((state) => state.papers);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [stanceDraft, setStanceDraft] = useState<IdeaEvidenceStance | "">("");
  const [rationaleDraft, setRationaleDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const resolve = useMemo(() => {
    const noteById = new Map(notes.map((note) => [note.id, note]));
    const paperById = new Map(papers.map((paper) => [paper.id, paper]));
    return (ref: IdeaEvidenceRef) => {
      if (ref.kind === "note") {
        const note = noteById.get(ref.id);
        if (!note) return null;
        return { title: noteLabel(note), href: pathForView("notes", note.id) };
      }
      const paper = paperById.get(ref.id);
      return paper
        ? { title: paper.title || "Untitled paper", href: pathForView("papers", paper.id) }
        : null;
    };
  }, [notes, papers]);

  const refs = listIdeaEvidence(idea);
  const linkedNotes = new Set(idea.linked_note_ids ?? []);
  const linkedPapers = new Set(idea.linked_paper_ids ?? []);
  const availableNotes = notes.filter((note) => !linkedNotes.has(note.id));
  const availablePapers = papers.filter((paper) => !linkedPapers.has(paper.id));

  const save = async (updates: Partial<Idea>) => {
    setBusy(true);
    try {
      return await onUpdate(idea.id, updates, idea.stage);
    } finally {
      setBusy(false);
    }
  };

  const link = (kind: "note" | "paper", id: string) => {
    if (!id) return;
    void save(
      kind === "note"
        ? { linked_note_ids: [...(idea.linked_note_ids ?? []), id] }
        : { linked_paper_ids: [...(idea.linked_paper_ids ?? []), id] },
    );
  };

  const unlink = (ref: IdeaEvidenceRef) => {
    const { [ref.id]: _removed, ...remainingAnnotations } = idea.evidence_annotations ?? {};
    void _removed;
    void save({
      ...(ref.kind === "note"
        ? { linked_note_ids: (idea.linked_note_ids ?? []).filter((id) => id !== ref.id) }
        : { linked_paper_ids: (idea.linked_paper_ids ?? []).filter((id) => id !== ref.id) }),
      ...(idea.evidence_annotations ? { evidence_annotations: remainingAnnotations } : {}),
    });
    if (editingId === ref.id) setEditingId(null);
  };

  const startEditing = (ref: IdeaEvidenceRef) => {
    setEditingId(ref.id);
    setStanceDraft(ref.annotation.stance ?? "");
    setRationaleDraft(ref.annotation.rationale ?? "");
  };

  const saveAnnotation = async (ref: IdeaEvidenceRef) => {
    const rationale = rationaleDraft.trim();
    const next: IdeaEvidenceAnnotation = {
      ...(stanceDraft ? { stance: stanceDraft } : {}),
      ...(rationale ? { rationale } : {}),
    };
    const annotations = { ...(idea.evidence_annotations ?? {}) };
    if (next.stance || next.rationale) annotations[ref.id] = next;
    else delete annotations[ref.id];
    if (await save({ evidence_annotations: annotations })) setEditingId(null);
  };

  return (
    <section aria-labelledby={`idea-evidence-${idea.id}`} className="space-y-3">
      <h2
        id={`idea-evidence-${idea.id}`}
        className="text-lg font-semibold text-text-primary"
      >
        Evidence
      </h2>
      {refs.length === 0 ? (
        <p className="text-small italic text-text-tertiary">
          No notes or papers linked yet.
        </p>
      ) : (
        <ul className="space-y-2">
          {refs.map((ref) => (
            <EvidenceRow
              key={`${ref.kind}-${ref.id}`}
              ref_={ref}
              resolved={resolve(ref)}
              editing={editingId === ref.id}
              busy={busy}
              stanceDraft={stanceDraft}
              rationaleDraft={rationaleDraft}
              setStanceDraft={setStanceDraft}
              setRationaleDraft={setRationaleDraft}
              onToggleEdit={() =>
                editingId === ref.id ? setEditingId(null) : startEditing(ref)
              }
              onCancel={() => setEditingId(null)}
              onRemove={() => unlink(ref)}
              onSave={() => void saveAnnotation(ref)}
            />
          ))}
        </ul>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-small font-medium text-text-secondary">
          <span className="sr-only">Link an existing note</span>
          <select
            className={selectClass}
            value=""
            aria-label="Link an existing note"
            disabled={busy || availableNotes.length === 0}
            onChange={(event) => link("note", event.target.value)}
          >
            <option value="">
              {availableNotes.length === 0 ? "No more notes to link" : "Link an existing note…"}
            </option>
            {availableNotes.map((note) => (
              <option key={note.id} value={note.id}>
                {noteLabel(note)}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-small font-medium text-text-secondary">
          <span className="sr-only">Link an existing paper</span>
          <select
            className={selectClass}
            value=""
            aria-label="Link an existing paper"
            disabled={busy || availablePapers.length === 0}
            onChange={(event) => link("paper", event.target.value)}
          >
            <option value="">
              {availablePapers.length === 0 ? "No more papers to link" : "Link an existing paper…"}
            </option>
            {availablePapers.map((paper) => (
              <option key={paper.id} value={paper.id}>
                {paper.title || "Untitled paper"}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  );
}
