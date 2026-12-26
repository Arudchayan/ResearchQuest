import { BookOpen, FileText, Lightbulb } from "lucide-react";

import { useAppStore } from "../../store/appStore";
import { useMemo, useState, type MouseEvent } from "react";
import { formatDateLabel, parseDateInput } from "../../utils/time";
import { useBacklinks } from "../../hooks/useBacklinks";
import { useRelatedItems } from "../../hooks/useRelatedItems";
import { useShallow } from "zustand/react/shallow";
import { getTopN } from "../../utils/collections";
import { Button } from "../ui/button";
import { Section } from "../ui/Section";
import { SegmentedControl } from "../ui/SegmentedControl";
import { RelatedRecordLink } from "./RelatedRecordLink";
import { useOpenRecord } from "./useOpenRecord";
import { navigateToView } from "../../lib/softNavigation";
import { resolveViewedEntity } from "../../lib/viewedEntity";

const RELATED_TYPE_PLURAL = {
  note: "Notes",
  paper: "Papers",
  idea: "Ideas",
} as const;

export function RightSidebar() {
  const {
    selectedNote,
    selectedPaper,
    selectedIdea,
    currentView,
    user,
    isRightSidebarOpen,
  } = useAppStore(
    useShallow((state) => ({
      selectedNote: state.selectedNote,
      selectedPaper: state.selectedPaper,
      selectedIdea: state.selectedIdea,
      currentView: state.currentView,
      user: state.user,
      isRightSidebarOpen: state.isRightSidebarOpen,
    })),
  );
  const storeTasks = useAppStore((state) => state.tasks);

  const upcomingDeadlines = useMemo(() => {
    const now = new Date();
    const horizon = new Date();
    horizon.setDate(now.getDate() + 7);

    // Pre-parse the current and horizon times
    const nowTime = now.getTime();
    const horizonTime = horizon.getTime();

    // ⚡ PERFORMANCE OPTIMIZATION:
    // 1. We map to include parsed due dates once, avoiding O(N log N) or O(N) repeated parsing during comparisons.
    // 2. We use getTopN to find the top 5 elements in a single O(N) pass, avoiding full-array sorts.
    // 3. We filter inline before pushing to getTopN to minimize intermediate objects.

    type ParsedTask = typeof storeTasks[0] & { parsedDue: number };
    const validTasks: ParsedTask[] = [];

    for (let i = 0; i < storeTasks.length; i++) {
      const t = storeTasks[i];
      if (!t.due_date) continue;
      if (("completed" in t && t.completed) || ("status" in t && (t.status === "completed" || t.status === "done"))) continue;

      const parsed = parseDateInput(t.due_date);
      if (!parsed) continue;
      const parsedDue = parsed.getTime();
      if (parsedDue >= nowTime && parsedDue <= horizonTime) {
        validTasks.push({ ...t, parsedDue });
      }
    }

    const filtered = getTopN(
      validTasks,
      5,
      (a, b) => a.parsedDue - b.parsedDue
    );

    // getTopN maintains a sorted subarray, but we re-sort to ensure exact chronological order for the view
    return filtered.sort((a, b) => a.parsedDue - b.parsedDue).map((t) => ({
      id: t.id,
      title: t.title,
      due_date: t.due_date as string,
    }));
  }, [storeTasks]);

  const viewedEntity = resolveViewedEntity(currentView, {
    note: selectedNote,
    paper: selectedPaper,
    idea: selectedIdea,
  });
  const currentEntityId = viewedEntity?.id ?? null;
  const currentEntityType = viewedEntity?.type ?? null;

  // Fetch backlinks and related items
  const { backlinks, loading: backlinksLoading } = useBacklinks(
    currentEntityId,
    currentEntityType,
    user?.id,
    { enabled: isRightSidebarOpen },
  );
  const {
    relatedItems,
    loading: relatedLoading,
    error: relatedError,
    unavailableTypes: relatedUnavailable,
    refresh: refreshRelated,
  } = useRelatedItems(
    currentEntityId,
    currentEntityType,
    user?.id,
    { enabled: isRightSidebarOpen },
  );

  // Paper backlinks can be expanded past the five-item preview and filtered.
  // The state is tagged with the paper it belongs to so it resets on selection change.
  const [backlinkView, setBacklinkView] = useState<{
    entityId: string | null;
    expanded: boolean;
    filter: "all" | "note" | "idea";
  }>({ entityId: null, expanded: false, filter: "all" });
  const backlinksExpandable = currentEntityType === "paper";
  const backlinksExpanded =
    backlinksExpandable &&
    backlinkView.entityId === currentEntityId &&
    backlinkView.expanded;
  const backlinkFilter = backlinksExpanded ? backlinkView.filter : "all";
  const visibleBacklinks = backlinksExpanded
    ? backlinks.filter((b) => backlinkFilter === "all" || b.type === backlinkFilter)
    : backlinks.slice(0, 5);
  const backlinkCounts = {
    all: backlinks.length,
    note: backlinks.filter((b) => b.type === "note").length,
    idea: backlinks.filter((b) => b.type === "idea").length,
  };

  // No realtime subscriptions here — all data is read from the Zustand store
  // which is kept up to date by useDataSync (daily_logs, papers, ideas) and
  // useTasks (tasks).

  const hasSelection = viewedEntity !== null;

  const openTopic = (event: MouseEvent, topicId: string) => {
    // Modified clicks keep the browser's open-in-new-tab behaviour.
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    const { topics, setSelectedTopic } = useAppStore.getState();
    setSelectedTopic(topics.find((topic) => topic.id === topicId) ?? null);
    navigateToView("topics", `/topics/${topicId}`);
  };

  const { open, statusFor } = useOpenRecord(user?.id, currentEntityId);

  const getItemIcon = (type: "note" | "paper" | "idea") => {
    switch (type) {
      case "note":
        return <FileText className="size-4" aria-hidden="true" />;
      case "paper":
        return <BookOpen className="size-4" aria-hidden="true" />;
      case "idea":
        return <Lightbulb className="size-4" aria-hidden="true" />;
    }
  };

  const getItemTypeLabel = (type: "note" | "paper" | "idea") => {
    switch (type) {
      case "note":
        return "Note";
      case "paper":
        return "Paper";
      case "idea":
        return "Idea";
    }
  };

  const openTask = (task: (typeof upcomingDeadlines)[number]) => {
    const stored = storeTasks.find((item) => item.id === task.id);
    if (stored) useAppStore.getState().setSelectedTask(stored);
    navigateToView("tasks", `/tasks/${task.id}`);
    // The panel stays mounted, so move focus to the destination explicitly.
    requestAnimationFrame(() =>
      document.getElementById("main-content")?.focus({ preventScroll: true }),
    );
  };

  const record = (key: string, item: { id: string; type: "note" | "paper" | "idea"; title: string }, detail: string) => (
    <RelatedRecordLink
      id={item.id}
      type={item.type}
      title={item.title}
      status={statusFor(key)}
      onOpen={() => void open(key, item.type, item.id)}
    >
      <span className="flex items-start gap-2">
        <span className="mt-0.5 text-text-secondary">{getItemIcon(item.type)}</span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2">{item.title}</span>
          <span className="block text-caption text-text-secondary">{detail}</span>
        </span>
      </span>
    </RelatedRecordLink>
  );

  return (
    <div className="p-4">
      {!hasSelection ? (
        <p className="text-text-secondary">Open a note, paper or idea to see what links to it.</p>
      ) : (
        <>
          <Section title="Backlinks" count={backlinks.length || undefined}>
            {backlinksLoading ? (
              <p role="status" className="text-text-secondary">Loading…</p>
            ) : backlinks.length === 0 ? (
              <p role="status" className="text-text-secondary">
                No items link to this yet. A link from a note or an idea shows up here.
              </p>
            ) : (
              <>
                {backlinksExpanded && (
                  <SegmentedControl
                    label="Filter backlinks"
                    className="mb-2"
                    value={backlinkFilter}
                    onChange={(filter) => setBacklinkView({ entityId: currentEntityId, expanded: true, filter })}
                    options={[
                      { value: "all", label: `All (${backlinkCounts.all})` },
                      { value: "note", label: `Notes (${backlinkCounts.note})` },
                      { value: "idea", label: `Ideas (${backlinkCounts.idea})` },
                    ]}
                  />
                )}
                <ul>
                  {visibleBacklinks.map((item) => (
                    <li key={item.id}>
                      {record(`backlink:${item.id}`, item, getItemTypeLabel(item.type))}
                      {item.passages?.map(({ line, excerpt }) => (
                        <a
                          key={line}
                          href={`/notes/${item.id}#L${line}`}
                          aria-label={`Open passage in ${item.title}: ${excerpt}`}
                          className="mb-1 ml-8 block break-words border-l-2 border-border-moderate py-1 pl-2 text-caption text-text-secondary hover:text-text-primary"
                        >
                          {excerpt}
                        </a>
                      ))}
                    </li>
                  ))}
                </ul>
                {backlinks.length > 5 && (backlinksExpandable ? (
                  <Button
                    type="button"
                    variant="link"
                    aria-expanded={backlinksExpanded}
                    onClick={() => setBacklinkView({ entityId: currentEntityId, expanded: !backlinksExpanded, filter: "all" })}
                  >
                    {backlinksExpanded ? "Show fewer" : `Show all ${backlinks.length}`}
                  </Button>
                ) : (
                  <p className="px-2 text-caption text-text-secondary">{backlinks.length - 5} more</p>
                ))}
              </>
            )}
          </Section>

          <Section title="Related" count={relatedItems.length || undefined}>
            {relatedLoading ? (
              <p role="status" className="text-text-secondary">Loading…</p>
            ) : relatedError ? (
              <div role="alert">
                <p className="mb-2 text-text-secondary">Related items could not be loaded.</p>
                <Button type="button" variant="outline" onClick={() => void refreshRelated()}>Retry</Button>
              </div>
            ) : relatedItems.length === 0 && relatedUnavailable.length === 0 ? (
              <p role="status" className="text-text-secondary">
                No related items found. Records that share a topic with this one show up here.
              </p>
            ) : (
              <>
                {relatedUnavailable.length > 0 && (
                  <div role="alert" className="mb-2 flex items-center justify-between gap-2 text-text-secondary">
                    <span>{relatedUnavailable.map((type) => RELATED_TYPE_PLURAL[type]).join(", ")} unavailable.</span>
                    <Button type="button" variant="outline" onClick={() => void refreshRelated()}>Retry</Button>
                  </div>
                )}
                <ul>
                  {relatedItems.slice(0, 5).map((item) => (
                    <li key={`${item.type}-${item.id}`}>
                      {record(
                        `related:${item.id}`,
                        item,
                        `${getItemTypeLabel(item.type)} · ${item.sharedTopics} shared topic${item.sharedTopics === 1 ? "" : "s"}`,
                      )}
                      {item.topics.length > 0 && (
                        <ul aria-label={`Topics shared with ${item.title}`} className="mb-1 ml-8 flex flex-wrap gap-x-3">
                          {item.topics.map((topic) => (
                            <li key={topic.id}>
                              <a
                                href={`/topics/${topic.id}`}
                                onClick={(event) => openTopic(event, topic.id)}
                                className="inline-block min-h-6 text-caption text-primary-600 hover:underline"
                              >
                                {topic.name}
                              </a>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
                {relatedItems.length > 5 && <p className="px-2 text-caption text-text-secondary">{relatedItems.length - 5} more</p>}
              </>
            )}
          </Section>
        </>
      )}

      <Section title="Due this week" className="mt-6">
        {upcomingDeadlines.length === 0 ? (
          <p className="text-text-secondary">Nothing due in the next seven days.</p>
        ) : (
          <ul>
            {upcomingDeadlines.slice(0, 3).map((task) => (
              <li key={task.id}>
                <button
                  type="button"
                  onClick={() => openTask(task)}
                  aria-label={`Open task: ${task.title}, due ${formatDateLabel(task.due_date)}`}
                  className="flex min-h-8 w-full items-baseline gap-2 rounded-control px-2 py-1 text-left hover:bg-bg-elevated"
                >
                  <span className="min-w-0 flex-1 truncate">{task.title}</span>
                  <span className="shrink-0 text-caption text-text-secondary">{formatDateLabel(task.due_date)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
