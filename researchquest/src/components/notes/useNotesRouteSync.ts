import { useEffect, useRef } from "react";
import { useAppStore } from "../../store/appStore";
import type { Note } from "../../types/database";
import { parseRoute } from "../../lib/router";
import { subscribeSoftNavigation } from "../../lib/softNavigation";

/** Keeps the selected note and the mobile editor in step with the /notes/:id route. */
export function useNotesRouteSync(
  notes: Note[],
  setSelectedNote: (note: Note | null) => void,
  setIsMobileEditorOpen: (open: boolean) => void,
) {
  const pendingRouteNoteId = useRef<string | null>(null);


  useEffect(() => {
    const syncNotesRoute = () => {
      const route = parseRoute(window.location.pathname);
      if (route.view !== "notes") return;

      const isEditorRoute = route.itemId !== null;
      setIsMobileEditorOpen(isEditorRoute);
      if (!isEditorRoute) {
        pendingRouteNoteId.current = null;
        setSelectedNote(null);
        return;
      }

      const routedNote = useAppStore.getState().notes.find((note) => note.id === route.itemId);
      if (routedNote) {
        pendingRouteNoteId.current = null;
        setSelectedNote(routedNote);
      } else {
        // Notes may not have loaded yet — retry when the list arrives.
        pendingRouteNoteId.current = route.itemId;
      }
    };

    syncNotesRoute();
    window.addEventListener("popstate", syncNotesRoute);
    // Soft navigations don't fire popstate — subscribe so deep-links like
    // /notes/:id select the note the same way back/forward does.
    const unsubscribeSoft = subscribeSoftNavigation(syncNotesRoute);
    return () => {
      window.removeEventListener("popstate", syncNotesRoute);
      unsubscribeSoft();
    };
  }, [setSelectedNote]);

  // Consume a pending deep-link id once the notes list has loaded.
  useEffect(() => {
    if (!pendingRouteNoteId.current) return;
    const routedNote = notes.find((note) => note.id === pendingRouteNoteId.current);
    if (routedNote) {
      pendingRouteNoteId.current = null;
      setSelectedNote(routedNote);
    }
  }, [notes, setSelectedNote]);
}
