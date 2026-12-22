import { ArrowLeft } from "lucide-react";
import { useTopicsStore } from "../../store/topicsStore";
import { getTopicOrigin } from "../../lib/paperTopicOrigin";
import { navigateToView } from "../../lib/softNavigation";
import type { ConnectedKind } from "../../lib/topicConnectedWork";

type Origin = NonNullable<ReturnType<typeof getTopicOrigin>>;

/** "Back to topic" on a note, paper or idea the URL says was opened from one. */
export function TopicReturn({ view, itemId }: { view: ConnectedKind; itemId: string }) {
  const origin = getTopicOrigin();
  return origin?.view === view && origin.itemId === itemId ? <BackToTopic origin={origin} /> : null;
}

function BackToTopic({ origin }: { origin: Origin }) {
  const topic = useTopicsStore((state) => state.topics.find((item) => item.id === origin.topicId));
  return (
    <button
      type="button"
      onClick={() => {
        if (topic) useTopicsStore.getState().setSelectedTopic(topic);
        navigateToView("topics", `/topics/${origin.topicId}`);
      }}
      className="inline-flex min-h-11 max-w-full items-center gap-2 self-start rounded-control px-2 text-small text-primary-500 hover:text-primary-600 focus-visible:outline-2 focus-visible:outline-focus"
    >
      <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="truncate">Back to topic{topic ? `: ${topic.name}` : ""}</span>
    </button>
  );
}
