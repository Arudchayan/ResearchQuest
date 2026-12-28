import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../../lib/supabase";
import { useUnsavedForm } from "../../lib/unsavedText";
import { TOPIC_LINKS_CHANGED } from "../../lib/topicLinkEvents";
import { useTopics } from "../../hooks/useTopics";
import type { TopicEntityType, TopicWithCounts } from "../../types/database";
import { useAppStore } from "../../store/appStore";
import { Button } from "../ui/button";
import { Field } from "../ui/Field";
import { Input } from "../ui/input";
import { TopicPicker } from "./TopicPicker";
import { findSimilarTopic, useTopicContext } from "./topicContext";
import { SimilarTopicHint } from "./SimilarTopicHint";

interface TopicSelectorProps {
  entityId: string | null;
  entityType: TopicEntityType;
}

/** The topics a record is linked to, with a way to add and remove them. Give it a label: a MetaList term or a Section. */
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
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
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
    if (document.activeElement === button) toggle.current?.focus();
    setPendingTopic(null);
  });

  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex max-w-full flex-wrap items-center gap-x-1 gap-y-1">
        {selectedIds.length === 0 ? (
          <p className="text-text-secondary" role="status">{loading || loadingLinks ? "Loading…" : "No topics linked yet."}</p>
        ) : (
          <ul aria-label="Linked topics" className="flex max-w-full flex-wrap gap-x-2 gap-y-1">
            {selectedIds.map((topicId) => {
              const topic = topicsMap.get(topicId);
              if (!topic) return null;
              const name = context.ambiguous(topic) ? `${topic.name} (${context.describe(topic)})` : topic.name;
              return (
                <li
                  key={topic.id}
                  // The fill stays as tall as the text when a finger makes the button taller.
                  className="relative isolate flex min-w-0 items-center pl-2 before:absolute before:inset-0 before:-z-1 before:rounded-control before:bg-primary-50 pointer-coarse:before:inset-y-2"
                >
                  <span className="truncate">{name}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${topic.name}`}
                    onClick={() => void handleDetach(topic.id)}
                    className="inline-flex size-6 shrink-0 items-center justify-center rounded-control text-text-secondary hover:text-destructive pointer-coarse:size-11"
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <Button
          ref={toggle}
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Done" : "Add topic"}
        </Button>
      </div>

      {open && (
        <div className="flex w-full flex-col gap-3 rounded-control bg-bg-elevated p-3">
          {availableTopics.length > 0 && (
            <TopicPicker
              topics={availableTopics}
              describe={context.describe}
              busy={working || loadingLinks}
              onPick={(topic) => void handleAttach(topic)}
            />
          )}
          <form
            className="flex flex-col gap-1"
            onSubmit={(event) => {
              event.preventDefault();
              void handleCreate();
            }}
          >
            <Field label="Create and link new topic">
              <Input
                value={newTopicName}
                onChange={(event) => setNewTopicName(event.target.value)}
                disabled={working || pendingTopic !== null}
                placeholder="Working memory"
                maxLength={50}
              />
            </Field>
            {similar && !pendingTopic && !working && (
              <SimilarTopicHint
                name={similar.name}
                action={selectedIdsSet.has(similar.id) ? undefined : "Link"}
                onUse={() => void runTopicAction(async () => {
                  if (await handleAttach(similar) && mounted.current) setNewTopicName("");
                })}
              />
            )}
            <Button
              ref={addButton}
              type="submit"
              variant="outline"
              size="sm"
              aria-disabled={working || loadingLinks || pendingTopic !== null || !entityId || !newTopicName.trim()}
              className="self-start"
            >
              {similar ? "Create anyway" : "Add"}
            </Button>
          </form>
          {pendingTopic && (
            <div className="text-text-secondary">
              <p role="status">{pendingTopic.name}{working ? ": linking…" : " was created but is not linked."}</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  ref={retryButton}
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-disabled={working || loadingLinks}
                  onClick={(event) => void retryAttachment(event.currentTarget)}
                >
                  Retry attachment
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={working}
                  onClick={() => {
                    toggle.current?.focus();
                    setPendingTopic(null);
                  }}
                >
                  Dismiss
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
