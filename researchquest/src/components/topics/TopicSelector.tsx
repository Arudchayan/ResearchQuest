import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Plus, X, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../../lib/supabase";
import { useUnsavedForm } from "../../lib/unsavedText";
import { TOPIC_LINKS_CHANGED } from "../../lib/topicLinkEvents";
import { useTopics } from "../../hooks/useTopics";
import type { TopicEntityType, TopicWithCounts } from "../../types/database";
import { useAppStore } from "../../store/appStore";
import { TopicPicker } from "./TopicPicker";
import { findSimilarTopic, useTopicContext } from "./topicContext";
import { SimilarTopicHint } from "./SimilarTopicHint";

interface TopicSelectorProps {
  entityId: string | null;
  entityType: TopicEntityType;
}

export function TopicSelector(props: TopicSelectorProps) {
  const storeUserId = useAppStore((state) => state.user?.id);
  const [userId, setUserId] = useState<string | undefined>(storeUserId);
  useEffect(() => {
    if (storeUserId) {
      setUserId(storeUserId);
      return;
    }

    let active = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (active) setUserId(data.user?.id);
    });
    return () => { active = false; };
  }, [storeUserId]);

  const owner = storeUserId ?? userId;
  return (
    <ScopedTopicSelector key={JSON.stringify([storeUserId, props.entityType, props.entityId])} {...props} userId={owner} />
  );
}

function ScopedTopicSelector({ entityId, entityType, userId }: TopicSelectorProps & { userId?: string }) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [working, setWorking] = useState(false);
  const [pendingTopic, setPendingTopic] = useState<Pick<TopicWithCounts, "id" | "name"> | null>(null);
  const [newTopicName, setNewTopicName] = useState("");
  const busy = useRef(false);
  const mounted = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useLayoutEffect(() => {
    if (pendingTopic && !working && document.activeElement === addButton.current) {
      retryButton.current?.focus();
    }
  }, [pendingTopic, working]);

  const {
    topics,
    loading,
    attachTopicToEntity,
    detachTopicFromEntity,
    getTopicIdsForEntity,
    createTopic,
  } = useTopics(userId, { owner: false });

  useEffect(() => {
    if (!entityId) return;
    let active = true;
    const fetchSelected = async () => {
      setLoadingLinks(true);
      const ids = await getTopicIdsForEntity(entityId, entityType);
      if (!active) return;
      setSelectedIds(ids);
      setLoadingLinks(false);
    };

    void fetchSelected();
    // Links can also be added elsewhere on the same screen (Deep Research).
    const refresh = async () => {
      const ids = await getTopicIdsForEntity(entityId, entityType);
      if (active) setSelectedIds(ids);
    };
    window.addEventListener(TOPIC_LINKS_CHANGED, refresh);
    return () => {
      active = false;
      window.removeEventListener(TOPIC_LINKS_CHANGED, refresh);
    };
  }, [entityId, entityType, getTopicIdsForEntity]);

  // ⚡ PERFORMANCE OPTIMIZATION:
  // Pre-computing a lookup Map reduces the time complexity of finding a topic by ID
  // from O(N) to O(1). When used inside a loop (like rendering selected topics),
  // this prevents O(N*M) performance bottlenecks during hydration or rendering.
  // Impact: Significantly reduces CPU overhead and memory churn for large topic lists.
  const topicsMap = useMemo(
    () => {
      const map = new Map();
      for (let i = 0; i < topics.length; i++) {
        map.set(topics[i].id, topics[i]);
      }
      return map;
    },
    [topics],
  );

  // ⚡ PERFORMANCE OPTIMIZATION:
  // Using a Set for selectedIds lookup reduces time complexity from O(N*M) to O(N+M).
  // Impact: Faster filtering of available topics when many topics are selected.
  const selectedIdsSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const availableTopics = useMemo(
    () => topics.filter((topic) => !selectedIdsSet.has(topic.id) && topic.id !== pendingTopic?.id),
    [pendingTopic?.id, selectedIdsSet, topics],
  );

  const context = useTopicContext(topics);

  const handleAttach = async (topic: Pick<TopicWithCounts, "id">) => {
    if (!entityId) {
      toast.error("Save this item before adding topics");
      return false;
    }
    const success = await attachTopicToEntity(topic.id, entityId, entityType);
    if (success && mounted.current) {
      setSelectedIds((prev) => prev.includes(topic.id) ? prev : [...prev, topic.id]);
    }
    return success;
  };

  const handleDetach = async (topicId: string) => {
    if (!entityId) return;
    const success = await detachTopicFromEntity(topicId, entityId, entityType);
    if (success) {
      setSelectedIds((prev) => prev.filter((id) => id !== topicId));
    }
  };

  const runTopicAction = async (run: () => Promise<void>) => {
    if (busy.current || loadingLinks) return;
    busy.current = true;
    setWorking(true);
    try {
      await run();
    } catch {
      if (mounted.current) toast.error("Couldn’t complete the topic action");
    } finally {
      busy.current = false;
      if (mounted.current) setWorking(false);
    }
  };

  const similar = findSimilarTopic(topics, newTopicName);

  const handleCreate = () => runTopicAction(async () => {
    const name = newTopicName.trim();
    if (!name || !entityId || pendingTopic) return;
    const topic = await createTopic({ name });
    if (!topic || !mounted.current) return;
    setNewTopicName("");
    setPendingTopic({ id: topic.id, name: topic.name });
    if (await handleAttach(topic) && mounted.current) setPendingTopic(null);
  });

  useUnsavedForm(newTopicName.trim() ? { label: `new topic “${newTopicName.trim()}”`, save: handleCreate } : null);

  const retryAttachment = (button: HTMLButtonElement) => runTopicAction(async () => {
    if (!pendingTopic || !await handleAttach(pendingTopic) || !mounted.current) return;
    if (document.activeElement === button) heading.current?.focus();
    setPendingTopic(null);
  });

  return (
    <div className="bg-bg-surface border border-border-subtle rounded-lg p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 ref={heading} tabIndex={-1} className="text-small font-semibold text-text-primary">Topics</h3>
        {(loading || loadingLinks) && (
          <Loader2 className="w-4 h-4 animate-spin text-text-tertiary" />
        )}
      </div>

      {selectedIds.length === 0 ? (
        <p className="text-caption text-text-tertiary" role="status" aria-live="polite">No topics linked yet.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {selectedIds.map((topicId) => {
            const topic = topicsMap.get(topicId);
            if (!topic) return null;
            return (
              <span
                key={topic.id}
                className="inline-flex items-center gap-2 rounded-full bg-primary-50 px-3 py-1 text-caption text-primary-600"
              >
                {topic.name}
                {context.ambiguous(topic) && ` (${context.describe(topic)})`}
                <button
                  type="button"
                  aria-label={`Remove ${topic.name}`}
                  onClick={() => void handleDetach(topic.id)}
                  className="text-text-tertiary hover:text-destructive"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {availableTopics.length > 0 && (
        <TopicPicker
          topics={availableTopics}
          describe={context.describe}
          busy={working || loadingLinks}
          onPick={(topic) => void handleAttach(topic)}
        />
      )}

      <div className="pt-3 border-t border-border-subtle">
        <label htmlFor="new-topic-input" className="block text-caption text-text-secondary mb-1">
          Create and link new topic
        </label>
        <div className="flex gap-2">
          <input
            id="new-topic-input"
            value={newTopicName}
            onChange={(event) => setNewTopicName(event.target.value)}
            disabled={working || pendingTopic !== null}
            placeholder="e.g. Literature Review"
            maxLength={50}
            className="flex-1 rounded-control border border-border-subtle bg-bg-base px-3 py-2 text-small text-text-primary placeholder:text-text-tertiary focus:outline-hidden focus:ring-2 focus:ring-focus"
          />
          <button
            ref={addButton}
            type="button"
            onClick={() => void handleCreate()}
            aria-disabled={working || loadingLinks || pendingTopic !== null || !entityId || !newTopicName.trim()}
            className="inline-flex items-center gap-2 rounded-control bg-primary-500 px-3 py-2 text-bg-base transition-colors hover:bg-primary-600 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
          >
            {working && !pendingTopic ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
            {similar ? "Create anyway" : "Add"}
          </button>
        </div>
        {similar && !pendingTopic && !working && (
          <SimilarTopicHint
            name={similar.name}
            action={selectedIdsSet.has(similar.id) ? undefined : "Link"}
            onUse={() => void runTopicAction(async () => {
              if (await handleAttach(similar) && mounted.current) setNewTopicName("");
            })}
          />
        )}
        {pendingTopic && (
          <div className="mt-3 space-y-2 text-small text-text-secondary">
            <p role="status">{pendingTopic.name}{working ? ": linking…" : " was created but is not linked."}</p>
            <div className="flex flex-wrap gap-3">
              <button
                ref={retryButton}
                type="button"
                aria-disabled={working || loadingLinks}
                onClick={(event) => void retryAttachment(event.currentTarget)}
                className="min-h-10 rounded px-2 underline focus-visible:outline-2 focus-visible:outline-focus aria-disabled:opacity-60"
              >
                Retry attachment
              </button>
              <button
                type="button"
                disabled={working}
                onClick={() => {
                  heading.current?.focus();
                  setPendingTopic(null);
                }}
                className="min-h-10 rounded px-2 underline focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-60"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
