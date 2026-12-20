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
  type AppStoreState,
} from "./useEntityCrud";
import type { Idea, IdeaStage, IdeaStageEvent } from "../types/database";

const IDEA_TRANSACTION_RPC = "save_idea_with_links" as const;
const IDEA_TITLE_MAX_LENGTH = 255;
const IDEA_DESCRIPTION_MAX_LENGTH = 5000;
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
      if (isTitleOnlyUpdate(payload)) {
        // A rename must not replay the tab's cached stage, links or other fields.
        const res = await supabase
          .from("ideas")
          .update({ title: payload.title, updated_at: new Date().toISOString() })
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
    prepareCreate: (ideaData, uid, fail) => {
      // Validate required fields
      if (!ideaData.title || !ideaData.title.trim()) {
        fail("Idea title is required");
        return null;
      }

      const trimmedTitle = ideaData.title.trim();
      let normalizedTitle = trimmedTitle;
      let inferredDescription = ideaData.description?.trim() || "";

      if (!inferredDescription) {
        const lineSplit = trimmedTitle.split(/\n+/);
        if (lineSplit.length > 1) {
          const [firstLine, ...rest] = lineSplit;
          if (firstLine?.trim()) {
            inferredDescription = rest.join(" ").trim();
            normalizedTitle = firstLine.trim();
          }
        }
      }

      if (!inferredDescription) {
        const delimiters = [" — ", " – ", " - ", ": "];
        for (const delimiter of delimiters) {
          if (trimmedTitle.includes(delimiter)) {
            const [maybeTitle, maybeDescription] =
              trimmedTitle.split(delimiter);
            if (maybeTitle?.trim() && maybeDescription?.trim()) {
              normalizedTitle = maybeTitle.trim();
              inferredDescription = maybeDescription.trim();
              break;
            }
          }
        }
      }

      if (normalizedTitle.length > IDEA_TITLE_MAX_LENGTH) {
        fail(`Idea title exceeds ${IDEA_TITLE_MAX_LENGTH} characters`);
        return null;
      }

      if (inferredDescription.length > IDEA_DESCRIPTION_MAX_LENGTH) {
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
        p_description: inferredDescription || null,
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

      if (isTitleOnlyUpdate(updates)) {
        const title = updates.title.trim();
        if (!title || title.length > IDEA_TITLE_MAX_LENGTH) {
          fail(!title ? "Idea title is required" : `Idea title exceeds ${IDEA_TITLE_MAX_LENGTH} characters`);
          return null;
        }
        return { title };
      }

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
        updated_at: new Date().toISOString(),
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
        const rows: Idea[] = data ?? [];
        const state = useAppStore.getState();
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

  return {
    ideas: crud.items,
    loading: crud.loading,
    error: crud.error,
    createIdea: crud.create,
    updateIdea: crud.update,
    deleteIdea: crud.delete,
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

function isTitleOnlyUpdate(updates: Partial<Idea>): updates is Pick<Idea, "title"> {
  return typeof updates.title === "string" && Object.keys(updates).length === 1;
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
