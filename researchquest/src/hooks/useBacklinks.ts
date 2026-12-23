import { useMemo } from "react";
import { useAppStore } from "../store/appStore";
import { deriveTitleFromMarkdown } from "../utils/text";
import { noteLinkPassages, type LinkPassage } from "../utils/noteLinks";
import type { Note } from "../types/database";

export interface BacklinkItem {
  id: string;
  title: string;
  type: "note" | "idea";
  updated_at: string;
  /** Where a referring note links here in its text; none for a stored relationship alone. */
  passages?: LinkPassage[];
}

/**
 * A note refers to the entity by stored relationship (linked_entity_ids) or,
 * when the entity is a note, by a link in its text.
 */
function noteBacklink(note: Note, entityId: string, entityType: "note" | "paper" | "idea"): BacklinkItem | null {
  const passages = entityType === "note" && note.id !== entityId
    ? noteLinkPassages(note.markdown_body ?? "", entityId)
    : [];
  if (passages.length === 0 && !note.linked_entity_ids?.includes(entityId)) return null;
  return {
    id: note.id,
    title: note.title?.trim() || deriveTitleFromMarkdown(note.markdown_body),
    type: "note",
    updated_at: note.updated_at,
    passages,
  };
}

export function useBacklinks(
  entityId: string | null,
  entityType: "note" | "paper" | "idea" | null,
  userId: string | undefined,
  options: { enabled?: boolean } = {},
) {
  const { enabled = true } = options;

  // Performance: Use global store cache instead of redundant Supabase queries
  // The app already loads all notes and ideas via useDataSync/useAppStore.
  // We can filter them in memory which is instant and reactive to realtime updates.
  const notes = useAppStore((state) => state.notes);
  const ideas = useAppStore((state) => state.ideas);
  const notesLoading = useAppStore((state) => state.notesLoading);
  const ideasLoading = useAppStore((state) => state.ideasLoading);

  const backlinks = useMemo(() => {
    if (!enabled || !entityId || !entityType || !userId) return [];

    const results: BacklinkItem[] = [];

    // 1. Find notes that link to this entity
    for (let i = 0; i < notes.length; i++) {
      const item = noteBacklink(notes[i], entityId, entityType);
      if (item) results.push(item);
    }

    // 2. Find ideas that link to this entity
    // ideas have linked_note_ids and linked_paper_ids
    for (let i = 0; i < ideas.length; i++) {
      const idea = ideas[i];
      let isLinked = false;

      if (entityType === "note") {
        if (idea.linked_note_ids && idea.linked_note_ids.includes(entityId)) {
          isLinked = true;
        }
      } else if (entityType === "paper") {
        if (idea.linked_paper_ids && idea.linked_paper_ids.includes(entityId)) {
          isLinked = true;
        }
      }

      if (isLinked) {
        results.push({
          id: idea.id,
          title: idea.title,
          type: "idea" as const,
          updated_at: idea.updated_at,
        });
      }
    }

    // Sort by updated_at desc
    return results.sort((a, b) => {
      // Optimized string comparison for ISO dates
      if (b.updated_at > a.updated_at) return 1;
      if (b.updated_at < a.updated_at) return -1;
      return 0;
    });
  }, [entityId, entityType, userId, enabled, notes, ideas]);

  return {
    backlinks,
    // Show loading only if the store is still initializing the collections
    loading: notesLoading || ideasLoading,
  };
}
