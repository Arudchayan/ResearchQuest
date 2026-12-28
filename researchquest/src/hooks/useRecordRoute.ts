import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

import { askBeforeLeaving } from "../lib/unsavedText";
import { parseRoute, type AppView } from "../lib/router";
import { goBack, pathForView, softNavigate, subscribeSoftNavigation } from "../lib/softNavigation";

/** On a history entry whose predecessor is the list the record was opened from. */
const FROM_LIST = "rqFromList";

const openInAddress = (view: AppView) => {
  const route = parseRoute(window.location.pathname);
  return route.view === view ? { id: route.itemId } : null;
};

/**
 * Keeps the open record of a view and the address the same, so a reload, a
 * copied link and Back do what they say.
 *
 * Opening a record from the list adds one step to the history, and going from
 * one record to the next replaces it: Back always returns to the list. A record
 * that is deleted takes its address with it. Workspace does the other half, and
 * selects the record an address names once it is loaded.
 *
 * Use `open` and `close` for everything the user does. They ask first when a
 * form in the way holds unsaved text.
 */
export function useRecordRoute<T extends { id: string }>(
  view: AppView,
  selected: T | null,
  select: (record: T | null) => void,
): { open: (record: T) => void; close: () => void } {
  const selectedId = selected?.id ?? null;
  const previous = useRef(selectedId);

  const show = useCallback((id: string) => {
    const fromList = openInAddress(view)?.id === null;
    softNavigate(pathForView(view, id), {
      replace: Boolean(window.history.state?.[FROM_LIST]),
      state: fromList ? { [FROM_LIST]: true } : {},
    });
  }, [view]);

  const showList = useCallback(() => {
    const list = pathForView(view);
    const fromList = Boolean(window.history.state?.[FROM_LIST]);
    // Forward must not lead back to a record that may be gone.
    softNavigate(list, { replace: true });
    if (fromList) goBack();
  }, [view]);

  const open = useCallback((record: T) => {
    askBeforeLeaving(() => {
      previous.current = record.id;
      select(record);
      show(record.id);
    });
  }, [select, show]);

  const close = useCallback(() => {
    askBeforeLeaving(() => {
      previous.current = null;
      select(null);
      showList();
    });
  }, [select, showList]);

  // Nothing is open at the list's own address, however it was reached.
  useLayoutEffect(() => {
    const closeOnList = () => {
      if (openInAddress(view)?.id === null) select(null);
    };
    closeOnList();
    window.addEventListener("popstate", closeOnList);
    const unsubscribe = subscribeSoftNavigation(closeOnList);
    return () => {
      window.removeEventListener("popstate", closeOnList);
      unsubscribe();
    };
  }, [view, select]);

  // Deleting, and code elsewhere that selects a record, only change the selection.
  useEffect(() => {
    const before = previous.current;
    previous.current = selectedId;
    if (before === selectedId) return;
    const address = openInAddress(view);
    if (!address) return;
    if (selectedId) {
      if (address.id !== selectedId) show(selectedId);
    } else if (address.id === before) showList();
  }, [selectedId, view, show, showList]);

  return { open, close };
}
