import { useRef, useState } from "react";
import { toast } from "sonner";
import { getPaperTopicOrigin } from "../lib/paperTopicOrigin";
import { compareNewestLibraryRows } from "../lib/libraryContinuation";
import { navigateToView } from "../lib/softNavigation";
import { useAppStore } from "../store/appStore";
import type { Paper } from "../types/database";
import { logger } from "../utils/logger";
import { isArchivedNote } from "../utils/noteArchive";
import { useNotes } from "./useNotes";
import { useTopics } from "./useTopics";

export function usePaperLinkedNote(paper: Paper) {
  const userId = useAppStore.getState().user?.id;
  const { createNote } = useNotes(userId);
  const { getTopicIdsForEntity, attachTopicToEntity } = useTopics(userId, {
    owner: false,
  });

  // The note already written about this paper: the one to go back to.
  const existing = useAppStore((state) => (state.notes ?? [])
    .filter((note) => !isArchivedNote(note) && note.linked_entity_ids?.includes(paper.id))
    .sort(compareNewestLibraryRows)[0]);
  const openLinkedNote = () => {
    if (!existing) return;
    useAppStore.getState().setSelectedNote(existing);
    useAppStore.getState().setSelectedPaper(null);
    navigateToView("notes", `/notes/${existing.id}`);
  };

  const inFlight = useRef(false);
  const [isCreatingLinkedNote, setIsCreatingLinkedNote] = useState(false);

  const createPaperLinkedNote = async () => {
    // Lock synchronously, before a rerender can disable the button.
    if (inFlight.current) return;
    inFlight.current = true;
    setIsCreatingLinkedNote(true);
    try {
      const originTopicId = getPaperTopicOrigin(paper.id);
      const newNote = await createNote({
        title: `Notes on: ${paper.title}`,
        markdown_body: `# ${paper.title}\n\n[Paper Source](${paper.source_url || (paper.doi ? `https://doi.org/${paper.doi}` : "#")})\n\n## Summary\n${paper.abstract || ""}\n\n## Notes\n`,
        linked_entity_ids: [paper.id],
      });

      if (!newNote) return;

      if (originTopicId) {
        try {
          // The URL records intent; only inherit a topic still linked to this paper.
          const topicIds = await getTopicIdsForEntity(paper.id, "paper");
          if (topicIds.includes(originTopicId)) {
            await attachTopicToEntity(originTopicId, newNote.id, "note");
          }
        } catch (error) {
          logger.error("Failed to carry the paper's topic to the note", error);
          toast.error("Note created, but its topic could not be linked.");
        }
      }

      useAppStore.getState().setSelectedNote(newNote);
      useAppStore.getState().setSelectedPaper(null);
      navigateToView("notes", `/notes/${newNote.id}`);
    } finally {
      inFlight.current = false;
      setIsCreatingLinkedNote(false);
    }
  };

  return { createPaperLinkedNote, isCreatingLinkedNote, openLinkedNote: existing ? openLinkedNote : null };
}
