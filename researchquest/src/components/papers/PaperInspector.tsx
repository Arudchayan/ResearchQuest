import { useCallback, useEffect, useRef, useState, type ReactNode, type Ref } from "react";

import { usePaperLinkedNote } from "../../hooks/usePaperLinkedNote";
import type { usePapers } from "../../hooks/usePapers";
import type { CrossrefPaper, Paper, ReadingStatus } from "../../types/database";
import { displayAuthors } from "../../utils/authorName";
import { exportPapers } from "../../utils/paperExport";
import { READING_STATUSES, readingStatusText } from "../../utils/readingStatus";
import { captureSource, cleanAccessLinks } from "../../utils/paperFields";
import { normalizePaperWorkType, PAPER_WORK_TYPE_LABELS } from "../../utils/paperWorkType";
import { isValidUrl } from "../../utils/security";
import { OfflineMenuItems, offlineNote, useOfflineCopy } from "../offline/OfflinePins";
import { TopicReturn } from "../topics/TopicReturn";
import { TopicSelector } from "../topics/TopicSelector";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { Inspector, MetaList } from "../ui/SplitView";
import { Select } from "../ui/input";
import { MenuItem, MenuSeparator, MenuSub, MoreMenu } from "../ui/Menu";
import { Section } from "../ui/Section";
import { CitationDialog } from "./CitationDialog";
import { PaperEditForm } from "./PaperEditForm";
import { ReadingPosition } from "./ReadingPosition";
import { usePaperRefresh } from "./usePaperRefresh";

export interface PaperInspectorProps {
  paper: Paper;
  onClose: () => void;
  onUpdate: ReturnType<typeof usePapers>["updatePaper"];
  onDelete: (paper: Paper) => Promise<void>;
  /** Looks a DOI up at the provider; offers "Refresh from DOI" when given. */
  onLookupDoi?: ((doi: string) => Promise<CrossrefPaper | null>) | undefined;
}

const External = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary-500 underline-offset-2 hover:underline">
    {children}
  </a>
);

const day = (date: string) => new Date(date).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });

/** Records give a year, a month or a day. Only a whole date is worth spelling out. */
const published = (date = "") => (/^\d{4}-\d{2}-\d{2}$/.test(date) ? day(`${date}T00:00`) : date);

/** "NeurIPS, vol. 35, no. 2, pp. 1-14" */
const publishedIn = ({ venue, volume, issue, pages }: Paper) =>
  [venue, volume && `vol. ${volume}`, issue && `no. ${issue}`, pages && `pp. ${pages}`].filter(Boolean).join(", ");

/** Called, not rendered, so that a paper without links has no row for them. */
function linkList(paper: Paper) {
  const source = paper.source_url && isValidUrl(paper.source_url) ? paper.source_url : null;
  const others = cleanAccessLinks(paper.access_links) ?? [];
  if (!source && others.length === 0) return null;
  return (
    <ul>
      {source && <li><External href={source}>{new URL(source).host || "Source"}</External></li>}
      {others.map((link) => <li key={link.url + link.label}><External href={link.url}>{link.label}</External></li>)}
    </ul>
  );
}

function PaperFacts({ paper, onUpdate, offline }: Pick<PaperInspectorProps, "paper" | "onUpdate"> & { offline: ReactNode }) {
  const workType = normalizePaperWorkType(paper.work_type);
  const source = captureSource(paper.captured_from);
  return (
    <MetaList
      items={[
        ["Status", (
          <div className="-my-1 flex flex-wrap items-center gap-2">
            <Select
              aria-label="Reading status"
              value={paper.status}
              onChange={(event) => void onUpdate(paper.id, { status: event.target.value as ReadingStatus })}
              className="w-28"
            >
              {READING_STATUSES.map((status) => <option key={status} value={status}>{readingStatusText(status)}</option>)}
            </Select>
            {(paper.status === "Reading" || paper.reading_position) && <ReadingPosition key={paper.id} paper={paper} onUpdate={onUpdate} />}
          </div>
        )],
        ["Published", published(paper.publication_date)],
        ["In", publishedIn(paper)],
        ["Publisher", paper.publisher],
        ["Type", workType && PAPER_WORK_TYPE_LABELS[workType]],
        ["DOI", paper.doi && <External href={`https://doi.org/${paper.doi}`}>{paper.doi}</External>],
        ["Links", linkList(paper)],
        ["Topics", <TopicSelector key="topics" entityId={paper.id} entityType="paper" />],
        ["Added", `${day(paper.created_at)}${source ? `, ${source}` : ""}`],
        ["Offline", offline],
      ]}
    />
  );
}

const EXPORTS = [["bibtex", "BibTeX"], ["ris", "RIS"], ["markdown", "Markdown"], ["csv", "CSV"], ["json", "JSON"]] as const;

function PaperActions({ paper, onEdit, editRef, onDelete, onLookupDoi, onUpdate, offline }: Pick<PaperInspectorProps, "paper" | "onLookupDoi" | "onUpdate"> & {
  onEdit: () => void;
  editRef: Ref<HTMLButtonElement>;
  onDelete: () => void;
  offline: ReturnType<typeof useOfflineCopy>;
}) {
  const [citing, setCiting] = useState(false);
  const { createPaperLinkedNote, isCreatingLinkedNote } = usePaperLinkedNote(paper);
  const refresh = usePaperRefresh({ paper, lookupDoi: onLookupDoi, onUpdate });
  return (
    <>
      <Button type="button" variant="ghost" aria-label="Cite paper" onClick={() => setCiting(true)}>Cite</Button>
      <Button type="button" variant="ghost" aria-label="Create linked note" disabled={isCreatingLinkedNote} onClick={() => void createPaperLinkedNote()}>Note</Button>
      <Button ref={editRef} type="button" variant="ghost" aria-label="Edit paper" onClick={onEdit}>Edit</Button>
      <MoreMenu>
        {refresh && (
          <MenuItem disabled={refresh.loading} onSelect={refresh.start}>{refresh.loading ? "Looking up…" : "Refresh from DOI"}</MenuItem>
        )}
        <MenuSub label="Export paper">
          {EXPORTS.map(([format, name]) => (
            <MenuItem key={format} onSelect={() => exportPapers([paper], format, `paper-${paper.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60)}`)}>
              {name}
            </MenuItem>
          ))}
        </MenuSub>
        <OfflineMenuItems copy={offline} />
        <MenuSeparator />
        <MenuItem destructive onSelect={onDelete}>Delete paper</MenuItem>
      </MoreMenu>
      <CitationDialog paper={paper} open={citing} onOpenChange={setCiting} />
      {refresh?.dialog}
    </>
  );
}

/** The open paper: what it is, what you have made of it, and its abstract. */
export function PaperInspector({ paper, onClose, onUpdate, onDelete, onLookupDoi }: PaperInspectorProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState<"delete" | "discard" | null>(null);
  const [deleting, setDeleting] = useState(false);
  const offline = useOfflineCopy("paper", paper);
  const editRef = useRef<HTMLButtonElement>(null);
  // An edit belongs to the paper it was started on.
  const isEditing = editing === paper.id;

  const stopEditing = useCallback(() => setEditing(null), []);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !isEditing) editRef.current?.focus({ preventScroll: true });
    wasEditing.current = isEditing;
  }, [isEditing]);

  const remove = async () => {
    setDeleting(true);
    try {
      await onDelete(paper);
    } finally {
      setDeleting(false);
      setConfirming(null);
    }
  };

  return (
    <>
      <Inspector
        recordKey={paper.id}
        title={isEditing ? "Edit paper" : paper.title || "Untitled"}
        serif={!isEditing}
        subtitle={!isEditing && displayAuthors(paper.authors)}
        listName="papers"
        onClose={() => {
          if (isEditing && dirty) {
            setConfirming("discard");
            return false;
          }
          setEditing(null);
          return onClose();
        }}
        actions={!isEditing && (
          <PaperActions
            paper={paper}
            editRef={editRef}
            onEdit={() => setEditing(paper.id)}
            onDelete={() => setConfirming("delete")}
            onLookupDoi={onLookupDoi}
            onUpdate={onUpdate}
            offline={offline}
          />
        )}
        meta={!isEditing && (
          <>
            <TopicReturn view="papers" itemId={paper.id} />
            <PaperFacts paper={paper} onUpdate={onUpdate} offline={offlineNote(offline)} />
          </>
        )}
      >
        {isEditing ? (
          <PaperEditForm key={paper.id} paper={paper} onUpdate={onUpdate} onDirtyChange={setDirty} onDone={stopEditing} />
        ) : (
          <>
            {/* PLACE: "Your notes" and "Used as evidence in" go here, each as a <Section>, before the abstract. */}
            {paper.abstract && (
              <Section title="Abstract">
                <p className="max-w-[68ch] whitespace-pre-wrap font-serif text-reading">{paper.abstract}</p>
              </Section>
            )}
          </>
        )}
      </Inspector>

      <ConfirmDialog
        isOpen={confirming === "delete"}
        onClose={() => setConfirming(null)}
        onConfirm={() => void remove()}
        title="Delete paper"
        message={`Delete “${paper.title}”? You can undo this for a few seconds.`}
        confirmText="Delete"
        isLoading={deleting}
      />
      <ConfirmDialog
        isOpen={confirming === "discard"}
        onClose={() => setConfirming(null)}
        onConfirm={() => {
          setConfirming(null);
          setEditing(null);
          onClose();
        }}
        title="Discard your changes?"
        message="Your edits to this paper have not been saved."
        confirmText="Discard"
        cancelText="Keep editing"
      />
    </>
  );
}
