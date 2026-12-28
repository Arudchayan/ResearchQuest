import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { createdToastId } from "../../hooks/useEntityCrud";
import { useIdeas } from "../../hooks/useIdeas";
import { useStillOpen } from "../../hooks/useStillOpen";
import { onAccountChange } from "../../lib/accountState";
import { evidenceOn } from "../../lib/ideaEvidence";
import { EVIDENCE_LIMITS } from "../../lib/ideaLimits";
import { dropEntry, keepEntry } from "../../lib/keptEntry";
import { isHeldBack } from "../../lib/rowSaves";
import { navigateToView, pathForView } from "../../lib/softNavigation";
import { useAppStore } from "../../store/appStore";
import type { Idea, IdeaEvidenceChange } from "../../types/database";
import {
  fieldsFor, keptFor, keptJudgement, recordedNow, typedOnto,
  type EvidenceRequest, type EvidenceText, type KeptEvidence, type Typed, type TypedOver,
} from "./keptEvidence";
import type { SourceRef } from "./sources";
import { storeEvidence } from "./storeEvidence";

export type { EvidenceRequest, Stance } from "./keptEvidence";

const TEXTS = Object.keys(EVIDENCE_LIMITS) as EvidenceText[];

/** Reading for one idea means using many sources in it, so the next form starts from it. */
let lastIdeaId: string | null = null;
onAccountChange(() => { lastIdeaId = null; });
/** An idea by name, mid-sentence. */
const titleOf = (id: string, newTitle: string | null) => {
  const title = useAppStore.getState().ideas.find((idea) => idea.id === id)?.title ?? newTitle;
  return title ? `“${title}”` : "an older idea";
};

const lastIdea = (ideas: Idea[]) => ideas.find((idea) => idea.id === lastIdeaId && !idea.archived_at)?.id;

/** The form as it opens: what was asked for, or what an ended session left in it. */
function useStart(userId: string | undefined, request: EvidenceRequest): KeptEvidence {
  const [kept] = useState(() => keptFor(userId, request));
  // From here on the form holds it.
  useEffect(() => { if (kept) dropEntry(kept); }, [kept]);
  return kept?.entry ?? { ...request, typed: {}, change: {}, ideaId: request.ideaId ?? lastIdea(useAppStore.getState().ideas) };
}

/** One entry of evidence while it is being written: which source, in which idea, and what it says. */
export function useEvidenceEntry(request: EvidenceRequest, onSaved: () => void) {
  const ideas = useAppStore((state) => state.ideas);
  const userId = useAppStore((state) => state.user?.id);
  const ideaSaves = useIdeas(userId);
  const start = useStart(userId, request);

  const [source, setSource] = useState(start.source);
  const [ideaId, setIdeaId] = useState(start.ideaId);
  /** The title of an idea that does not exist yet; null while an existing one is chosen. */
  const [newTitle, setNewTitle] = useState<string | null>(start.newTitle ?? null);
  // Only what was typed here. Everything else shows what is recorded for the pair that is chosen.
  const [typed, setTyped] = useState<Typed>(start.typed);
  const [typedOver, setTypedOver] = useState<TypedOver | null>(start.typedOver ?? null);
  const [judged, setStance] = useState(start.judged);
  const [saving, setSaving] = useState(false);
  /** An idea added from here without all of its evidence. */
  const added = useRef<string | null>(null);
  const open = useStillOpen();

  const idea = newTitle === null ? ideas.find(({ id }) => id === ideaId) : undefined;
  const kept = idea || newTitle !== null ? undefined : keptJudgement(start, ideaId, source);
  const { recorded, stance, texts } = fieldsFor(idea, { ...start, source }, typed, judged, kept?.annotation);
  const over = (key: EvidenceText) => texts[key].trim().length - EVIDENCE_LIMITS[key];
  const complete = Boolean(source && (idea ?? kept ?? newTitle?.trim())) && TEXTS.every((key) => over(key) <= 0);

  const changeFor = ({ kind, id }: SourceRef): IdeaEvidenceChange => {
    const annotation = { ...texts, stance: stance === "unjudged" ? undefined : stance };
    if (kept) return { ...kept, annotation };
    // Editing says something about a link, and must not bring one back that was removed elsewhere.
    return recorded ? { annotate: id, annotation } : { kind, use: id, annotation };
  };

  /** All that the form holds, and the change that stores it. */
  const held = (): KeptEvidence => ({
    typed, change: source ? changeFor(source) : {}, source, quote: start.quote, place: start.place,
    ideaId: newTitle === null ? ideaId : undefined, newTitle, judged, typedOver,
  });

  const save = async (): Promise<boolean> => {
    if (!complete || saving) return false;
    setSaving(true);
    const stored = await storeEvidence(held(), ideaSaves);
    setSaving(false);
    if (!stored) return false;
    const id = stored.ideaId;
    const title = titleOf(id, newTitle);
    if (!stored.whole) {
      // The idea exists without all of it, so the form stays and the next try adds the rest.
      toast.error(`${title} was added, but not all of the evidence was stored. Save it again.`, { id: createdToastId(id) });
      added.current = id;
      setNewTitle(null);
      setIdeaId(id);
      return false;
    }
    lastIdeaId = id;
    if (open.current) onSaved();
    // On the idea's own page the evidence is on screen already.
    const isNews = request.ideaId ? request.ideaId !== id : !recorded || added.current === id;
    if (isNews && !isHeldBack("ideas", id)) {
      toast.success(`Used as evidence in ${title}`, {
        id: createdToastId(id),
        action: { label: "Open idea", onClick: () => navigateToView("ideas", pathForView("ideas", id)) },
      });
    } else if (added.current === id) {
      toast.dismiss(createdToastId(id));
    }
    return true;
  };

  /** What was typed goes along to another idea or source; what is recorded for this pair stays with it. */
  const carryTo = (nextIdea: Idea | undefined, nextSource: SourceRef | undefined) => {
    const before = source && typedOver?.annotations[source.id];
    const there = nextIdea && nextSource && evidenceOn(nextIdea, nextSource.id);
    const carried = typedOnto(typed, before, there);
    setTyped(carried);
    setTypedOver(nextIdea && Object.keys(carried).length > 0 ? recordedNow(nextIdea) : null);
  };
  const chooseIdea = (id: string) => {
    carryTo(ideas.find((option) => option.id === id), source);
    setIdeaId(id);
  };
  const startIdea = (title: string) => {
    carryTo(undefined, source);
    setNewTitle(title);
  };
  const chooseSource = (next: SourceRef | undefined) => {
    carryTo(idea, next);
    setSource(next);
  };

  return {
    ideas, idea, chooseIdea, startIdea,
    /** Meant for an idea that is not loaded, so its title is not known here. */
    older: kept !== undefined,
    newTitle, setNewTitle, source, chooseSource, recorded, stance, setStance, saving, complete, save,
    /** Something was typed that is stored nowhere. */
    dirty: Boolean(newTitle?.trim() || Object.values(typed).some((text) => text.trim())),
    putAway: () => keepEntry(userId, "evidence", held()),
    bind: (key: EvidenceText) => ({
      value: texts[key],
      onChange: (event: { target: { value: string } }) => {
        const text = event.target.value;
        if (idea && typedOver?.id !== idea.id) setTypedOver(recordedNow(idea));
        setTyped((current) => ({ ...current, [key]: text }));
      },
    }),
    problem: (key: EvidenceText) => (over(key) > 0 ? `${over(key)} characters over the limit of ${EVIDENCE_LIMITS[key]}.` : undefined),
  };
}

export type EvidenceEntry = ReturnType<typeof useEvidenceEntry>;
