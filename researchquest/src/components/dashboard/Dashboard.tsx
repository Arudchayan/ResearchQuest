import { roundLevelProgress } from "../../utils/levelProgress";
import { Suspense, useCallback, useMemo, type ReactElement, type ReactNode } from "react";
import { getTopN } from "../../utils/collections";
import {
  Activity,
  ArrowRight,
  Target,
  FileText,
  Plus,
  Flame,
  Star,
  Sparkles,
  CheckSquare,
  BookOpen,
  Lightbulb,
  Hash,
  type LucideIcon,
} from "lucide-react";
import {
  useLibraryStore,
  useShellStore,
  useTasksStore,
  useTopicsStore,
} from "../../store/appStore";
import { useShallow } from "zustand/react/shallow";
import { getLevelTitle } from "../../utils/gamification";
import { ListSkeleton } from "../ui/Skeleton";
import { SyncErrorNotice } from "../layout/SyncErrorNotice";
import { Badge, type BadgeVariant } from "../ui/Badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { EmptyState } from "../ui/EmptyState";
import { PageHeader } from "../ui/PageHeader";
import { ActivityHeatmap } from "./ActivityHeatmap";
import { BackupReminder } from "./BackupReminder";
import { TodayPlan } from "./TodayPlan";
import { ProjectCheckpoints } from "./ProjectCheckpoints";
import { dailyGoalLabel, readDailyGoalMin } from "../focus/focusUtils";
import type { Idea, Note, Paper, Task, TopicWithCounts } from "../../types/database";
import { navigateToView } from "../../lib/softNavigation";
import { isDemoMode } from "../../lib/supabase";
import { formatDueDate } from "../../utils/time";
import { selectDueSoonTasks } from "../../utils/dueSoon";
import type { DataSyncResource } from "../../store/shellStore";

type DashboardView = "notes" | "papers" | "focus" | "tasks" | "ideas" | "topics";

const ideaStageBadgeVariants = {
  Seed: "stage-seed",
  Developing: "stage-developing",
  Supported: "stage-supported",
  Mature: "stage-mature",
} satisfies Record<Idea["stage"], BadgeVariant>;

const taskPriorityBadgeVariants = {
  high: "priority-high",
  medium: "priority-medium",
  low: "priority-low",
} satisfies Record<Task["priority"], BadgeVariant>;

const formatCount = (count: number, singular: string) =>
  `${count} ${count === 1 ? singular : `${singular}s`}`;

import ResearchGoals from "./ResearchGoals";
import { displayAuthors } from "../../utils/authorName";
import { isArchivedNote } from "../../utils/noteArchive";

interface SectionIndexProps {
  number: string;
  label: string;
}

const SectionIndex = ({ number, label }: SectionIndexProps) => (
  <span className="font-mono text-caption text-text-tertiary">
    {number} · {label.toUpperCase()}
  </span>
);

function DashboardSection({
  resource,
  number,
  title,
  icon: Icon,
  viewLabel,
  onOpen,
  loading,
  empty,
  children,
}: {
  resource: DataSyncResource;
  number: string;
  title: string;
  icon: LucideIcon;
  viewLabel: string;
  onOpen: () => void;
  loading: boolean;
  empty: { title: string; description: string; action: string };
  children: ReactElement[];
}) {
  const error = useShellStore((state) => state.dataSyncErrors?.[resource] ?? null);
  const itemType = {
    notes: "note",
    papers: "paper",
    ideas: "idea",
    topics: "topic",
    tasks: "task",
  } as const;

  return (
    <section>
      <SectionIndex number={number} label={title} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4 border-b border-border-subtle pb-2">
        <h2 className="flex min-w-0 items-center gap-2 font-serif text-body-lg font-bold text-text-primary">
          <Icon className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
          {title}
        </h2>
        <Button
          type="button"
          variant="link"
          size="sm"
          onClick={onOpen}
          className="shrink-0 px-0 text-small uppercase tracking-wider"
        >
          {viewLabel} <ArrowRight aria-hidden="true" />
        </Button>
      </div>
      <SyncErrorNotice error={error} className="mb-4" />
      <div className="space-y-3">
        {children.length > 0 ? children : loading ? (
          <ListSkeleton count={3} itemType={itemType[resource]} />
        ) : !error && (
          <EmptyState
            icon={<Icon className="h-5 w-5" />}
            title={empty.title}
            description={empty.description}
            className="rounded-surface border border-dashed border-border-strong bg-bg-elevated"
            action={
              <Button type="button" variant="outline" onClick={onOpen}>
                <Plus aria-hidden="true" /> {empty.action}
              </Button>
            }
          />
        )}
      </div>
    </section>
  );
}

function DashboardItem({
  onOpen,
  className,
  children,
}: {
  onOpen: () => void;
  className: string;
  children: ReactNode;
}) {
  return (
    <Card className="overflow-hidden transition-colors hover:border-border-strong">
      <button
        type="button"
        onClick={onOpen}
        className={`w-full text-left transition-colors hover:bg-bg-elevated focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 ${className}`}
      >
        {children}
      </button>
    </Card>
  );
}

export function Dashboard() {
  // Item 31: subscribe per domain store (shell/library/topics/tasks) instead
  // of the old 18-key god-store subscription, so Dashboard only re-renders
  // when data it actually renders changes.
  const { user, focusSessionSecondsToday } =
    useShellStore(
      useShallow((state) => ({
        user: state.user,
        focusSessionSecondsToday: state.focusSessionSecondsToday,
      })),
    );
  const {
    notes,
    papers,
    ideas,
    notesLoading,
    papersLoading,
    ideasLoading,
    setSelectedNote,
    setSelectedPaper,
    setSelectedIdea,
  } = useLibraryStore(
    useShallow((state) => ({
      notes: state.notes,
      papers: state.papers,
      ideas: state.ideas,
      notesLoading: state.notesLoading,
      papersLoading: state.papersLoading,
      ideasLoading: state.ideasLoading,
      setSelectedNote: state.setSelectedNote,
      setSelectedPaper: state.setSelectedPaper,
      setSelectedIdea: state.setSelectedIdea,
    })),
  );
  const { topics, topicsLoading, setSelectedTopic } = useTopicsStore(
    useShallow((state) => ({
      topics: state.topics,
      topicsLoading: state.topicsLoading,
      setSelectedTopic: state.setSelectedTopic,
    })),
  );
  const { tasks, tasksLoading } = useTasksStore(
    useShallow((state) => ({
      tasks: state.tasks,
      tasksLoading: state.tasksLoading,
    })),
  );

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 18) return "Good afternoon";
    return "Good evening";
  }, []);

  const stats = useMemo(() => {
    if (!user) return null;
    const xpInLevel = (user.total_xp || 0) % 500;
    const progress = Math.min(100, (xpInLevel / 500) * 100);

    return {
      level: user.current_level || 1,
      title: getLevelTitle(user.current_level || 1),
      xp: user.total_xp || 0,
      streak: user.current_streak ?? 0,
      progress,
    };
  }, [user]);

  // Dashboard remounts on each visit, so a change made in Focus is picked up.
  const dailyGoalMin = readDailyGoalMin();
  const focusMinutesToday = useMemo(
    () => Math.floor(focusSessionSecondsToday / 60),
    [focusSessionSecondsToday],
  );

  // ⚡ PERFORMANCE OPTIMIZATION:
  // Compute multiple aggregate statistics in a single O(N) pass inside useMemo.
  // This avoids chaining multiple .filter().length calls that create unnecessary
  // intermediate arrays and trigger redundant iterations during render.
  const { pendingTaskCount, completedTaskCount } = useMemo(() => {
    let pending = 0;
    let completed = 0;
    for (const task of tasks) {
      if (task.completed) {
        completed++;
      } else {
        pending++;
      }
    }
    return { pendingTaskCount: pending, completedTaskCount: completed };
  }, [tasks]);

  // Archived notes are out of active work: not recent, not counted here.
  const activeNotes = useMemo(() => notes.filter((note) => !isArchivedNote(note)), [notes]);
  const recentNotes = useMemo(() => {
    return getTopN(
      activeNotes,
      3,
      (a, b) => (b.updated_at > a.updated_at ? 1 : b.updated_at < a.updated_at ? -1 : 0)
    );
  }, [activeNotes]);

  const readingList = useMemo(() => {
    return getTopN(
      papers,
      3,
      (a, b) => (b.created_at > a.created_at ? 1 : b.created_at < a.created_at ? -1 : 0),
      (p) => p.status === "To Read"
    );
  }, [papers]);

  const activeIdeas = useMemo(() => {
    return getTopN(
      ideas,
      3,
      (a, b) => (b.updated_at > a.updated_at ? 1 : b.updated_at < a.updated_at ? -1 : 0)
    );
  }, [ideas]);

  const activeTopics = useMemo(() => {
    return getTopN(
      topics,
      3,
      (a, b) => (b.updated_at > a.updated_at ? 1 : b.updated_at < a.updated_at ? -1 : 0)
    );
  }, [topics]);

  const upcomingTasks = useMemo(() => selectDueSoonTasks(tasks), [tasks]);

  const navigateTo = useCallback(
    (view: DashboardView, path = `/${view}`) => {
      navigateToView(view, path);
    },
    [],
  );

  const handleFocusNavigation = useCallback(() => navigateTo("focus"), [navigateTo]);
  const handleNotesNavigation = useCallback(() => navigateTo("notes"), [navigateTo]);
  const handlePapersNavigation = useCallback(() => navigateTo("papers"), [navigateTo]);
  const handleIdeasNavigation = useCallback(() => navigateTo("ideas"), [navigateTo]);
  const handleTasksNavigation = useCallback(() => navigateTo("tasks"), [navigateTo]);
  const syncErrors = useShellStore((state) => state.dataSyncErrors);
  // A list that failed to load is unknown, not zero.
  const count = (resource: DataSyncResource, length: number) =>
    length === 0 && syncErrors?.[resource] ? "—" : length;

  const handleTopicsNavigation = useCallback(() => navigateTo("topics"), [navigateTo]);

  const handleOpenNote = useCallback(
    (note: Note) => {
      setSelectedNote(note);
      navigateTo("notes", `/notes/${note.id}`);
    },
    [navigateTo, setSelectedNote],
  );

  const handleOpenPaper = useCallback(
    (paper: Paper) => {
      setSelectedPaper(paper);
      navigateTo("papers", `/papers/${paper.id}`);
    },
    [navigateTo, setSelectedPaper],
  );

  const handleOpenIdea = useCallback(
    (idea: Idea) => {
      setSelectedIdea(idea);
      navigateTo("ideas", `/ideas/${idea.id}`);
    },
    [navigateTo, setSelectedIdea],
  );

  const handleOpenTopic = useCallback(
    (topic: TopicWithCounts) => {
      setSelectedTopic(topic);
      navigateTo("topics", `/topics/${topic.id}`);
    },
    [navigateTo, setSelectedTopic],
  );

  if (!user) {
    return null;
  }

  return (
    <div className="mx-auto max-w-7xl space-y-8 p-4 animate-in fade-in sm:p-6 lg:space-y-10 lg:p-8">
      <PageHeader
        title={
          <span className="flex min-w-0 flex-wrap items-center gap-2 wrap-break-word">
            {greeting}, {user.username || "Scholar"}
            <Sparkles className="h-6 w-6 shrink-0 text-warning" aria-hidden="true" />
          </span>
        }
        description={<span className="font-serif italic">Ready to make some progress today?</span>}
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={tasksLoading || pendingTaskCount === 0}
              onClick={() => navigateTo("tasks", "/tasks?filter=pending")}
            >
              <CheckSquare aria-hidden="true" />
              {tasksLoading
                ? "Loading tasks…"
                : pendingTaskCount === 0
                  ? "No pending tasks"
                  : `Review ${pendingTaskCount} ${pendingTaskCount === 1 ? "task" : "tasks"}`}
            </Button>
            <Button type="button" onClick={handleFocusNavigation}>
              <Target aria-hidden="true" />
              Start Focus Session
            </Button>
          </>
        }
      />

      <BackupReminder userId={user.id} demo={isDemoMode} />
      <TodayPlan tasksLoading={tasksLoading} />
      <ProjectCheckpoints owner={user.id} onProjects={handleTopicsNavigation} />

      {/* RQ-M2-07 entity counts — source: store */}
      <Card
        role="group"
        aria-label="Library counts"
        className="grid grid-cols-2 gap-x-4 gap-y-2 p-4 text-small text-text-secondary sm:grid-cols-3 lg:grid-cols-5"
      >
        <span>Notes <strong className="font-mono font-medium text-text-primary">{count("notes", activeNotes.length)}</strong></span>
        <span>Papers <strong className="font-mono font-medium text-text-primary">{count("papers", papers.length)}</strong></span>
        <span>Ideas <strong className="font-mono font-medium text-text-primary">{count("ideas", ideas.length)}</strong></span>
        <span>Tasks <strong className="font-mono font-medium text-text-primary">{count("tasks", tasks.length)}</strong></span>
        <span>Topics <strong className="font-mono font-medium text-text-primary">{count("topics", topics.length)}</strong></span>
      </Card>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <div className="space-y-8">
          <DashboardSection
            resource="notes"
            number="02"
            title="Recent Notes"
            icon={FileText}
            viewLabel="View all"
            onOpen={handleNotesNavigation}
            loading={notesLoading}
            empty={{
              title: "No notes yet",
              description: "Create a note to keep your latest thinking close at hand.",
              action: "Create note",
            }}
          >
            {recentNotes.map((note) => (
              <DashboardItem key={note.id} onOpen={() => handleOpenNote(note)} className="group block p-4">
                <h3 className="mb-1 truncate font-semibold text-text-primary group-hover:underline group-hover:decoration-border-strong group-hover:underline-offset-2">
                  {note.title || "Untitled Note"}
                </h3>
                <p className="line-clamp-2 text-small text-text-secondary">
                  {note.markdown_body.slice(0, 150) || "No content"}
                </p>
                <div className="mt-3 text-caption text-text-tertiary">
                  Updated {new Date(note.updated_at).toLocaleDateString()}
                </div>
              </DashboardItem>
            ))}
          </DashboardSection>

          <DashboardSection
            resource="ideas"
            number="03"
            title="Active Ideas"
            icon={Lightbulb}
            viewLabel="View Board"
            onOpen={handleIdeasNavigation}
            loading={ideasLoading}
            empty={{
              title: "No active ideas",
              description: "Add an idea to start developing your next line of inquiry.",
              action: "Add idea",
            }}
          >
            {activeIdeas.map((idea) => (
              <DashboardItem key={idea.id} onOpen={() => handleOpenIdea(idea)} className="group block p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="mb-1 truncate font-semibold text-text-primary group-hover:underline group-hover:decoration-border-strong group-hover:underline-offset-2">
                      {idea.title}
                    </h3>
                    {idea.description && (
                      <p className="mt-1 line-clamp-2 text-small text-text-secondary">
                        {idea.description}
                      </p>
                    )}
                  </div>
                  <Badge variant={ideaStageBadgeVariants[idea.stage]} className="shrink-0">
                    {idea.stage}
                  </Badge>
                </div>
              </DashboardItem>
            ))}
          </DashboardSection>

          <DashboardSection
            resource="topics"
            number="04"
            title="Active Topics"
            icon={Hash}
            viewLabel="View Directory"
            onOpen={handleTopicsNavigation}
            loading={topicsLoading}
            empty={{
              title: "No active topics",
              description: "Create a topic to organize related research.",
              action: "Add topic",
            }}
          >
            {activeTopics.map((topic) => (
              <DashboardItem
                key={topic.id}
                onOpen={() => handleOpenTopic(topic)}
                className="flex items-center justify-between gap-3 p-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="shrink-0 rounded-sm border border-border-moderate bg-bg-base p-2 text-text-primary">
                    <Hash className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <span className="truncate text-small font-medium text-text-primary">
                    {topic.name}
                  </span>
                </div>
                <span className="shrink-0 font-mono text-caption text-text-tertiary">
                  {formatCount(topic.note_count + topic.paper_count + topic.idea_count, "item")}
                </span>
              </DashboardItem>
            ))}
          </DashboardSection>
        </div>

        {/* Reading List & Tasks */}
        <div className="space-y-8">
          <DashboardSection
            resource="papers"
            number="05"
            title="Up Next to Read"
            icon={BookOpen}
            viewLabel="View Library"
            onOpen={handlePapersNavigation}
            loading={papersLoading}
            empty={{
              title: "Your reading list is empty",
              description: "Add a paper to keep the next useful reference in view.",
              action: "Add paper",
            }}
          >
            {readingList.map((paper) => (
              <DashboardItem key={paper.id} onOpen={() => handleOpenPaper(paper)} className="flex items-start gap-3 p-3">
                <div className="shrink-0 rounded-sm border border-border-moderate bg-bg-base p-2 text-text-primary">
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h3 className="truncate font-medium text-text-primary">{paper.title}</h3>
                  <p className="mt-0.5 truncate text-small text-text-secondary">
                    {displayAuthors(paper.authors ?? []) || "Unknown Author"}
                  </p>
                </div>
              </DashboardItem>
            ))}
          </DashboardSection>

          <DashboardSection
            resource="tasks"
            number="06"
            title="Tasks Due Soon"
            icon={CheckSquare}
            viewLabel="All Tasks"
            onOpen={handleTasksNavigation}
            loading={tasksLoading}
            empty={{
              title: "No upcoming tasks",
              description: "Nothing is due in the next 7 days. Overdue work stays in Needs Attention.",
              action: "Add task",
            }}
          >
            {upcomingTasks.map((task) => (
              <DashboardItem key={task.id} onOpen={handleTasksNavigation} className="flex items-center justify-between gap-3 p-3">
                <span className="min-w-0 truncate text-small font-medium text-text-primary">
                  {task.title}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <Badge variant={taskPriorityBadgeVariants[task.priority]} className="capitalize">
                    {task.priority}
                  </Badge>
                  {task.due_date && (
                    <span className="font-mono text-caption text-text-tertiary">
                      {formatDueDate(task.due_date)}
                    </span>
                  )}
                </span>
              </DashboardItem>
            ))}
          </DashboardSection>
        </div>
      </div>

      {user && <ActivityHeatmap owner={user.id} />}
      {user && <Suspense fallback={null}><ResearchGoals key={user.id} owner={user.id} /></Suspense>}

      {stats && (
        <section aria-labelledby="progress-heading">
          <SectionIndex number="07" label="Progress" />
          <div className="mb-4 flex items-center gap-3 border-b border-border-subtle pb-2">
            <Activity className="h-5 w-5 text-text-tertiary" aria-hidden="true" />
            <h2 id="progress-heading" className="font-serif text-subtitle font-bold text-text-primary">
              Progress
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card className="p-5 transition-colors hover:border-primary-500">
              <div>
                <div className="mb-2 flex items-center gap-2 font-semibold text-primary-600">
                  <Star className="h-4 w-4" aria-hidden="true" />
                  <span className="text-caption uppercase tracking-widest">Level {stats.level}</span>
                </div>
                <p className="mb-1 font-serif text-subtitle font-bold text-text-primary">{stats.title}</p>
                <p className="mb-3 font-mono text-code text-text-secondary">{stats.xp.toLocaleString()} XP total{isDemoMode ? " (demo only)" : ""}</p>
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full bg-bg-elevated"
                  aria-label={`Level ${stats.level} progress`}
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={roundLevelProgress(stats.progress)}
                >
                  <div className="h-full bg-primary-500" style={{ width: `${stats.progress}%` }} />
                </div>
              </div>
            </Card>
            <Card className="p-5 transition-colors hover:border-warning">
              <div>
                <div className="mb-2 flex items-center gap-2 font-semibold text-warning">
                  <Flame className="h-4 w-4" aria-hidden="true" />
                  <span className="text-caption uppercase tracking-widest">Day streak</span>
                </div>
                <p className="mb-1 font-mono text-subtitle font-bold text-text-primary">
                  {formatCount(stats.streak, "day")}
                  {isDemoMode ? " (demo only)" : ""}
                </p>
                <p className="text-small text-text-secondary">Keep it up to earn bonus XP.</p>
              </div>
            </Card>
            <Card className="p-5 transition-colors hover:border-purple">
              <div>
                <div className="mb-2 flex items-center gap-2 font-semibold text-purple">
                  <Target className="h-4 w-4" aria-hidden="true" />
                  <span className="text-caption uppercase tracking-widest">Today&apos;s focus</span>
                </div>
                <p className="mb-1 font-mono text-subtitle font-bold text-text-primary">{focusMinutesToday} min</p>
                {dailyGoalMin !== null && (
                  <p className="mb-1 text-small text-text-secondary">{dailyGoalLabel(dailyGoalMin, focusMinutesToday)}</p>
                )}
                <p className="text-small text-text-secondary">
                  <span className="font-mono">{pendingTaskCount}</span> pending ·{" "}
                  <span className="font-mono">{completedTaskCount}</span> completed{" "}
                  {completedTaskCount === 1 ? "task" : "tasks"}
                </p>
              </div>
            </Card>
          </div>
        </section>
      )}
    </div>
  );
}
