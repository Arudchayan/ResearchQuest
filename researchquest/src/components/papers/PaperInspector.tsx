import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";

import { usePaperLinkedNote } from "../../hooks/usePaperLinkedNote";
import type { usePapers } from "../../hooks/usePapers";
import { notesAbout } from "../../lib/ideaEvidence";
import { useAppStore } from "../../store/appStore";
import type { CrossrefPaper, Paper, ReadingStatus } from "../../types/database";
import { displayAuthors, shortAuthors } from "../../utils/authorName";
import { exportPapers } from "../../utils/paperExport";
import { READING_STATUSES, readingStatusText } from "../../utils/readingStatus";
import { captureSource, cleanAccessLinks } from "../../utils/paperFields";
import { normalizePaperWorkType, PAPER_WORK_TYPE_LABELS } from "../../utils/paperWorkType";
import { isValidUrl } from "../../utils/security";
import type { EvidenceRequest } from "../evidence/evidenceEntry";
import { EvidenceUses } from "../evidence/EvidenceUses";
import { LinkedNotes } from "../evidence/LinkedNotes";
import { useEvidenceForm } from "../evidence/useEvidenceForm";
import { useSelectedText } from "../evidence/useSelectedText";
import { OfflineMenuItems, offlineNote, useOfflineCopy } from "../offline/OfflinePins";
import { TopicReturn } from "../topics/TopicReturn";
import { TopicSelector } from "../topics/TopicSelector";
import { Button } from "../ui/button";
import { Inspector, MetaList } from "../ui/SplitView";
import { Select } from "../ui/input";
import { MenuItem, MenuSeparator, MenuSub, RecordMenu } from "../ui/Menu";
import { Section } from "../ui/Section";
import { CitationDialog } from "./CitationDialog";
import { PaperEditForm } from "./PaperEditForm";
import { keptPaperEdit } from "./paperEdit";
import { ReadingPosition } from "./ReadingPosition";
import { usePaperRefresh } from "./usePaperRefresh";

export interface PaperInspectorProps {
  paper: Paper;
  onClose: () => void;
  onUpdate: ReturnType<typeof usePapers>["updatePaper"];
  onDelete: (paper: Paper) => Promise<unknown>;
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
          <div className="flex flex-wrap items-center gap-2">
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

/** Everyone, unless that would push the paper itself off the screen. */
function Authors({ authors }: { authors: string[] }) {
  const [all, setAll] = useState(false);
  const some = shortAuthors(authors, 12);
  const everyone = displayAuthors(authors);
  if (some === everyone) return everyone;
  return (
    <>
      {all ? everyone : some}{" "}
      <button type="button" onClick={() => setAll(!all)} className="font-semibold text-primary-500 underline-offset-2 hover:underline">
        {all ? "Show fewer" : "Show all authors"}
      </button>
    </>
  );
}

const EXPORTS = [["bibtex", "BibTeX"], ["ris", "RIS"], ["markdown", "Markdown"], ["csv", "CSV"], ["json", "JSON"]] as const;

function PaperActions({ paper, onUse, onEdit, editRef, onDelete, onLookupDoi, onUpdate, offline }: Pick<PaperInspectorProps, "paper" | "onLookupDoi" | "onUpdate"> & {
  onUse: () => void;
  onEdit: () => void;
  editRef: Ref<HTMLButtonElement>;
  onDelete: () => void;
  offline: ReturnType<typeof useOfflineCopy>;
}) {
  const [citing, setCiting] = useState(false);
  const refresh = usePaperRefresh({ paper, lookupDoi: onLookupDoi, onUpdate });
  return (
    <>
      <Button type="button" variant="main" onClick={onUse}>Use as evidence</Button>
      <Button type="button" variant="ghost" aria-label="Cite paper" onClick={() => setCiting(true)}>Cite</Button>
      <Button ref={editRef} type="button" variant="ghost" aria-label="Edit paper" onClick={onEdit}>Edit</Button>
      <RecordMenu record={paper.title || "Untitled"}>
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
      </RecordMenu>
      <CitationDialog paper={paper} open={citing} onOpenChange={setCiting} />
      {refresh?.dialog}
    </>
  );
}

function YourNotes({ paper }: { paper: Paper }) {
  const notes = useAppStore((state) => state.notes);
  const about = useMemo(() => notesAbout(notes, paper.id), [notes, paper.id]);
  const { createPaperLinkedNote, isCreatingLinkedNote } = usePaperLinkedNote(paper);
  return (
    <LinkedNotes
      title="Your notes"
      notes={about}
      action={(
        <Button type="button" variant="ghost" size="sm" aria-label="New note about this paper" disabled={isCreatingLinkedNote} onClick={() => void createPaperLinkedNote()}>
          New note
        </Button>
      )}
    />
  );
}

/** What you have made of the paper, then what it says. A passage selected in the abstract can be quoted. */
function PaperContent({ paper, ask, abstractRef, selected, onUse }: {
  paper: Paper;
  ask: (request: EvidenceRequest) => void;
  abstractRef: Ref<HTMLParagraphElement>;
  selected: string;
  onUse: () => void;
}) {
  return (
    <>
      <YourNotes paper={paper} />
      <EvidenceUses source={{ kind: "paper", id: paper.id }} ask={ask} />
      {paper.abstract && (
        <Section title="Abstract" action={selected && <Button type="button" variant="ghost" size="sm" onClick={onUse}>Use selection as evidence</Button>}>
          <p ref={abstractRef} dir="auto" className="reading whitespace-pre-wrap">{paper.abstract}</p>
        </Section>
      )}
    </>
  );
}

/** The open paper: what it is, what you have made of it, and its abstract. */
export function PaperInspector({ paper, onClose, onUpdate, onDelete, onLookupDoi }: PaperInspectorProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const [checked, setChecked] = useState<string | null>(null);
  // An edit the session ended on is picked up where it was left.
  if (checked !== paper.id) {
    setChecked(paper.id);
    setEditing(keptPaperEdit(paper.user_id, paper.id) ? paper.id : null);
  }
  const offline = useOfflineCopy("paper", paper);
  const editRef = useRef<HTMLButtonElement>(null);
  const isEditing = editing === paper.id;

  const { ask, form } = useEvidenceForm();
  const abstractRef = useRef<HTMLParagraphElement>(null);
  const { text: selected, take } = useSelectedText(abstractRef);
  const use = () => {
    const quote = take();
    ask({ source: { kind: "paper", id: paper.id }, ...(quote && { quote, place: "abstract" }) });
  };

  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !isEditing) editRef.current?.focus({ preventScroll: true });
    wasEditing.current = isEditing;
  }, [isEditing]);

  return (
    <Inspector
      recordKey={paper.id}
      title={isEditing ? "Edit paper" : paper.title || "Untitled"}
      serif={!isEditing}
      subtitle={!isEditing && paper.authors.length > 0 && <Authors key={paper.id} authors={paper.authors} />}
      listName="papers"
      onClose={onClose}
      actions={!isEditing && (
        <PaperActions
          paper={paper}
          onUse={use}
          editRef={editRef}
          onEdit={() => setEditing(paper.id)}
          onDelete={() => void onDelete(paper)}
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
        <PaperEditForm key={paper.id} paper={paper} onUpdate={onUpdate} onDone={() => setEditing(null)} />
      ) : (
        <PaperContent paper={paper} ask={ask} abstractRef={abstractRef} selected={selected} onUse={use} />
      )}
      {form}
    </Inspector>
  );
}
