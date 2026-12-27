import { useState } from "react";
import { toast } from "sonner";

import { createdToastId } from "../../hooks/useEntityCrud";
import { useIdeas } from "../../hooks/useIdeas";
import { onAccountChange } from "../../lib/accountState";
import { evidenceOn, type Evidence, type EvidenceSides } from "../../lib/ideaEvidence";
import { EVIDENCE_LIMITS } from "../../lib/ideaLimits";
import { isHeldBack } from "../../lib/rowSaves";
import { navigateToView, pathForView } from "../../lib/softNavigation";
import { useAppStore } from "../../store/appStore";
import type { Idea } from "../../types/database";
import type { SourceRef } from "./sources";

export interface EvidenceRequest {
  /** The paper or note to use. Without it, the form asks. */
  source?: SourceRef | undefined;
  /** The idea to use it in. Without it, the form asks, and can start a new one. */
  ideaId?: string | undefined;
  /** A passage selected in the source, and where in it that is. */
  quote?: string | undefined;
  place?: string | undefined;
}

export type Stance = keyof EvidenceSides;
type Text = keyof typeof EVIDENCE_LIMITS;
const TEXTS = Object.keys(EVIDENCE_LIMITS) as Text[];

/** Reading for one idea means using many sources in it, so the next form starts from it. */
let lastIdeaId: string | null = null;
onAccountChange(() => { lastIdeaId = null; });

/** What is recorded already, followed by what was just selected, unless it says so already. */
const added = (recorded = "", selected = "", separator: string) =>
  !recorded || recorded.includes(selected) ? recorded || selected : `${recorded}${separator}${selected}`;

/** One entry of evidence while it is being written: which source, in which idea, and what it says. */
export function useEvidenceEntry(request: EvidenceRequest, onSaved: () => void) {
  const ideas = useAppStore((state) => state.ideas);
  const { createIdea, updateIdea } = useIdeas(useAppStore((state) => state.user?.id));

  const [source, setSource] = useState(request.source);
  const [ideaId, setIdeaId] = useState(
    () => request.ideaId ?? ideas.find((idea) => idea.id === lastIdeaId && !idea.archived_at)?.id,
  );
  /** The title of an idea that does not exist yet; null while an existing one is chosen. */
  const [newTitle, setNewTitle] = useState<string | null>(null);
  // Only what was typed here. Everything else shows what is recorded for the pair that is chosen.
  const [typed, setTyped] = useState<Partial<Record<Text, string>>>({});
  const [judged, setStance] = useState<Stance>();
  const [saving, setSaving] = useState(false);

  const idea = newTitle === null ? ideas.find(({ id }) => id === ideaId) : undefined;
  const recorded = idea && source && evidenceOn(idea, source.id);
  const { stance: judgement, rationale = "", locator, quote }: Partial<Evidence> = recorded ?? {};
  const stance: Stance = judged ?? judgement ?? "unjudged";
  const texts: Record<Text, string> = {
    rationale: typed.rationale ?? rationale,
    locator: typed.locator ?? added(locator, request.place, "; "),
    quote: typed.quote ?? added(quote, request.quote, "\n\n"),
  };
  const over = (key: Text) => texts[key].trim().length - EVIDENCE_LIMITS[key];
  const complete = Boolean(source && (idea ?? newTitle?.trim())) && TEXTS.every((key) => over(key) <= 0);

  /** The idea it is stored in, or nothing while it is only in the form. */
  const store = async (kind: SourceRef["kind"], use: string): Promise<Pick<Idea, "id" | "title"> | null> => {
    const annotation = { ...texts, stance: stance === "unjudged" ? undefined : stance };
    // Editing says something about a link, and must not bring one back that was removed elsewhere.
    const change = { evidence_change: recorded ? { annotate: use, annotation } : { kind, use, annotation } };
    if (!idea) return createIdea({ title: newTitle ?? "", ...change });
    return (await updateIdea(idea.id, change, idea.stage)) || isHeldBack("ideas", idea.id) ? idea : null;
  };

  const save = async (): Promise<boolean> => {
    if (!source || !complete || saving) return false;
    setSaving(true);
    const usedIn = await store(source.kind, source.id);
    setSaving(false);
    if (!usedIn) return false;
    const { id, title } = usedIn;
    lastIdeaId = id;
    onSaved();
    // On the idea's own page the evidence is on screen already.
    if (!recorded && !request.ideaId) {
      toast.success(`Used as evidence in “${title}”`, {
        id: createdToastId(id),
        action: { label: "Open idea", onClick: () => navigateToView("ideas", pathForView("ideas", id)) },
      });
    }
    return true;
  };

  return {
    ideas, idea, setIdeaId, newTitle, setNewTitle, source, setSource, recorded, stance, setStance, saving, complete, save,
    /** Something was typed that is stored nowhere. */
    dirty: Boolean(newTitle?.trim() || Object.values(typed).some((text) => text.trim())),
    bind: (key: Text) => ({
      value: texts[key],
      onChange: (event: { target: { value: string } }) => setTyped((current) => ({ ...current, [key]: event.target.value })),
    }),
    problem: (key: Text) => (over(key) > 0 ? `${over(key)} characters over the limit of ${EVIDENCE_LIMITS[key]}.` : undefined),
  };
}

export type EvidenceEntry = ReturnType<typeof useEvidenceEntry>;
