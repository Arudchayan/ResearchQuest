import { supabase } from "../lib/supabase";
import { selectLibraryRows } from "../lib/apiGateway";
import { toast } from "sonner";
import {
  XP_REWARDS,
} from "../utils/gamification";
import { useAppStore } from "../store/appStore";
import {
  useEntityCrud,
  awardXPAndNotify,
  missingRowError,
  type AppStoreState,
} from "./useEntityCrud";
import { recordBackupChange } from "../store/backupStore";
import { IDEAS } from "../lib/rowTables";
import { sortByUpdatedAt } from "../utils/sort";
import { preferNewerByUpdatedAt } from "../utils/collections";
import type { Idea, IdeaStage } from "../types/database";
import { IDEA_DESCRIPTION_MAX_LENGTH, IDEA_TITLE_MAX_LENGTH } from "../lib/ideaLimits";

const IDEA_TRANSACTION_RPC = "save_idea_with_links" as const;
const IDEA_CRITERIA_MAX_LENGTH = 2000;
const IDEA_RATIONALE_MAX_LENGTH = 500;
const REVIEW_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Columns written through `p_details`; absent keys keep the stored value. */
const IDEA_DETAIL_KEYS = [
  "success_criteria",
  "falsification_criteria",
  "evidence_annotations",
  "next_review_date",
  "archived_at",
] as const;

/** Serialize only explicitly supplied research details. */
function buildDetailsPayload(idea: Partial<Idea>): Record<string, unknown> | undefined {
  const details: Record<string, unknown> = {};
  for (const key of IDEA_DETAIL_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(idea, key)) continue;
    const value = idea[key];
    if (value === undefined) continue;
    details[key] = key === "evidence_annotations" ? (value ?? {}) : (value ?? null);
  }
  return Object.keys(details).length > 0 ? details : undefined;
}

const selectIdeas = (state: AppStoreState) => state.ideas;
const selectSetIdeas = (state: AppStoreState) => state.setIdeas;
const selectIdeasLoading = (state: AppStoreState) => state.ideasLoading;
const selectSelectedIdea = (state: AppStoreState) => state.selectedIdea;
const selectSetSelectedIdea = (state: AppStoreState) => state.setSelectedIdea;

export function useIdeas(userId: string | undefined) {
  const crud = useEntityCrud<Idea, Partial<Idea>, IdeaStage | undefined>({
    userId,
    items: selectIdeas,
    setItems: selectSetIdeas,
    loading: selectIdeasLoading,
    selected: selectSelectedIdea,
    setSelected: selectSetSelectedIdea,
    entityLabel: "Idea",
    entityPlural: "ideas",
    createVerb: "create",
    table: IDEAS,
    resyncSelectedOnDeleteRevert: true,
    insert: async (payload) => {
      const res = await supabase.rpc(IDEA_TRANSACTION_RPC, payload);
      return { data: res.data ?? null, error: res.error };
    },
    delete: async (id) => {
      const { data, error } = await supabase
        .from("ideas").delete().eq("id", id).eq("user_id", userId)
        .select().maybeSingle();
      // DELETE RETURNING gives Undo the exact version removed, even if a
      // different tab saved after this tab last read the idea.
      return { data: data ?? null, error: error ?? (data ? null : missingRowError("Idea")) };
    },
    restore: async (payload) => {
      const { data, error } = await supabase.from("ideas")
        .upsert(payload, { onConflict: "id", ignoreDuplicates: true })
        .select().maybeSingle();
      return { data: data ?? null, error: error ?? (data ? null : {
        message: "This idea already exists. Undo did not replace it.",
      }) };
    },
    prepareCreate: (ideaData, uid, fail) => {
      // Validate required fields
      if (!ideaData.title || !ideaData.title.trim()) {
        fail("Idea title is required");
        return null;
      }

      // Explicit Title/Description fields are saved as entered (trimmed only);
      // nothing here splits a title on delimiters.
      const normalizedTitle = ideaData.title.trim();
      const description = ideaData.description?.trim() || "";

      if (normalizedTitle.length > IDEA_TITLE_MAX_LENGTH) {
        fail(`Idea title exceeds ${IDEA_TITLE_MAX_LENGTH} characters`);
        return null;
      }

      if (description.length > IDEA_DESCRIPTION_MAX_LENGTH) {
        fail(
          `Idea description exceeds ${IDEA_DESCRIPTION_MAX_LENGTH} characters`,
        );
        return null;
      }

      const details = buildDetailsPayload(ideaData);
      return {
        p_user_id: uid,
        p_idea_id: null,
        p_title: normalizedTitle,
        p_description: description || null,
        p_stage: ideaData.stage || "Seed",
        p_linked_note_ids:
          ideaData.linked_note_ids && Array.isArray(ideaData.linked_note_ids)
            ? ideaData.linked_note_ids
            : null,
        p_linked_paper_ids:
          ideaData.linked_paper_ids && Array.isArray(ideaData.linked_paper_ids)
            ? ideaData.linked_paper_ids
            : null,
        ...(details ? { p_details: details } : {}),
      };
    },
    prepareUpdate: (_current, updates, fail) => {
      const { edit, problem } = cleanIdeaEdit(updates);
      if (!problem) return edit;
      fail(problem);
      return null;
    },
    onCreateNullData: async (setError) => {
      setError("Idea could not be created. Please try again.");
      toast.error("Idea could not be created. Please try again.");
      if (!userId) return;
      const { data, error } = await selectLibraryRows("ideas", userId);
      if (error) {
        setError(error.message);
      } else {
        const state = useAppStore.getState();
        const rows = preferNewerByUpdatedAt<Idea>(data ?? [], state.ideas);
        state.setIdeas(rows);
        const fresh = rows.find((idea) => idea.id === state.selectedIdea?.id);
        if (fresh) state.setSelectedIdea(fresh);
      }
    },
    afterUpdateSuccess: (uid, payload, _snapshot, oldStage) => {
      const stage = payload.stage;
      if (stage && stage !== oldStage) {
        toast.success(`Idea stage updated to ${stage}`);
      }

      if (stage && oldStage && stage !== oldStage && uid) {
        const stages: IdeaStage[] = [
          "Seed",
          "Developing",
          "Supported",
          "Mature",
        ];
        const oldIndex = stages.indexOf(oldStage);
        const newIndex = stages.indexOf(stage);

        if (newIndex > oldIndex) {
          awardXPAndNotify(
            uid,
            XP_REWARDS.ADVANCE_IDEA_STAGE,
            "advance_idea_stage",
          );
        }
      }
    },
    xpCreate: { reward: XP_REWARDS.CREATE_IDEA, action: "create_idea" },
  });

  const appendResearch = async (id: string, researchText: string) => {
    if (!userId || useAppStore.getState().user?.id !== userId) {
      throw new Error("Sign in to save research insights.");
    }

    // Read from storage, not the tab cache. If another write wins between
    // read and update, retry against that version; never send cached fields.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { data: current, error: readError } = await supabase.from("ideas")
        .select("description,updated_at").eq("id", id).eq("user_id", userId).maybeSingle();
      if (readError) throw new Error(readError.message);
      if (!current) throw new Error("This idea no longer exists. Research was not saved.");
      // A retry after a write that did land (lost response) must not append twice.
      const stored = current.description ?? "";
      const description = stored.includes(researchText.trim()) ? stored : (stored + researchText).trim();
      if (description.length > IDEA_DESCRIPTION_MAX_LENGTH) {
        throw new Error(`Research was not saved. The description would exceed ${IDEA_DESCRIPTION_MAX_LENGTH} characters.`);
      }
      if (useAppStore.getState().user?.id !== userId) {
        throw new Error("The active account changed. Research was not saved.");
      }
      const { data: saved, error: writeError } = await supabase.from("ideas")
        .update({ description })
        .eq("id", id).eq("user_id", userId).eq("updated_at", current.updated_at)
        .select().maybeSingle();
      if (writeError) throw new Error(writeError.message);
      if (!saved) continue;

      const state = useAppStore.getState();
      if (state.user?.id === userId) {
        state.setIdeas(sortByUpdatedAt(state.ideas.map((idea) => idea.id === id ? saved : idea)));
        if (state.selectedIdea?.id === id) state.setSelectedIdea(saved);
        recordBackupChange(userId);
      }
      return;
    }
    throw new Error("This idea changed while research was being saved. Retry the save.");
  };

  return {
    ideas: crud.items,
    loading: crud.loading,
    error: crud.error,
    createIdea: crud.create,
    updateIdea: crud.update,
    deleteIdea: crud.deleteWithSnapshot,
    appendResearch,
    restoreIdea: crud.restore,
  };
}

const IDEA_RATING_KEYS = ["priority_impact", "priority_effort", "priority_confidence"] as const;

/** An edit as it is stored: trimmed, blanks cleared, only the fields it names. */
function cleanIdeaEdit(updates: Partial<Idea>): { edit: Partial<Idea>; problem: string | null } {
  const edit = Object.fromEntries(
    Object.entries(updates).filter(([, value]) => value !== undefined),
  ) as Partial<Idea> & Record<string, unknown>;
  if (edit.title !== undefined) edit.title = edit.title.trim();
  for (const key of ["description", "success_criteria", "falsification_criteria"] as const) {
    if (key in edit) Object.assign(edit, { [key]: edit[key]?.trim() || null });
  }
  if ("evidence_annotations" in edit) edit.evidence_annotations ??= {};
  for (const key of ["linked_note_ids", "linked_paper_ids"] as const) {
    if (edit[key]) edit[key] = [...new Set(edit[key])];
  }
  return { edit, problem: ideaEditProblem(edit) };
}

const isWholeNumber = (value: number, min: number, max = Infinity) =>
  Number.isInteger(value) && value >= min && value <= max;

const IDEA_TEXT_LIMITS = [
  ["title", "Idea title", IDEA_TITLE_MAX_LENGTH],
  ["description", "Idea description", IDEA_DESCRIPTION_MAX_LENGTH],
  ["success_criteria", "Success criterion", IDEA_CRITERIA_MAX_LENGTH],
  ["falsification_criteria", "Falsification criterion", IDEA_CRITERIA_MAX_LENGTH],
] as const;

/** The limits save_idea_with_links and the table enforce, said before asking them. */
function ideaEditProblem(edit: Partial<Idea>): string | null {
  if (edit.title === "") return "Idea title is required";
  for (const [field, label, limit] of IDEA_TEXT_LIMITS) {
    if ((edit[field]?.length ?? 0) > limit) return `${label} exceeds ${limit} characters`;
  }
  const annotations = Object.values(edit.evidence_annotations ?? {});
  if (annotations.some(({ rationale }) => (rationale?.length ?? 0) > IDEA_RATIONALE_MAX_LENGTH)) {
    return `Evidence rationale exceeds ${IDEA_RATIONALE_MAX_LENGTH} characters`;
  }
  if (edit.next_review_date && !REVIEW_DATE_PATTERN.test(edit.next_review_date)) {
    return "Review date must be a valid date";
  }
  if (IDEA_RATING_KEYS.some((key) => edit[key] != null && !isWholeNumber(edit[key], 1, 5))) {
    return "Ratings must be whole numbers from 1 to 5";
  }
  return edit.pin_order != null && !isWholeNumber(edit.pin_order, 0) ? "Pin position is invalid" : null;
}
