/** Fired in this tab after a topic is attached to or detached from a record, or deleted. */
export const TOPIC_LINKS_CHANGED = "rq:topic-links-changed";

export function notifyTopicLinksChanged() {
  window.dispatchEvent(new Event(TOPIC_LINKS_CHANGED));
}
