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
import { sortByUpdatedAt } from "../utils/sort";
import { preferNewerByUpdatedAt } from "../utils/collections";
import type { Idea, IdeaStage, IdeaStageEvent } from "../types/database";
import { IDEA_DESCRIPTION_MAX_LENGTH, IDEA_TITLE_MAX_LENGTH } from "../lib/ideaLimits";

const IDEA_TRANSACTION_RPC = "save_idea_with_links" as const;
const IDEA_CRITERIA_MAX_LENGTH = 2000;
const IDEA_RATIONALE_MAX_LENGTH = 500;
const IDEA_STAGE_HISTORY_LIMIT = 100;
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
    tableName: "ideas",
    // No `sort` override: ideas use the shared sortByUpdatedAt default.
    updateGuard: "after",
    updateReturnsData: true,
    resyncSelectedOnDeleteRevert: true,
    insert: async (payload) => {
      const res = await supabase.rpc(IDEA_TRANSACTION_RPC, payload);
      return { data: res.data ?? null, error: res.error };
    },
    update: async (id, payload) => {
      if (isDirectUpdate(payload)) {
        // A rename, rating or pin must not replay the tab's cached stage, links
        // or other fields. Ratings and pins leave updated_at (and so the
        // stage-card order) untouched.
        const res = await supabase
          .from("ideas")
          .update({
            ...pickDirectFields(payload),
            ...(typeof payload.title === "string" ? { updated_at: new Date().toISOString() } : {}),
          })
          .eq("id", id)
          .eq("user_id", userId)
          .select()
          .single();
        return { data: res.data ?? null, error: res.error };
      }

      const res = await supabase.rpc(
        IDEA_TRANSACTION_RPC,
        buildUpdateRpcArgs(userId, id, payload),
      );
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
    prepareUpdate: (current, updates, fail) => {
      if (!current) return null;

      if (isDirectUpdate(updates)) return prepareDirectUpdate(updates, fail);

      const mergedForRPC = mergeIdea(current, updates);

      if (mergedForRPC.title.length > IDEA_TITLE_MAX_LENGTH) {
        fail(`Idea title exceeds ${IDEA_TITLE_MAX_LENGTH} characters`);
        return null;
      }

      if (
        (mergedForRPC.description?.length ?? 0) > IDEA_DESCRIPTION_MAX_LENGTH
      ) {
        fail(
          `Idea description exceeds ${IDEA_DESCRIPTION_MAX_LENGTH} characters`,
        );
        return null;
      }

      const detailError = validateIdeaDetails(mergedForRPC);
      if (detailError) {
        fail(detailError);
        return null;
      }

      // The RPC preserves stored research details whose keys are absent. Do not
      // send stale values from the cached row with an unrelated edit.
      for (const key of IDEA_DETAIL_KEYS) {
        if (updates[key] === undefined) delete mergedForRPC[key];
      }
      return mergedForRPC;
    },
    buildOptimisticEntity: (current, _payload, updates) => {
      const rawDescription = mergedDescription(current, updates);
      const { stage_change_reason: reason, ...visibleUpdates } = updates;
      const nextStage = updates.stage ?? current.stage;
      const merged: Idea = {
        ...current,
        ...visibleUpdates,
        ...(nextStage !== current.stage
          ? { stage_history: appendStageEvent(current, nextStage, reason) }
          : {}),
        title: (updates.title ?? current.title).trim(),
        ...(rawDescription !== undefined
          ? { description: rawDescription }
          : {}),
        stage: updates.stage ?? current.stage,
        linked_note_ids: updates.linked_note_ids ?? current.linked_note_ids ?? [],
        linked_paper_ids:
          updates.linked_paper_ids ?? current.linked_paper_ids ?? [],
        updated_at: isMetaOnlyUpdate(updates)
          ? current.updated_at
          : new Date().toISOString(),
      };
      return merged;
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

/** Normalize the merged description for an idea update (shared by payload + optimistic builds). */
function mergedDescription(
  current: Idea,
  updates: Partial<Idea>,
): string | undefined {
  const rawDescription = Object.prototype.hasOwnProperty.call(
    updates,
    "description",
  )
    ? (updates.description ?? "").toString().trim()
    : (current.description ?? "");
  return rawDescription ? rawDescription : undefined;
}

const IDEA_RATING_KEYS = ["priority_impact", "priority_effort", "priority_confidence"] as const;
const IDEA_DIRECT_KEYS = ["title", ...IDEA_RATING_KEYS, "pin_order"] as const;
type IdeaDirectFields = Partial<Pick<Idea, (typeof IDEA_DIRECT_KEYS)[number]>>;

/** Rename, rating and pin edits touch only their own columns, never the RPC. */
function isDirectUpdate(updates: Partial<Idea>): boolean {
  const keys = Object.keys(updates).filter((key) => updates[key as keyof Idea] !== undefined);
  return (
    keys.length > 0 &&
    keys.every((key) => (IDEA_DIRECT_KEYS as readonly string[]).includes(key)) &&
    (updates.title === undefined || typeof updates.title === "string")
  );
}

function prepareDirectUpdate(
  updates: Partial<Idea>,
  fail: (message: string) => void,
): IdeaDirectFields | null {
  const direct = pickDirectFields(updates);
  if (typeof direct.title === "string") {
    const title = direct.title.trim();
    if (!title || title.length > IDEA_TITLE_MAX_LENGTH) {
      fail(!title ? "Idea title is required" : `Idea title exceeds ${IDEA_TITLE_MAX_LENGTH} characters`);
      return null;
    }
    direct.title = title;
  }
  const badRating = IDEA_RATING_KEYS.some((key) => {
    const value = direct[key];
    return value != null && !(Number.isInteger(value) && value >= 1 && value <= 5);
  });
  if (badRating) {
    fail("Ratings must be whole numbers from 1 to 5");
    return null;
  }
  if (direct.pin_order != null && !(Number.isInteger(direct.pin_order) && direct.pin_order >= 0)) {
    fail("Pin position is invalid");
    return null;
  }
  return direct;
}

function pickDirectFields(updates: Partial<Idea>): IdeaDirectFields {
  const picked: IdeaDirectFields = {};
  for (const key of IDEA_DIRECT_KEYS) {
    if (updates[key] !== undefined) (picked as Record<string, unknown>)[key] = updates[key];
  }
  return picked;
}

/** True for rating/pin-only edits, which are not content edits. */
function isMetaOnlyUpdate(updates: Partial<Idea>): boolean {
  return isDirectUpdate(updates) && updates.title === undefined;
}

/** Full merged idea used as the RPC payload for save_idea_with_links. */
function mergeIdea(current: Idea, updates: Partial<Idea>): Idea {
  return {
    ...current,
    ...updates,
    title: (updates.title ?? current.title).trim(),
    description: mergedDescription(current, updates),
    stage: updates.stage ?? current.stage,
    linked_note_ids: updates.linked_note_ids ?? current.linked_note_ids ?? [],
    linked_paper_ids: updates.linked_paper_ids ?? current.linked_paper_ids ?? [],
  };
}

function buildUpdateRpcArgs(
  userId: string | undefined,
  id: string,
  payload: Partial<Idea>,
) {
  const details = buildDetailsPayload(payload);
  const stageReason = payload.stage_change_reason?.trim();
  return {
    p_user_id: userId,
    p_idea_id: id,
    p_title: payload.title,
    p_description: payload.description ?? null,
    p_stage: payload.stage,
    p_linked_note_ids: payload.linked_note_ids ?? [],
    p_linked_paper_ids: payload.linked_paper_ids ?? [],
    ...(stageReason ? { p_stage_reason: stageReason } : {}),
    ...(details ? { p_details: details } : {}),
  };
}

function appendStageEvent(
  current: Idea,
  nextStage: IdeaStage,
  reason: string | undefined,
): IdeaStageEvent[] {
  const trimmed = reason?.trim().slice(0, IDEA_RATIONALE_MAX_LENGTH);
  const history = Array.isArray(current.stage_history) ? current.stage_history : [];
  return [
    ...history,
    {
      from: current.stage,
      to: nextStage,
      at: new Date().toISOString(),
      ...(trimmed ? { reason: trimmed } : {}),
    },
  ].slice(-IDEA_STAGE_HISTORY_LIMIT);
}

/** Client-side mirror of the limits enforced by save_idea_with_links. */
function validateIdeaDetails(idea: Partial<Idea>): string | null {
  for (const [field, label] of [
    ["success_criteria", "Success criterion"],
    ["falsification_criteria", "Falsification criterion"],
  ] as const) {
    if ((idea[field]?.length ?? 0) > IDEA_CRITERIA_MAX_LENGTH) {
      return `${label} exceeds ${IDEA_CRITERIA_MAX_LENGTH} characters`;
    }
  }
  for (const annotation of Object.values(idea.evidence_annotations ?? {})) {
    if ((annotation.rationale?.length ?? 0) > IDEA_RATIONALE_MAX_LENGTH) {
      return `Evidence rationale exceeds ${IDEA_RATIONALE_MAX_LENGTH} characters`;
    }
  }
  if (idea.next_review_date && !REVIEW_DATE_PATTERN.test(idea.next_review_date)) {
    return "Review date must be a valid date";
  }
  return null;
}
