import { useEffect, useState, useSyncExternalStore } from "react";
import { parseRoute } from "../../lib/router";
import { subscribeSoftNavigation } from "../../lib/softNavigation";
import { useAppStore } from "../../store/appStore";

export type TopicLookup = "found" | "missing" | "error";

function subscribe(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  const unsubscribe = subscribeSoftNavigation(onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    unsubscribe();
  };
}

/** The topic id in the address; "" for the index, null outside Topics. */
function addressedTopic() {
  const route = parseRoute(window.location.pathname);
  return route.view === "topics" ? (route.itemId ?? "") : null;
}

const listedTopic = (id: string) => useAppStore.getState().topics.find((topic) => topic.id === id);

/**
 * Keeps the selection in step with `/topics/:id`. A listed topic opens at once;
 * only an owner-scoped read of that id can call it unavailable, so a slow list
 * never reads as a removal.
 */
export function useTopicRoute(
  userId: string | undefined,
  lookup: (topicId: string) => Promise<TopicLookup | undefined>,
) {
  const id = useSyncExternalStore(subscribe, addressedTopic);
  const listed = useAppStore((state) => state.topics.some?.((topic) => topic.id === id) ?? false);
  const retry = useAppStore((state) => state.dataSyncRetryCounters?.topics ?? 0);
  const [missingId, setMissingId] = useState<string | null>(null);

  useEffect(() => {
    if (id === "") useAppStore.getState().setSelectedTopic(null);
  }, [id]);

  useEffect(() => {
    if (!id) return;
    const select = () => {
      const { selectedTopic, setSelectedTopic } = useAppStore.getState();
      const topic = listedTopic(id);
      if (selectedTopic?.id !== id) setSelectedTopic(topic ?? null);
    };
    select();
    if (!userId) return;
    let active = true;
    void lookup(id).then((result) => {
      if (!active) return;
      setMissingId(result === "missing" ? id : null);
      const state = useAppStore.getState();
      if (result === "found") select();
      else if (result === "missing") {
        // Removed since it was listed: drop the stale row and its detail.
        if (listedTopic(id)) state.removeTopic(id);
        if (state.selectedTopic?.id === id) state.setSelectedTopic(null);
      } else if (result === "error" && !listedTopic(id)) {
        state.setDataSyncError("topics", "Couldn’t open the linked topic.");
      }
    });
    return () => {
      active = false;
    };
  }, [id, listed, lookup, retry, userId]);

  return missingId !== null && missingId === id && !listed;
}
