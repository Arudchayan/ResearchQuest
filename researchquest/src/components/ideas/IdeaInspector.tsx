import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { toast } from "sonner";

import { useIdeas } from "../../hooks/useIdeas";
import { useIdeaTaskPromotion } from "../../hooks/useIdeaTaskPromotion";
import { useNotes } from "../../hooks/useNotes";
import { useTasks } from "../../hooks/useTasks";
import { notesAbout } from "../../lib/ideaEvidence";
import { navigateToView, pathForView } from "../../lib/softNavigation";
import { useAppStore } from "../../store/appStore";
import type { Idea, IdeaStage } from "../../types/database";
import { readResearchProvenance } from "../../utils/deepResearch";
import { LinkedNotes } from "../evidence/LinkedNotes";
import { useEvidenceForm } from "../evidence/useEvidenceForm";
import { OfflineMenuItems, offlineNote, useOfflineCopy } from "../offline/OfflinePins";
import { TopicReturn } from "../topics/TopicReturn";
import { TopicSelector } from "../topics/TopicSelector";
import { Button } from "../ui/button";
import { Select } from "../ui/input";
import { MenuItem, MenuSeparator, MenuSub, MoreMenu } from "../ui/Menu";
import { Section } from "../ui/Section";
import { Inspector, MetaList } from "../ui/SplitView";
import { EvidenceLedger } from "./EvidenceLedger";
import { IdeaDescription } from "./IdeaDescription";
import { IdeaDraftDialog } from "./IdeaDraftDialog";
import { IdeaEditForm } from "./IdeaEditForm";
import { IdeaHistory } from "./IdeaHistory";
import { IdeaPriorityRatings } from "./IdeaPriorityRatings";
import { keptIdeaEdit, type IdeaTextField } from "./ideaEdit";
import { exportIdeas, IDEA_EXPORT_FORMATS } from "../../utils/ideaExport";
import { isIdeaArchived } from "./ideaResearch";
import { IDEA_STAGES } from "./ideaStages";
import { LongText } from "./LongText";
import { ReviewDate } from "./ReviewDate";
import { useStageMove } from "./useStageMove";

const DeepResearchPanel = lazy(() => import("../research/DeepResearchPanel"));

type UpdateIdea = ReturnType<typeof useIdeas>["updateIdea"];

const day = (date: string) => new Date(date).toLocaleDateString(undefined, { dateStyle: "medium" });

function IdeaFacts({ idea, onUpdate, onMove, offline }: {
  idea: Idea;
  onUpdate: UpdateIdea;
  onMove: (stage: IdeaStage) => void;
  offline: ReactNode;
}) {
  return (
    <MetaList
      items={[
        ["Stage", (
          <div className="-mt-1 mb-1">
            <Select aria-label="Stage" value={idea.stage} onChange={(event) => onMove(event.target.value as IdeaStage)} className="w-40">
              {IDEA_STAGES.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
            </Select>
          </div>
        )],
        ["Archived", idea.archived_at && day(idea.archived_at)],
        ["Review", <ReviewDate key={idea.id} idea={idea} onChange={(date) => onUpdate(idea.id, { next_review_date: date }, idea.stage)} />],
        ["Topics", <TopicSelector key="topics" entityId={idea.id} entityType="idea" />],
        ["Offline", offline],
      ]}
    />
  );
}

// The id alone: a link never carries the title or description.
const copyLink = (idea: Idea) => {
  navigator.clipboard.writeText(`${window.location.origin}${pathForView("ideas", idea.id)}`).then(
    () => toast.success("Link copied"),
    () => toast.error("The link could not be copied."),
  );
};

function IdeaActions({ idea, onUpdate, onDraft, onEdit, editRef, onResearch, onDelete, offline }: {
  idea: Idea;
  onUpdate: UpdateIdea;
  onDraft: () => void;
  onEdit: () => void;
  editRef: Ref<HTMLButtonElement>;
  onResearch: () => void;
  onDelete: (idea: Idea) => Promise<unknown>;
  offline: ReturnType<typeof useOfflineCopy>;
}) {
  const { createTask } = useTasks(useAppStore((state) => state.user?.id));
  const promotion = useIdeaTaskPromotion(createTask, onUpdate);
  const archived = isIdeaArchived(idea);
  return (
    <>
      <Button type="button" variant="ghost" aria-label="Draft from evidence" onClick={onDraft}>
        <span>Draft<span className="max-[22rem]:hidden"> from evidence</span></span>
      </Button>
      <Button ref={editRef} type="button" variant="ghost" aria-label="Edit idea" onClick={onEdit}>Edit</Button>
      <MoreMenu>
        <MenuItem onSelect={onResearch}>Deep research</MenuItem>
        <MenuItem disabled={promotion.pendingIdeaId !== null} onSelect={() => void promotion.promote(idea)}>
          {promotion.byIdea.has(idea.id) ? "Open task" : "Make a task"}
        </MenuItem>
        <MenuSub label="Export idea">
          {IDEA_EXPORT_FORMATS.map(({ format, name }) => <MenuItem key={format} onSelect={() => exportIdeas([idea], format)}>{name}</MenuItem>)}
        </MenuSub>
        <MenuItem onSelect={() => copyLink(idea)}>Copy link</MenuItem>
        <OfflineMenuItems copy={offline} />
        <MenuSeparator />
        <MenuItem onSelect={() => void onUpdate(idea.id, { archived_at: archived ? null : new Date().toISOString() }, idea.stage)}>
          {archived ? "Restore from archive" : "Archive idea"}
        </MenuItem>
        <MenuItem destructive onSelect={() => void onDelete(idea)}>Delete idea</MenuItem>
      </MoreMenu>
    </>
  );
}

/** The idea in more words, and where research saved into it came from. */
function Description({ idea }: { idea: Idea }) {
  const text = idea.description ?? "";
  const provenance = useMemo(() => readResearchProvenance(text), [text]);
  if (!text) return null;
  return (
    <div className="mt-2">
      <LongText what="description"><IdeaDescription markdown={text} /></LongText>
      {provenance.length > 0 && (
        <ul aria-label="Deep research provenance" className="mt-1 text-caption text-text-secondary">
          {provenance.map((entry, index) => <li key={index} data-provenance={entry.kind}>Deep research {index + 1}: {entry.label}</li>)}
        </ul>
      )}
    </div>
  );
}

/** Decided before the evidence is in: what would settle the idea, either way. */
function Criteria({ idea, onEdit }: { idea: Idea; onEdit: () => void }) {
  const criteria = [["Success criterion", idea.success_criteria], ["Falsification criterion", idea.falsification_criteria]] as const;
  const any = criteria.some(([, text]) => text);
  return (
    <Section
      title="What would change my mind"
      action={<Button type="button" variant="ghost" size="sm" aria-label={any ? "Edit criteria" : "Add criteria"} onClick={onEdit}>{any ? "Edit" : "Add"}</Button>}
    >
      {any ? (
        <dl className="flex flex-col gap-3">
          {criteria.map(([label, text]) => (
            <div key={label}>
              <dt className="text-small text-text-secondary">{label}</dt>
              <dd className="whitespace-pre-wrap wrap-break-word">{text || "Not written yet."}</dd>
            </div>
          ))}
        </dl>
      ) : <p className="text-text-secondary">Write down which result would support this idea, and which would show that it is wrong.</p>}
    </Section>
  );
}

function YourNotes({ idea }: { idea: Idea }) {
  const notes = useAppStore((state) => state.notes);
  const about = useMemo(() => notesAbout(notes, idea.id), [notes, idea.id]);
  const { createNote } = useNotes(useAppStore((state) => state.user?.id));
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    const note = await createNote({ title: `Notes on: ${idea.title}`, markdown_body: `# ${idea.title}\n\n`, linked_entity_ids: [idea.id] });
    setBusy(false);
    if (!note) return;
    useAppStore.getState().setSelectedNote(note);
    navigateToView("notes", pathForView("notes", note.id));
  };
  return (
    <LinkedNotes
      title="Your notes"
      notes={about}
      action={<Button type="button" variant="ghost" size="sm" aria-label="New note about this idea" disabled={busy} onClick={() => void start()}>New note</Button>}
    />
  );
}

/** Shows the edit form, starting where an edit the session ended on was left, and gives the focus back after it. */
function useEditing(idea: Idea) {
  const [editing, setEditing] = useState<{ id: string; startAt: IdeaTextField } | null>(null);
  const [checked, setChecked] = useState<string | null>(null);
  if (checked !== idea.id) {
    setChecked(idea.id);
    setEditing(keptIdeaEdit(idea.user_id, idea.id) ? { id: idea.id, startAt: "title" } : null);
  }
  const startAt = editing?.id === idea.id ? editing.startAt : null;
  const editRef = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !startAt) editRef.current?.focus({ preventScroll: true });
    wasEditing.current = Boolean(startAt);
  }, [startAt]);
  return { startAt, editRef, edit: (field: IdeaTextField) => setEditing({ id: idea.id, startAt: field }), stop: () => setEditing(null) };
}

export interface IdeaInspectorProps {
  idea: Idea;
  onClose: () => void;
  onDelete: (idea: Idea) => Promise<unknown>;
}

/** The open idea: the statement, the evidence for and against it, and what would settle it. */
export function IdeaInspector({ idea, onClose, onDelete }: IdeaInspectorProps) {
  const { updateIdea, appendResearch } = useIdeas(idea.user_id);
  const { startAt, editRef, edit, stop } = useEditing(idea);
  const offline = useOfflineCopy("idea", idea);
  const { ask, form } = useEvidenceForm();
  const stage = useStageMove(updateIdea);
  const [drafting, setDrafting] = useState(false);
  // Which idea the panel was opened for: another one starts without it.
  const [researching, setResearching] = useState<string | null>(null);

  return (
    <Inspector
      recordKey={idea.id}
      title={startAt ? "Edit idea" : idea.title || "Untitled"}
      serif={false}
      listName="ideas"
      onClose={onClose}
      actions={!startAt && (
        <IdeaActions
          idea={idea}
          onUpdate={updateIdea}
          onDraft={() => setDrafting(true)}
          onEdit={() => edit("title")}
          editRef={editRef}
          onResearch={() => setResearching(idea.id)}
          onDelete={onDelete}
          offline={offline}
        />
      )}
      meta={!startAt && (
        <>
          <Description idea={idea} />
          <TopicReturn view="ideas" itemId={idea.id} />
          <IdeaFacts idea={idea} onUpdate={updateIdea} onMove={(next) => void stage.move(idea, next)} offline={offlineNote(offline)} />
        </>
      )}
    >
      {startAt && <IdeaEditForm key={idea.id} idea={idea} startAt={startAt} onUpdate={updateIdea} onDone={stop} />}
      {/* A search and its results stay while the idea is edited. */}
      {researching === idea.id && (
        <Suspense fallback={null}>
          <DeepResearchPanel
            key={idea.id}
            idea={idea}
            editing={Boolean(startAt)}
            onSave={(text) => appendResearch(idea.id, text)}
            onClose={() => {
              setResearching(null);
              editRef.current?.focus();
            }}
          />
        </Suspense>
      )}
      {!startAt && (
        <>
          <EvidenceLedger key={idea.id} idea={idea} ask={ask} />
          <Criteria idea={idea} onEdit={() => edit("success")} />
          <YourNotes idea={idea} />
          <IdeaPriorityRatings idea={idea} onChange={(updates) => void updateIdea(idea.id, updates, idea.stage)} />
          <IdeaHistory idea={idea} />
        </>
      )}
      {form}
      {stage.dialog}
      {drafting && <IdeaDraftDialog idea={idea} onClose={() => setDrafting(false)} />}
    </Inspector>
  );
}
