import { useId, useRef, useState, type FormEvent } from "react";
import { decodeMatrixDraft, encodeMatrixDraft, MATRIX_DRAFT_TOO_LARGE, MAX_MATRIX_DRAFT_BYTES } from "../../utils/claimMatrixDraft";
import { useSavedClaimMatrix } from "../../hooks/useSavedClaimMatrix";
import { hasMatrixNoteSnapshot, readMatrixNoteSnapshot } from "../../utils/claimMatrixNoteSnapshot";
import { recordMatrixSource, type MatrixEvidence } from "../../utils/claimMatrixNote";
import { paperPathFromTopic } from "../../lib/paperTopicOrigin";
import type { Note, Paper, TopicWithCounts } from "../../types/database";
import { downloadFile } from "../../utils/export";
import { Button } from "../ui/button";
import { MatrixTransfer } from "./MatrixTransfer";

const directions = { supports: "Supports", disputes: "Disputes" } as const;
const confidenceLevels = { low: "Low", moderate: "Moderate", high: "High" } as const;
type Edge = MatrixEvidence & { id: number };
type Claim = { id: number; text: string; edges: Edge[] };

const field = "w-full rounded-control border border-border-moderate bg-bg-surface px-3 py-2 text-text-primary";
const textField = (data: FormData, name: string) => String(data.get(name) ?? "").trim();

export function ClaimEvidenceMatrix({ topic, papers, loading, failed, ownerId, onLinkSavedNote }: {
  ownerId: string;
  topic: Pick<TopicWithCounts, "id" | "name">;
  papers: readonly Pick<Paper, "id" | "title" | "doi" | "source_url">[];
  loading: boolean;
  failed: boolean;
  onLinkSavedNote?: (noteId: string, stillCurrent: () => boolean) => Promise<boolean>;
}) {
  const headingId = useId();
  const nextId = useRef(0);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [claimId, setClaimId] = useState(0);
  const [disputedOnly, setDisputedOnly] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const papersById = new Map(papers.map((paper) => [paper.id, paper]));
  const visible = disputedOnly ? claims.filter((claim) =>
    claim.edges.some((edge) => edge.direction === "disputes")) : claims;

  const saved = useSavedClaimMatrix({
    ownerId, topic, claims, linkedPaperIds: new Set(papersById.keys()), blocked: loading || failed,
    onError: setError, onSaved: () => setNotice("Matrix saved as a note."),
    ...(onLinkSavedNote ? { onLink: onLinkSavedNote } : {}),
  });

  function addClaim(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const text = textField(new FormData(form), "claim");
    if (!text || text.length > 300) {
      setError("Enter a claim between 1 and 300 characters.");
      return;
    }
    const id = ++nextId.current;
    setClaims((previous) => [...previous, { id, text, edges: [] }]);
    setClaimId(id);
    setDisputedOnly(false);
    form.reset();
    setError("");
    setNotice("Claim added to the draft.");
  }

  function addEdge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || failed) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const paperId = textField(values, "paper");
    const direction = textField(values, "direction");
    const confidence = textField(values, "confidence");
    const rationale = textField(values, "rationale");
    const locator = textField(values, "locator");
    const paper = papersById.get(paperId);
    if (!paper || (direction !== "supports" && direction !== "disputes") ||
      (confidence !== "low" && confidence !== "moderate" && confidence !== "high") ||
      !rationale || rationale.length > 500 || !locator || locator.length > 120) {
      setError("Choose a linked paper and enter a rationale and citation locator.");
      return;
    }
    const edge: Edge = { id: ++nextId.current, paperId, direction, confidence, rationale, locator, source: recordMatrixSource(paper) };
    setClaims((previous) => previous.map((claim) => claim.id === claimId
      ? { ...claim, edges: [...claim.edges, edge] } : claim));
    if (direction === "supports") setDisputedOnly(false);
    form.reset();
    setError("");
    setNotice("Evidence added to the draft.");
  }

  function download() {
    setNotice("");
    try {
      downloadFile(encodeMatrixDraft(topic, claims), "claim-evidence-draft.json", "application/json");
      setError("");
      setNotice("Draft download started.");
    } catch (error) {
      setError(error instanceof Error && error.message === MATRIX_DRAFT_TOO_LARGE
        ? MATRIX_DRAFT_TOO_LARGE : "The draft could not be downloaded. Your entries are still here.");
    }
  }

  function importClaims(draft: ReturnType<typeof decodeMatrixDraft>) {
    const restored = draft.map(({ text, edges }) => ({
      id: ++nextId.current,
      text,
      edges: edges.map((edge) => ({ ...edge, id: ++nextId.current })),
    }));
    setClaims((previous) => [...previous, ...restored]);
    if (restored[0]) setClaimId(restored[0].id);
    setDisputedOnly(false);
    setError("");
    setNotice(`Added ${restored.length} ${restored.length === 1 ? "claim" : "claims"} to the draft. Nothing was saved to your account.`);
  }

  return (
    <section aria-labelledby={headingId} className="space-y-4 border-t border-border-subtle p-4 sm:p-6">
      <h3 id={headingId} className="text-lg font-semibold text-text-primary">Claim-to-evidence matrix</h3>
      <p className="text-small text-text-secondary">
        Draft only until you save a copy. Save as a note or download the draft before leaving this topic.
      </p>
      <SavedMatrixNotes notes={saved.savedNotes} loading={saved.notesLoading} onReopen={(note) => {
        setNotice("");
        try { importClaims(readMatrixNoteSnapshot(note.markdown_body, topic.id)); }
        catch { setError("This note’s saved matrix is invalid or belongs to another topic. Nothing was added."); }
      }} />
      <MatrixDraftImport topicId={topic.id} onImport={importClaims} onError={setError} />
      <MatrixTransfer topicName={topic.name} papers={loading || failed ? [] : papers} onImport={importClaims} />
      <form className="flex flex-wrap items-end gap-2" onSubmit={addClaim}>
        <label className="min-w-0 flex-1 text-small">
          Claim
          <input className={field} name="claim" maxLength={300} required />
        </label>
        <Button type="submit" variant="outline">Add claim</Button>
      </form>
      {loading && <p role="status">Loading linked papers…</p>}
      {failed && <p className="text-small text-text-secondary">Could not load linked papers. Refresh Connected work to try again.</p>}
      {!loading && !failed && papers.length === 0 && (
        <p className="text-small text-text-secondary">Link a paper to this topic before adding evidence.</p>
      )}
      {claims.length > 0 && !loading && !failed && papers.length > 0 && (
        <form className="space-y-3" onSubmit={addEdge}>
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="mb-2 font-semibold">Add evidence</legend>
            <label className="min-w-0 text-small">
              Evidence for claim
              <select className={field} value={claimId} onChange={(event) => setClaimId(Number(event.target.value))}>
                {claims.map((claim) => <option key={claim.id} value={claim.id}>{claim.text}</option>)}
              </select>
            </label>
            <label className="min-w-0 text-small">
              Paper
              <select className={field} name="paper" defaultValue="" required>
                <option value="" disabled>Choose a linked paper</option>
                {papers.map((paper) => <option key={paper.id} value={paper.id}>{paper.title}</option>)}
              </select>
            </label>
            <label className="text-small">
              Direction
              <select className={field} name="direction">
                <option value="supports">Supports</option>
                <option value="disputes">Disputes</option>
              </select>
            </label>
            <label className="text-small">
              Confidence
              <select className={field} name="confidence" defaultValue="moderate">
                <option value="low">Low</option>
                <option value="moderate">Moderate</option>
                <option value="high">High</option>
              </select>
            </label>
            <label className="text-small">
              Citation locator
              <input className={field} name="locator" maxLength={120} required />
            </label>
            <label className="text-small">
              Rationale
              <input className={field} name="rationale" maxLength={500} required />
            </label>
          </fieldset>
          <Button type="submit" variant="outline">Add evidence</Button>
        </form>
      )}
      {error && <p role="alert" className="text-small text-destructive">{error}</p>}
      <p role="status" className="text-small text-text-secondary">{notice}</p>
      {claims.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-small">
              <input type="checkbox" checked={disputedOnly} onChange={(event) => setDisputedOnly(event.target.checked)} />
              Disputed claims only
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={download}>Download all claims</Button>
              <Button type="button" onClick={() => void saved.saveNote()} disabled={saved.disabled}>
                {saved.saving ? "Saving…" : "Save as note"}
              </Button>
              {saved.savedNoteId && (
                <a className="self-center text-small underline" href={`/notes/${encodeURIComponent(saved.savedNoteId)}`} target="_blank" rel="noopener noreferrer">
                  Open saved copy
                </a>
              )}
              {saved.savedNoteId && onLinkSavedNote && (
                <Button type="button" variant="outline" aria-disabled={saved.linkState === "linking" || saved.linkState === "linked"}
                  className="aria-disabled:opacity-60" onClick={() => void saved.linkSavedNote()}>
                  {saved.linkState === "linking" ? "Linking…" : saved.linkState === "linked" ? "Linked to this topic" : saved.linkState === "error" ? "Retry link to topic" : "Link saved matrix note to this topic"}
                </Button>
              )}
            </div>
          </div>
          {saved.savedNoteId && onLinkSavedNote && (
            <p role="status" className="text-small text-text-secondary">
              {saved.linkState === "linked" ? "Saved matrix note linked to this topic." : saved.linkState === "error" ? "Your note is saved. The topic link could not be confirmed; retry the link without saving another note." : saved.linkState === "linking" ? "Linking the saved note…" : "Linking is optional. Save as a note does not add it to Connected work."}
            </p>
          )}
          <ul className="space-y-3">
            {visible.map((claim) => (
              <li key={claim.id} className="space-y-2 rounded-control border border-border-subtle p-3 wrap-anywhere">
                <h4 className="font-semibold">{claim.text}</h4>
                {claim.edges.length === 0 && <p className="text-small text-text-secondary">No evidence linked yet.</p>}
                <ul className="space-y-2">
                  {claim.edges.map((edge) => {
                    const paper = edge.paperId === null ? undefined : papersById.get(edge.paperId);
                    return (
                      <li key={edge.id} className="text-small">
                        <p>{directions[edge.direction]} · {confidenceLevels[edge.confidence]} confidence · {edge.locator}</p>
                        <p className="text-text-secondary">Recorded: {edge.source.title}</p>
                        {paper ? (
                          <a className="underline" href={paperPathFromTopic(paper.id, topic.id)} target="_blank" rel="noopener noreferrer">
                            {edge.rationale} <span className="sr-only"> (open {paper.title} in a new tab)</span>
                          </a>
                        ) : <p>{edge.rationale} (paper unavailable)</p>}
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
          {visible.length === 0 && <p className="text-small text-text-secondary">No claims have disputing evidence.</p>}
        </>
      )}
    </section>
  );
}


function SavedMatrixNotes({ notes, loading, onReopen }: {
  notes: readonly Note[];
  loading: boolean;
  onReopen: (note: Note) => void;
}) {
  if (!notes.length) return loading ? <p role="status">Loading saved matrix notes…</p> : null;
  return (
    <div className="space-y-1 text-small">
      <h4 className="font-semibold">Saved matrix notes</h4>
      <p className="text-text-secondary">Add the original saved snapshot to this draft. Later edits to the note text aren’t imported.</p>
      <ul className="space-y-1">
        {notes.map((note) => (
          <li key={note.id} className="flex flex-wrap items-center gap-2">
            <a className="underline" href={`/notes/${encodeURIComponent(note.id)}`} target="_blank" rel="noopener noreferrer">
              {note.title || "Untitled matrix note"}
            </a>
            {hasMatrixNoteSnapshot(note.markdown_body) ? (
              <Button type="button" variant="outline" onClick={() => onReopen(note)}>Add saved snapshot</Button>
            ) : <span className="text-text-secondary">Readable note only</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}


function MatrixDraftImport({ topicId, onImport, onError }: {
  topicId: string;
  onImport: (draft: ReturnType<typeof decodeMatrixDraft>) => void;
  onError: (message: string) => void;
}) {
  const [reading, setReading] = useState(false);
  return (
    <label className="block text-small">
      Add claims from a downloaded draft
      <input
        className={field}
        type="file"
        accept=".json,application/json"
        disabled={reading}
        onChange={async (event) => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          input.value = "";
          if (!file) return;
          if (file.size > MAX_MATRIX_DRAFT_BYTES) {
            onError("Choose a draft smaller than 2 MiB.");
            return;
          }
          setReading(true);
          try { onImport(decodeMatrixDraft(await file.text(), topicId)); }
          catch (error) { onError(error instanceof Error ? error.message : "The draft could not be read."); }
          finally { setReading(false); }
        }}
      />
    </label>
  );
}
