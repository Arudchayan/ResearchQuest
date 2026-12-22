import {
  Sparkles,
  Snowflake,
  Coffee,
  Flame,
  Heart,
  FileText,
  Lightbulb,
  Link2,
  Hash,
  CalendarCheck,
  BookOpen,
} from "lucide-react";
import { useAppStore } from "../../store/appStore";
import { useMemo, useState, type MouseEvent } from "react";
import { isDemoMode, supabase } from "../../lib/supabase";
import { useGamificationStore } from "../../store/gamificationStore";
import { logger } from "../../utils/logger";
import { formatTimeUntil, formatDateLabel, parseDateInput } from "../../utils/time";
import { useBacklinks } from "../../hooks/useBacklinks";
import { useRelatedItems } from "../../hooks/useRelatedItems";
import { useShallow } from "zustand/react/shallow";
import { Tooltip, TooltipTrigger, TooltipContent } from "../ui/tooltip";
import { getTopN } from "../../utils/collections";
import { navigateToView } from "../../lib/softNavigation";
import { resolveViewedEntity } from "../../lib/viewedEntity";

const RELATED_TYPE_PLURAL = {
  note: "Notes",
  paper: "Papers",
  idea: "Ideas",
} as const;
const RELATED_RETRY_CLASS =
  "inline-flex min-h-11 shrink-0 items-center rounded-control border border-border-moderate px-3 text-caption font-medium text-text-primary transition-colors hover:bg-bg-elevated focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 md:min-h-0 md:py-1";

export function RightSidebar() {
  const {
    selectedNote,
    selectedPaper,
    selectedIdea,
    currentView,
    user,
    isRightSidebarOpen,
    setSelectedNote,
    setSelectedPaper,
    setSelectedIdea,
  } = useAppStore(
    useShallow((state) => ({
      selectedNote: state.selectedNote,
      selectedPaper: state.selectedPaper,
      selectedIdea: state.selectedIdea,
      currentView: state.currentView,
      user: state.user,
      isRightSidebarOpen: state.isRightSidebarOpen,
      setSelectedNote: state.setSelectedNote,
      setSelectedPaper: state.setSelectedPaper,
      setSelectedIdea: state.setSelectedIdea,
    })),
  );
  const activeBoost = useGamificationStore((state) => state.activeBoost);
  const boostCountdown = useGamificationStore((state) => state.boostCountdown);
  const streakFreezeTokens = useGamificationStore(
    (state) => state.streakFreezeTokens,
  );
  const restDays = useGamificationStore((state) => state.restDays);
  const xpToday = useAppStore((state) => state.xpToday);
  const storePapers = useAppStore((state) => state.papers);
  const storeIdeas = useAppStore((state) => state.ideas);
  const storeTasks = useAppStore((state) => state.tasks);

  const weeklyPapers = useMemo(
    () => {
      const weekAgo = new Date();
      weekAgo.setDate(weekAgo.getDate() - 7);
      return storePapers.filter(
        (p) => new Date(p.created_at) >= weekAgo,
      ).length;
    },
    [storePapers],
  );

  const activeIdeas = useMemo(
    () =>
      storeIdeas.filter((i) =>
        ["Seed", "Growing", "Blooming"].includes(i.stage),
      ).length,
    [storeIdeas],
  );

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
  const nextDeadline = upcomingDeadlines[0];

  const openTopic = (event: MouseEvent, topicId: string) => {
    // Modified clicks keep the browser's open-in-new-tab behaviour.
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    const { topics, setSelectedTopic } = useAppStore.getState();
    setSelectedTopic(topics.find((topic) => topic.id === topicId) ?? null);
    navigateToView("topics", `/topics/${topicId}`);
  };

  const handleNavigateToItem = (
    itemId: string,
    itemType: "note" | "paper" | "idea",
  ) => {
    if (itemType === "note") {
      const fetchNote = async () => {
        try {
          const { data } = await supabase
            .from("notes")
            .select("*")
            .eq("id", itemId)
            .single();

          if (data) {
            setSelectedNote(data);
            navigateToView("notes", `/notes/${itemId}`);
          }
        } catch (error) {
          logger.error("Error navigating to note:", error);
        }
      };
      void fetchNote();
    } else if (itemType === "paper") {
      const fetchPaper = async () => {
        try {
          const { data } = await supabase
            .from("papers")
            .select("*")
            .eq("id", itemId)
            .single();

          if (data) {
            setSelectedPaper(data);
            navigateToView("papers", `/papers/${itemId}`);
          }
        } catch (error) {
          logger.error("Error navigating to paper:", error);
        }
      };
      void fetchPaper();
    } else if (itemType === "idea") {
      const fetchIdea = async () => {
        try {
          const { data } = await supabase
            .from("ideas")
            .select("*")
            .eq("id", itemId)
            .single();

          if (data) {
            setSelectedIdea(data);
            navigateToView("ideas", `/ideas/${itemId}`);
          }
        } catch (error) {
          logger.error("Error navigating to idea:", error);
        }
      };
      void fetchIdea();
    }
  };

  const getItemIcon = (type: "note" | "paper" | "idea") => {
    switch (type) {
      case "note":
        return <FileText className="w-4 h-4" aria-hidden="true" />;
      case "paper":
        return <BookOpen className="w-4 h-4" aria-hidden="true" />;
      case "idea":
        return <Lightbulb className="w-4 h-4" aria-hidden="true" />;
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

  const gentleReminder = (() => {
    if (restDays > 0) {
      return `You still have ${restDays} rest day${restDays === 1 ? "" : "s"} to lean on. Listen to your energy and take one whenever you need it.`;
    }

    if (streakFreezeTokens > 0) {
      return `Freeze tokens are on standby to protect your streak if life gets busy.`;
    }

    if (activeBoost && boostCountdown) {
      return `Your ${activeBoost.label ?? "focus boost"} is active for another ${boostCountdown}. Enjoy the flow!`;
    }

    if (nextDeadline) {
      return `A tiny action toward "${nextDeadline.title}" counts. Choose the smallest next step and celebrate it.`;
    }

    return "Check in with yourself—resting, reflecting, or noodling on ideas all move the journey forward.";
  })();

  return (
    <div className="sidebar-scroll flex h-full min-w-0 flex-1 flex-col overflow-y-auto">
      <div className="p-4 space-y-4">
        {!hasSelection ? (
          <div className="text-center py-8 text-text-tertiary">
            <p className="text-small">Select an item to see details</p>
          </div>
        ) : (
          <>
            {/* Backlinks Panel */}
            <div className="bg-bg-elevated rounded-lg border border-border-subtle p-3">
              <h3 className="text-small font-semibold text-text-primary mb-2 flex items-center gap-2">
                <Link2 className="w-4 h-4" />
                Backlinks
                {backlinks.length > 0 && (
                  <span className="ml-auto text-xs bg-primary-50 text-primary-600 dark:text-primary-400 px-2 py-0.5 rounded-full">
                    {backlinks.length}
                  </span>
                )}
              </h3>
              {backlinksLoading ? (
                <div className="text-caption text-text-tertiary">
                  Loading...
                </div>
              ) : backlinks.length === 0 ? (
                <div className="text-caption text-text-tertiary" role="status" aria-live="polite">
                  No items link to this yet. Link from notes or ideas to create
                  connections.
                </div>
              ) : (
                <div className="space-y-2">
                  {backlinksExpanded && (
                    <div
                      role="group"
                      aria-label="Filter backlinks"
                      className="flex flex-wrap gap-1"
                    >
                      {(
                        [
                          ["all", "All"],
                          ["note", "Notes"],
                          ["idea", "Ideas"],
                        ] as const
                      ).map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={backlinkFilter === value}
                          onClick={() =>
                            setBacklinkView({
                              entityId: currentEntityId,
                              expanded: true,
                              filter: value,
                            })
                          }
                          className="rounded-full border border-border-subtle px-2 py-0.5 text-xs text-text-secondary aria-pressed:border-primary-400 aria-pressed:bg-primary-500/10 aria-pressed:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-primary-500"
                        >
                          {label} ({backlinkCounts[value]})
                        </button>
                      ))}
                    </div>
                  )}
                  {visibleBacklinks.map((item) => (
                    <Tooltip key={item.id}>
                      <TooltipTrigger asChild>
                        <button
                          onClick={() => handleNavigateToItem(item.id, item.type)}
                          aria-label={`Navigate to ${item.type} ${item.title}`}
                          className="w-full text-left p-2 rounded-md bg-bg-base hover:bg-primary-500/10 border border-border-subtle hover:border-primary-400 transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-primary-500"
                        >
                          <div className="flex items-start gap-2">
                            <div className="text-text-tertiary mt-0.5">
                              {getItemIcon(item.type)}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-caption font-medium text-text-primary line-clamp-2">
                                {item.title}
                              </div>
                              <div className="text-xs text-text-tertiary mt-0.5">
                                {getItemTypeLabel(item.type)}
                              </div>
                            </div>
                          </div>
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>
                        <p>Navigate to {item.type} "{item.title}"</p>
                      </TooltipContent>
                    </Tooltip>
                  ))}
                  {backlinks.length > 5 && backlinksExpandable ? (
                    <button
                      type="button"
                      aria-expanded={backlinksExpanded}
                      onClick={() =>
                        setBacklinkView({
                          entityId: currentEntityId,
                          expanded: !backlinksExpanded,
                          filter: "all",
                        })
                      }
                      className="w-full rounded-md py-1 text-center text-xs text-primary-600 hover:underline dark:text-primary-400 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-primary-500"
                    >
                      {backlinksExpanded
                        ? "Show fewer"
                        : `Show all ${backlinks.length} (+${backlinks.length - 5} more)`}
                    </button>
                  ) : (
                    backlinks.length > 5 && (
                      <div className="text-xs text-text-tertiary text-center pt-1">
                        +{backlinks.length - 5} more
                      </div>
                    )
                  )}
                </div>
              )}
            </div>

            {/* Related Entities */}
            <div className="bg-bg-elevated rounded-lg border border-border-subtle p-3">
              <h3 className="text-small font-semibold text-text-primary mb-2 flex items-center gap-2">
                <Hash className="w-4 h-4" />
                Related
                {relatedItems.length > 0 && (
                  <span className="ml-auto text-xs bg-primary-50 text-primary-600 dark:text-primary-400 px-2 py-0.5 rounded-full">
                    {relatedItems.length}
                  </span>
                )}
              </h3>
              {relatedLoading ? (
                <div className="text-caption text-text-tertiary">
                  Loading...
                </div>
              ) : relatedError ? (
                <div className="space-y-2" role="alert">
                  <p className="text-caption text-text-secondary">
                    Related items could not be loaded.
                  </p>
                  <button
                    type="button"
                    onClick={() => void refreshRelated()}
                    className={RELATED_RETRY_CLASS}
                  >
                    Retry
                  </button>
                </div>
              ) : relatedItems.length === 0 && relatedUnavailable.length === 0 ? (
                <div className="text-caption text-text-tertiary" role="status" aria-live="polite">
                  No related items found. Add topics to discover connections.
                </div>
              ) : (
                <div className="space-y-2">
                  {relatedUnavailable.length > 0 && (
                    <div
                      className="flex items-center justify-between gap-2 text-caption text-text-secondary"
                      role="alert"
                    >
                      <span>
                        {relatedUnavailable
                          .map((type) => RELATED_TYPE_PLURAL[type])
                          .join(", ")}{" "}
                        unavailable.
                      </span>
                      <button
                        type="button"
                        onClick={() => void refreshRelated()}
                        className={RELATED_RETRY_CLASS}
                      >
                        Retry
                      </button>
                    </div>
                  )}
                  {relatedItems.slice(0, 5).map((item) => (
                    <div key={`${item.type}-${item.id}`}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          onClick={() => handleNavigateToItem(item.id, item.type)}
                          aria-label={`Navigate to ${item.type} ${item.title}`}
                          className="w-full text-left p-2 rounded-md bg-bg-base hover:bg-primary-500/10 border border-border-subtle hover:border-primary-400 transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-primary-500"
                        >
                          <div className="flex items-start gap-2">
                            <div className="text-text-tertiary mt-0.5">
                              {getItemIcon(item.type)}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-caption font-medium text-text-primary line-clamp-2">
                                {item.title}
                              </div>
                              <div className="flex items-center gap-2 mt-0.5">
                                <span className="text-xs text-text-tertiary">
                                  {getItemTypeLabel(item.type)}
                                </span>
                                <span className="text-xs text-primary-600 dark:text-primary-400">
                                  {item.sharedTopics} shared topic
                                  {item.sharedTopics === 1 ? "" : "s"}
                                </span>
                              </div>
                            </div>
                          </div>
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>
                        <p>Navigate to {item.type} "{item.title}"</p>
                      </TooltipContent>
                    </Tooltip>
                    {item.topics.length > 0 && (
                      <ul
                        aria-label={`Topics shared with ${item.title}`}
                        className="mt-1 flex flex-wrap gap-1 px-2"
                      >
                        {item.topics.map((topic) => (
                          <li key={topic.id}>
                            <a
                              href={`/topics/${topic.id}`}
                              onClick={(event) => openTopic(event, topic.id)}
                              className="inline-block rounded-full bg-primary-500/10 px-2 py-0.5 text-xs text-text-primary hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-primary-500"
                            >
                              {topic.name}
                            </a>
                          </li>
                        ))}
                      </ul>
                    )}
                    </div>
                  ))}
                  {relatedItems.length > 5 && (
                    <div className="text-xs text-text-tertiary text-center pt-1">
                      +{relatedItems.length - 5} more
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        <div className="pt-4 border-t border-border-subtle space-y-4">
          <div className="p-4 bg-bg-elevated rounded-lg border border-border-subtle space-y-3">
            <div className="flex items-center gap-2 text-text-primary">
              <Sparkles className="w-4 h-4 text-primary-500" />
              <h3 className="text-small font-semibold uppercase tracking-wide">
                Today's wins
              </h3>
            </div>
            <div className="space-y-2 text-caption text-text-secondary">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-primary-500" />
                <span>+{xpToday} XP collected today{isDemoMode ? " (demo only)" : ""}</span>
              </div>
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-success" />
                <span>
                  {user?.current_streak || 0} day streak · longest{" "}
                  {user?.longest_streak || 0} days
                  {isDemoMode ? " (demo only)" : ""}
                </span>
              </div>
              <p className="text-text-tertiary">
                This week: {weeklyPapers} paper{weeklyPapers === 1 ? "" : "s"}{" "}
                touched · {activeIdeas} idea{activeIdeas === 1 ? "" : "s"}{" "}
                simmering
              </p>
            </div>
          </div>

          <div className="p-4 bg-bg-elevated rounded-lg border border-border-subtle">
            <div className="flex items-center gap-2 text-text-primary">
              <CalendarCheck className="w-4 h-4 text-primary-500" />
              <h3 className="text-small font-semibold uppercase tracking-wide">
                Upcoming focus
              </h3>
            </div>
            {upcomingDeadlines.length > 0 ? (
              <ul className="mt-2 space-y-2">
                {upcomingDeadlines.slice(0, 3).map((deadline) => (
                  <li
                    key={deadline.id}
                    className="text-caption bg-bg-base/60 rounded-md p-2 border border-border-subtle/60"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => openTask(deadline)}
                        aria-label={`Open task: ${deadline.title}`}
                        className="min-h-6 min-w-0 truncate rounded-sm text-left font-medium text-text-primary underline-offset-2 hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
                      >
                        {deadline.title}
                      </button>
                      <span className="text-text-tertiary">
                        {formatDateLabel(deadline.due_date)}
                      </span>
                    </div>
                    <div className="text-text-secondary mt-1">
                      Due in {formatTimeUntil(deadline.due_date)} · choose one
                      kind step forward.
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-caption text-text-secondary">
                No deadlines on the horizon this week. Follow your curiosity or
                take a restorative pause.
              </p>
            )}
          </div>

          <div className="p-4 bg-bg-elevated rounded-lg border border-border-subtle space-y-2">
            <div className="flex items-center gap-2 text-text-primary">
              <Snowflake className="w-4 h-4 text-primary-400" />
              <h3 className="text-small font-semibold uppercase tracking-wide">
                Energy tools
              </h3>
            </div>
            <div className="text-caption text-text-secondary space-y-1">
              <div className="flex items-start gap-2">
                <Sparkles className="w-4 h-4 text-primary-500 mt-0.5" />
                <span>
                  {activeBoost
                    ? `${activeBoost.label ?? "Focus boost"} active${boostCountdown ? ` • ${boostCountdown} remaining` : ""}`
                    : "Boosts are resting. Activate one when you want an intentional sprint."}
                </span>
              </div>
              <div className="flex items-start gap-2">
                <Coffee className="w-4 h-4 text-success mt-0.5" />
                <span>
                  {streakFreezeTokens > 0 || restDays > 0 ? (
                    <>
                      {streakFreezeTokens} freeze token
                      {streakFreezeTokens === 1 ? "" : "s"} · {restDays} rest day
                      {restDays === 1 ? "" : "s"} ready to deploy.
                    </>
                  ) : (
                    "No freeze tokens or rest days banked right now."
                  )}
                </span>
              </div>
            </div>
          </div>

          <div className="p-4 bg-bg-elevated rounded-lg border border-border-subtle">
            <div className="flex items-start gap-3 text-text-primary">
              <Heart className="w-5 h-5 text-primary-500 mt-0.5" />
              <div>
                <h3 className="text-small font-semibold uppercase tracking-wide">
                  Gentle reminder
                </h3>
                <p className="mt-2 text-caption text-text-secondary leading-relaxed">
                  {gentleReminder}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
