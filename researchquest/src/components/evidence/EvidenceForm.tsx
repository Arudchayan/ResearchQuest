import { useRef, useState, type ReactNode, type Ref } from "react";

import { evidenceOn, STANCE_LABEL } from "../../lib/ideaEvidence";
import { IDEA_TITLE_MAX_LENGTH } from "../../lib/ideaLimits";
import { UnsavedForm } from "../../lib/unsavedText";
import { Button } from "../ui/button";
import { Field } from "../ui/Field";
import { FormDialog } from "../ui/FormDialog";
import { Input, Textarea } from "../ui/input";
import { SegmentedControl } from "../ui/SegmentedControl";
import { useEvidenceEntry, type EvidenceEntry, type EvidenceRequest, type Stance } from "./evidenceEntry";
import { RecordPicker } from "./RecordPicker";
import { useLinkedSources } from "./linkedSources";
import { missingSource, useAllSources, useSourceLookup } from "./sources";

const STANCES = (Object.keys(STANCE_LABEL) as Stance[]).map((value) => ({ value, label: STANCE_LABEL[value] }));

/** What was chosen, with the way back to choosing. */
function Chosen({ label, onChange, children }: { label: string; onChange: () => void; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <dl className="min-w-0 flex-1 text-small">
        <dt className="font-semibold">{label}</dt>
        <dd className="wrap-break-word">{children}</dd>
      </dl>
      <Button type="button" variant="ghost" size="sm" aria-label={`Change ${label.toLowerCase()}`} onClick={onChange}>Change</Button>
    </div>
  );
}

interface ChoiceProps {
  entry: EvidenceEntry;
  /** The field is gone once something is chosen, so the focus goes on to the judgement. */
  onChosen: () => void;
}

function SourceChoice({ entry: { source, chooseSource, idea }, onChosen }: ChoiceProps) {
  const [changing, setChanging] = useState(false);
  const sources = useAllSources();
  const find = useSourceLookup();
  if (source && !changing) {
    const found = find(source);
    return (
      <Chosen label={source.kind === "paper" ? "Paper" : "Note"} onChange={() => setChanging(true)}>
        {found ? `${found.title} (${found.cite})` : missingSource(source)}
      </Chosen>
    );
  }
  return (
    <RecordPicker
      label="Paper or note"
      placeholder="Search titles and authors"
      autoFocus={changing}
      options={sources.filter(({ id }) => !idea || !evidenceOn(idea, id)).map(({ id, title, cite, text }) => ({ id, title, detail: cite, text }))}
      onPick={(id) => {
        chooseSource(sources.find((option) => option.id === id));
        setChanging(false);
        onChosen();
      }}
    />
  );
}

function IdeaChoice({ entry: { ideas, idea, older, chooseIdea, startIdea, newTitle, setNewTitle, source }, onChosen }: ChoiceProps) {
  const [changing, setChanging] = useState(false);
  if (newTitle !== null) {
    return (
      <Field label="New idea" hint="A statement that evidence can support or challenge.">
        <Input value={newTitle} onChange={(event) => setNewTitle(event.target.value)} maxLength={IDEA_TITLE_MAX_LENGTH} required autoFocus />
      </Field>
    );
  }
  if ((idea || older) && !changing) {
    return <Chosen label="Idea" onChange={() => setChanging(true)}>{idea?.title ?? "An older idea that is not loaded"}</Chosen>;
  }
  return (
    <RecordPicker
      label="Idea"
      placeholder="Search your ideas"
      autoFocus={changing}
      options={ideas.filter(({ archived_at }) => !archived_at).map((option) => ({
        id: option.id,
        title: option.title,
        detail: source && evidenceOn(option, source.id) ? `Uses this ${source.kind}` : option.stage,
      }))}
      onPick={(id) => {
        chooseIdea(id);
        setChanging(false);
        onChosen();
      }}
      create={{ label: "New idea", onCreate: startIdea }}
    />
  );
}

/** What is said about the source, once it is known which one and in which idea. */
function Statement({ entry, judgement }: { entry: EvidenceEntry; judgement: Ref<HTMLDivElement> }) {
  const { source, stance, setStance, bind, problem } = entry;
  if (!source || !(entry.idea || entry.older || entry.newTitle !== null || entry.dirty)) return null;
  const what = `This ${source.kind}`;
  return (
    <>
      <div ref={judgement} className="flex flex-col items-start gap-1">
        <span aria-hidden="true" className="text-small font-semibold">{what}</span>
        <SegmentedControl label={what} value={stance} onChange={setStance} options={STANCES} className="max-sm:[&>label]:px-2" />
      </div>
      <Field label="Reason" hint="In your own words." error={problem("rationale")}>
        <Textarea {...bind("rationale")} rows={3} />
      </Field>
      <Field label="Quotation" error={problem("quote")}>
        <Textarea {...bind("quote")} rows={3} className="font-serif text-reading" />
      </Field>
      <Field label="Place in the source" error={problem("locator")}>
        <Input {...bind("locator")} placeholder="p. 4" />
      </Field>
    </>
  );
}

const titleFor = ({ source, ideaId }: EvidenceRequest) => (!ideaId ? "Use as evidence" : source ? "Edit evidence" : "Add evidence");

const submitText = ({ recorded, older }: EvidenceEntry) => (recorded || older ? "Save" : "Add evidence");

/**
 * The one form that records evidence: which source, in which idea, whether it
 * supports or challenges it, why, and the passage that says so.
 */
export function EvidenceForm({ request, onClose }: { request: EvidenceRequest; onClose: () => void }) {
  const entry = useEvidenceEntry(request, onClose);
  const { source, idea, save } = entry;
  useLinkedSources(source ? [source] : []);
  const find = useSourceLookup();
  const judgement = useRef<HTMLDivElement>(null);
  const goOn = () => {
    window.requestAnimationFrame(() => judgement.current?.querySelector<HTMLElement>("input:checked")?.focus());
  };

  const found = source && find(source);
  // What the form does not ask for, because the page it was opened from knows it.
  const given = [
    request.source && (found ? `${found.title} (${found.cite})` : missingSource(request.source)),
    request.ideaId && idea?.title,
  ].filter(Boolean).join(", in: ");

  return (
    <FormDialog
      isOpen
      onClose={onClose}
      title={titleFor(request)}
      description={given}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      submitText={submitText(entry)}
      isLoading={entry.saving}
      isSubmitDisabled={!entry.complete}
    >
      <UnsavedForm form={entry.dirty ? { label: `evidence from “${found?.title ?? "a source"}”`, save, putAway: entry.putAway } : null} />
      {!request.source && <SourceChoice entry={entry} onChosen={goOn} />}
      {/* The idea can be deleted elsewhere: what was typed then goes to another one. */}
      {(!request.ideaId || !idea) && <IdeaChoice entry={entry} onChosen={goOn} />}
      <Statement entry={entry} judgement={judgement} />
    </FormDialog>
  );
}
