import { useEffect, useState } from "react";
import { toast } from "sonner";

import { createdToastId } from "../../hooks/useEntityCrud";
import { useIdeas } from "../../hooks/useIdeas";
import { onAccountChange } from "../../lib/accountState";
import { evidenceOn } from "../../lib/ideaEvidence";
import { EVIDENCE_LIMITS } from "../../lib/ideaLimits";
import { dropEntry, keepEntry } from "../../lib/keptEntry";
import { isHeldBack } from "../../lib/rowSaves";
import { navigateToView, pathForView } from "../../lib/softNavigation";
import { useAppStore } from "../../store/appStore";
import type { Idea, IdeaEvidenceChange } from "../../types/database";
import {
  baseOf, fieldsFor, keptFor, recordedNow, typedOnto,
  type EvidenceRequest, type EvidenceText, type KeptEvidence, type Typed, type TypedOver,
} from "./keptEvidence";
import type { SourceRef } from "./sources";

export type { EvidenceRequest, Stance } from "./keptEvidence";

const TEXTS = Object.keys(EVIDENCE_LIMITS) as EvidenceText[];

/** Reading for one idea means using many sources in it, so the next form starts from it. */
let lastIdeaId: string | null = null;
onAccountChange(() => { lastIdeaId = null; });
const lastIdea = (ideas: Idea[]) => ideas.find((idea) => idea.id === lastIdeaId && !idea.archived_at)?.id;

/** The form as it opens: what was asked for, or what an ended session left in it. */
function useStart(userId: string | undefined, request: EvidenceRequest): KeptEvidence {
  const [kept] = useState(() => keptFor(userId, request));
  // From here on the form holds it.
  useEffect(() => { if (kept) dropEntry(userId, "evidence"); }, [kept, userId]);
  return kept ?? { typed: {}, change: {}, source: request.source, ideaId: request.ideaId ?? lastIdea(useAppStore.getState().ideas) };
}

/** Whether a new idea came back with all that was recorded in it. */
function isWhole(created: Idea, { id }: SourceRef, texts: Record<EvidenceText, string>): boolean {
  const stored = evidenceOn(created, id);
  return stored !== undefined && TEXTS.every((key) => (stored[key] ?? "") === texts[key].trim());
}

/** One entry of evidence while it is being written: which source, in which idea, and what it says. */
export function useEvidenceEntry(request: EvidenceRequest, onSaved: () => void) {
  const ideas = useAppStore((state) => state.ideas);
  const userId = useAppStore((state) => state.user?.id);
  const { createIdea, updateIdea } = useIdeas(userId);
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

  const idea = newTitle === null ? ideas.find(({ id }) => id === ideaId) : undefined;
  const { recorded, stance, texts } = fieldsFor(idea, { ...request, source }, typed, judged);
  const over = (key: EvidenceText) => texts[key].trim().length - EVIDENCE_LIMITS[key];
  const complete = Boolean(source && (idea ?? newTitle?.trim())) && TEXTS.every((key) => over(key) <= 0);

  const changeFor = ({ kind, id }: SourceRef): IdeaEvidenceChange => {
    const annotation = { ...texts, stance: stance === "unjudged" ? undefined : stance };
    // Editing says something about a link, and must not bring one back that was removed elsewhere.
    return recorded ? { annotate: id, annotation } : { kind, use: id, annotation };
  };

  /** The idea it is stored in, or nothing while it is only in the form. */
  const store = async (from: SourceRef): Promise<Pick<Idea, "id" | "title"> | null> => {
    const change = { evidence_change: changeFor(from) };
    if (idea) {
      return (await updateIdea(idea.id, change, idea.stage, baseOf(typedOver, idea.id))) || isHeldBack("ideas", idea.id) ? idea : null;
    }
    const created = await createIdea({ title: newTitle ?? "", ...change });
    if (!created || isHeldBack("ideas", created.id) || isWhole(created, from, texts)) return created;
    // The idea exists without all of it, so the form stays and the next try adds the rest.
    toast.error(`“${created.title}” was added, but not all of the evidence was stored. Save it again.`, { id: createdToastId(created.id) });
    setNewTitle(null);
    setIdeaId(created.id);
    return null;
  };

  const save = async (): Promise<boolean> => {
    if (!source || !complete || saving) return false;
    setSaving(true);
    const usedIn = await store(source);
    setSaving(false);
    if (!usedIn) return false;
    const { id, title } = usedIn;
    lastIdeaId = id;
    onSaved();
    // On the idea's own page the evidence is on screen already.
    if (!recorded && !request.ideaId && !isHeldBack("ideas", id)) {
      toast.success(`Used as evidence in “${title}”`, {
        id: createdToastId(id),
        action: { label: "Open idea", onClick: () => navigateToView("ideas", pathForView("ideas", id)) },
      });
    }
    return true;
  };

  const chooseIdea = (id: string) => {
    const next = ideas.find((option) => option.id === id);
    setTypedOver(next ? recordedNow(next) : null);
    setTyped((current) => typedOnto(next, source, current));
    setIdeaId(id);
  };

  return {
    ideas, idea, setIdeaId: chooseIdea, newTitle, setNewTitle, source, setSource, recorded, stance, setStance, saving, complete, save,
    /** Something was typed that is stored nowhere. */
    dirty: Boolean(newTitle?.trim() || Object.values(typed).some((text) => text.trim())),
    putAway: () => keepEntry(userId, "evidence", {
      typed, change: source ? changeFor(source) : {}, source, ideaId, newTitle, judged, typedOver,
    } satisfies KeptEvidence),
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
