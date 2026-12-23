import { TOPIC_KIND_LABELS, topicKindOf, useTopicKindStore } from "../../store/topicKindStore";
import type { TopicWithCounts } from "../../types/database";

const nameKey = (name: string) => name.normalize("NFKC").toLowerCase().replace(/[\s_-]+/g, "");

/** An existing topic whose name differs only in case, spacing or separators. */
export function findSimilarTopic(topics: TopicWithCounts[], name: string) {
  const key = nameKey(name);
  return key ? topics.find((topic) => nameKey(topic.name) === key) : undefined;
}

/**
 * Visible context that tells topics apart: kind and description, plus the
 * creation date and id when another topic would otherwise read the same.
 */
export function useTopicContext(topics: TopicWithCounts[]) {
  const kinds = useTopicKindStore((state) => state.kinds);
  const base = (topic: TopicWithCounts) =>
    [TOPIC_KIND_LABELS[topicKindOf(topic, kinds)], topic.description?.slice(0, 60)]
      .filter(Boolean)
      .join(" · ");
  const counts = new Map<string, number>();
  const names = new Map<string, number>();
  const key = (topic: TopicWithCounts) => `${topic.name.toLowerCase()}\n${base(topic)}`;
  for (const topic of topics) {
    counts.set(key(topic), (counts.get(key(topic)) ?? 0) + 1);
    names.set(topic.name.toLowerCase(), (names.get(topic.name.toLowerCase()) ?? 0) + 1);
  }
  return {
    ambiguous: (topic: TopicWithCounts) => (names.get(topic.name.toLowerCase()) ?? 0) > 1,
    describe: (topic: TopicWithCounts) =>
      (counts.get(key(topic)) ?? 0) > 1
        ? `${base(topic)} · created ${topic.created_at.slice(0, 10)} · ${topic.id.slice(-6)}`
        : base(topic),
  };
}
