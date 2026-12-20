import { useDialogFocusReturn } from "../../hooks/useDialogFocusReturn";
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useFilteredList } from "../../hooks/useFilteredList";
import {
  CheckCircle2,
  Plus,
  Search as SearchIcon,
  X,
  Download,
  FileText,
  Table,
  FileJson,
} from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useTasks } from "../../hooks/useTasks";
import { useUndoDelete } from "../../hooks/useUndoDelete";
import type { Task, TaskSubtask } from "../../types/database";
import { supabase } from "../../lib/supabase";
import { taskChecklistAvailable } from "../../lib/taskChecklistAvailability";
import { ListSkeleton } from "../ui/Skeleton";
import { FormDialog } from "../ui/FormDialog";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/EmptyState";
import {
  convertTasksToCSV,
  convertTasksToJSON,
  convertTasksToMarkdown,
  downloadFile,
} from "../../utils/export";
import { logger } from "../../utils/logger";
import { toast } from "sonner";
import { useAppStore } from "../../store/appStore";
import { SyncErrorNotice } from "../layout/SyncErrorNotice";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { PageHeader } from "../ui/PageHeader";
import type { TaskFilter, TaskPriority, TaskCategory, SortOption } from "./taskTypes";
import { PRIORITIES, CATEGORIES, PRIORITY_ORDER } from "./taskTypes";
import { taskSubtasks, validTaskSubtasks } from "../../utils/taskSubtasks";
import { SubtaskEditor } from "./SubtaskEditor";
import { TaskCard, isOverdue } from "./TaskCard";
import {
  clearLearningDraft,
  clearLearningTaskHandoff,
  loadLearningDraft,
  readLearningTaskHandoff,
  saveLearningDraft,
  type LearningTaskDraft,
} from "./learningHandoff";
import { ATLAS_ORIGIN, atlasCourseLabel, atlasCourseSlug, savedAtlasLessonUrl } from "./savedLessonLink";
import { navigateToView, subscribeSoftNavigation } from "../../lib/softNavigation";
import { useTodayPlanStore } from "../../store/todayPlanStore";

function taskFilterFromUrl(url: URL): TaskFilter {
  const value = url.searchParams.get("filter");
  return value === "pending" || value === "completed" || value === "overdue" ? value : "all";
}

export function TaskManager() {
  const [userId, setUserId] = useState<string | undefined>(undefined);
  const [checklistOwner, setChecklistOwner] = useState<string>();
  const checklistAvailable = Boolean(userId) && checklistOwner === userId;
  useEffect(() => {
    if (!userId) return;
    let active = true;
    void taskChecklistAvailable(userId).then((available) => {
      if (active) setChecklistOwner(available ? userId : undefined);
    });
    return () => { active = false; };
  }, [userId]);
  const {
    tasks,
    loading,
    createTask,
    updateTask,
    saveChecklistEdit,
    completeTask,
    deleteTask,
    restoreTask,
  } = useTasks(userId, { owner: false });
  const tasksSyncError = useAppStore(
    (state) => state.dataSyncErrors?.tasks ?? null,
  );
  const selectedTaskId = useAppStore(
    (state) => state.selectedTask?.id ?? null,
  );

  const [filter, setFilter] = useState<TaskFilter>(() =>
    taskFilterFromUrl(new URL(window.location.href)),
  );
  const [categoryFilter, setCategoryFilter] = useState<"all" | TaskCategory>(
    "all",
  );
  const [projectFilter, setProjectFilter] = useState<string>("all");
  const [courseFilter, setCourseFilter] = useState<string>("all");
  const taskFocus = useDialogFocusReturn();
  const [showAddModal, setShowAddModal] = useState(false);
  const [isLearningHandoff, setIsLearningHandoff] = useState(false);
  const [learningReturnUrl, setLearningReturnUrl] = useState(`${ATLAS_ORIGIN}/`);
  const [taskSaveError, setTaskSaveError] = useState<string | null>(null);
  // A handoff that arrived while the composer held edits, and an unsaved one found after reload.
  const [pendingHandoff, setPendingHandoff] = useState<LearningTaskDraft | null>(null);
  const [resumableDraft, setResumableDraft] = useState<LearningTaskDraft | null>(null);
  const [allowDuplicateLesson, setAllowDuplicateLesson] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOption, setSortOption] = useState<SortOption>("due_date");
  const [compactView, setCompactView] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);

  // Scrolls the deep-linked (selected) task card into view whenever it is
  // attached to the list — covers both initial navigation and re-appearing
  // after a filter/search change. Stable callback: only fires on attach.
  const handleSelectedCardRef = useCallback((el: HTMLDivElement | null) => {
    if (el) {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [taskFocus.remember]);

  // Form state
  const [subtasks, setSubtasks] = useState<TaskSubtask[]>([]);
  const [formTitle, setFormTitle] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formPriority, setFormPriority] = useState<TaskPriority>("medium");
  const [formCategory, setFormCategory] = useState<TaskCategory>("Research");
  const [formDueDate, setFormDueDate] = useState("");
  const [formProjectId, setFormProjectId] = useState("");

  const composerRef = useRef({ dirty: false, handoff: false });
  useEffect(() => {
    const hasEdits = Boolean(
      formTitle || formDescription || formDueDate || formProjectId || subtasks.length,
    );
    composerRef.current = {
      dirty: (showAddModal && hasEdits) || editingTask !== null,
      handoff: isLearningHandoff,
    };
  }, [showAddModal, editingTask, formTitle, formDescription, formDueDate, formProjectId, subtasks, isLearningHandoff]);

  const openHandoff = useCallback((draft: LearningTaskDraft) => {
    setEditingTask(null);
    setSubtasks([]);
    setFormTitle(draft.title);
    setFormDescription(draft.description);
    setFormPriority("medium");
    setFormCategory("Study");
    setFormDueDate("");
    setFormProjectId("");
    setIsLearningHandoff(true);
    setLearningReturnUrl(draft.lessonUrl || `${ATLAS_ORIGIN}/`);
    setAllowDuplicateLesson(false);
    setPendingHandoff(null);
    setResumableDraft(null);
    setTaskSaveError(null);
    taskFocus.remember(null);
    setShowAddModal(true);
  }, [taskFocus.remember]);

  useEffect(() => {
    const applyRoute = () => {
      const url = new URL(window.location.href);
      setFilter(taskFilterFromUrl(url));
      const draft = readLearningTaskHandoff(url);
      if (!draft) return;
      window.history.replaceState(window.history.state, "", clearLearningTaskHandoff(url));
      // Never overwrite edits the user has not saved: stage the new lesson instead.
      if (composerRef.current.dirty) setPendingHandoff(draft);
      else openHandoff(draft);
    };

    applyRoute();
    const unsubscribe = subscribeSoftNavigation(applyRoute);
    window.addEventListener("popstate", applyRoute);
    return () => {
      unsubscribe();
      window.removeEventListener("popstate", applyRoute);
    };
  }, [openHandoff]);

  // Keep an unsubmitted handoff for this workspace so a reload does not lose it.
  useEffect(() => {
    if (!userId || !isLearningHandoff || editingTask || !showAddModal || !formTitle.trim()) return;
    saveLearningDraft(userId, {
      title: formTitle,
      description: formDescription,
      lessonUrl: learningReturnUrl === `${ATLAS_ORIGIN}/` ? null : learningReturnUrl,
    });
  }, [userId, isLearningHandoff, editingTask, showAddModal, formTitle, formDescription, learningReturnUrl]);

  useEffect(() => {
    if (userId && !composerRef.current.handoff) setResumableDraft(loadLearningDraft(userId));
  }, [userId]);

  const discardLearningDraft = () => {
    if (userId) clearLearningDraft(userId);
    setResumableDraft(null);
  };

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      setUserId(user?.id);
    });
  }, [taskFocus.remember]);

  function selectFilter(next: TaskFilter) {
    const url = new URL(window.location.href);
    if (next === "all") url.searchParams.delete("filter");
    else url.searchParams.set("filter", next);
    window.history.replaceState(window.history.state, "", url);
    setFilter(next);
  }

  const projectIdsInUse = useMemo(() => {
    const ids = new Set<string>();
    for (const t of tasks) {
      const pid = t.project_id?.trim();
      if (pid) ids.add(pid);
    }
    return Array.from(ids).sort((a, b) => a.localeCompare(b));
  }, [tasks]);

  const courseCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of tasks) {
      const slug = atlasCourseSlug(savedAtlasLessonUrl(t.description));
      if (slug) counts.set(slug, (counts.get(slug) ?? 0) + 1);
    }
    return Array.from(counts).sort((a, b) => a[0].localeCompare(b[0]));
  }, [tasks]);

  // The same exact lesson already queued as a task: offer it before writing a duplicate.
  const existingLessonTask = useMemo(() => {
    if (!isLearningHandoff || editingTask || learningReturnUrl === `${ATLAS_ORIGIN}/`) return null;
    return tasks.find((t) => savedAtlasLessonUrl(t.description) === learningReturnUrl) ?? null;
  }, [tasks, isLearningHandoff, editingTask, learningReturnUrl]);
  const duplicateBlocked = existingLessonTask !== null && !allowDuplicateLesson;

  const sortedTasks = useFilteredList(
    tasks,
    searchQuery,
    useCallback((task: Task) => [
      task.title,
      task.description ?? "",
      task.category ?? "",
      task.project_id ?? "",
      task.priority,
      task.completed ? "completed done" : "pending active",
      task.due_date ?? "",
    ].join(" "), []),
    useCallback((a: Task, b: Task) => {
      if (sortOption === "priority") {
        if (a.completed !== b.completed) {
          return Number(a.completed) - Number(b.completed);
        }
        const priorityDiff =
          PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
        if (priorityDiff !== 0) {
          return priorityDiff;
        }
        // ⚡ PERFORMANCE OPTIMIZATION: Use string comparison for ISO dates
        // instead of parsing Date objects inside the sort callback.
        const aDue = a.due_date || "9999-12-31";
        const bDue = b.due_date || "9999-12-31";
        if (aDue !== bDue) {
          return aDue > bDue ? 1 : -1;
        }
        return b.created_at > a.created_at ? 1 : -1;
      }

      if (sortOption === "recent") {
        // Optimization: Use string comparison for ISO dates
        return b.created_at > a.created_at ? 1 : -1;
      }

      // Optimization: Use string comparison for ISO dates
      const aDue = a.due_date || "9999-12-31";
      const bDue = b.due_date || "9999-12-31";
      if (aDue !== bDue) {
        return aDue > bDue ? 1 : -1;
      }
      return a.created_at > b.created_at ? 1 : -1;
    }, [sortOption]),
    useCallback((task: Task) => {
      const matchesFilter =
        filter === "all" ||
        (filter === "pending" && !task.completed) ||
        (filter === "completed" && task.completed) ||
        (filter === "overdue" && !task.completed && isOverdue(task.due_date));
      if (!matchesFilter) return false;

      if (categoryFilter !== "all" && (task.category || "") !== categoryFilter) return false;
      if (projectFilter !== "all" && (task.project_id || "") !== projectFilter) return false;
      if (courseFilter !== "all" && atlasCourseSlug(savedAtlasLessonUrl(task.description)) !== courseFilter) return false;

      return true;
    }, [filter, categoryFilter, projectFilter, courseFilter]),
  );

  // Calculate progress
  // ⚡ PERFORMANCE OPTIMIZATION:
  // Compute aggregate statistics in a single O(N) pass inside useMemo.
  // This avoids chaining multiple .filter().length calls that create unnecessary
  // intermediate arrays and trigger redundant iterations during render.
  const { completedCount, totalCount } = useMemo(() => {
    let completed = 0;
    const total = tasks.length;
    for (const t of tasks) {
      if (t.completed) {
        completed++;
      }
    }
    return { completedCount: completed, totalCount: total };
  }, [tasks]);
  const progressPercentage =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  const [isSubmitting, setIsSubmitting] = useState(false);
  // Synchronous guard: React state updates are async, so two rapid submits
  // (e.g. double requestSubmit) would both pass the isSubmitting check.
  const savePendingRef = useRef(false);

  const isValidProjectId = (value: string): boolean =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

  const handleAddTask = async () => {
    if (!formTitle.trim() || isSubmitting || savePendingRef.current || duplicateBlocked) return;
    if (!validTaskSubtasks(subtasks)) {
      setTaskSaveError("Use up to 50 subtasks with titles of 1–200 characters.");
      return;
    }
    savePendingRef.current = true;
    setIsSubmitting(true);
    setTaskSaveError(null);
    try {
      // project_id is UUID-typed in the DB: reject non-UUID input with a
      // field error instead of surfacing a 22P02 write failure.
      const projectId = formProjectId.trim();
      if (projectId && !isValidProjectId(projectId)) {
        setTaskSaveError("Project ID must be a valid UUID.");
        return;
      }
      const saved = await createTask({
        title: formTitle.trim(),
        ...(checklistAvailable && subtasks.length ? { subtasks } : {}),
        ...(formDescription.trim() ? { description: formDescription.trim() } : {}),
        priority: formPriority,
        category: formCategory,
        ...(formDueDate ? { due_date: formDueDate } : {}),
        ...(projectId ? { project_id: projectId } : {}),
      });
      if (!saved) {
        setTaskSaveError("Task was not saved. Check the fields and try again.");
        return;
      }

      setSubtasks([]);
      setFormTitle("");
      setFormDescription("");
      setFormPriority("medium");
      setFormCategory("Research");
      setFormDueDate("");
      setFormProjectId("");
      setShowAddModal(false);
      setIsLearningHandoff(false);
      setLearningReturnUrl(`${ATLAS_ORIGIN}/`);
      if (userId) clearLearningDraft(userId);
    } catch (error) {
      logger.error("Failed to create task", error);
      setTaskSaveError("Task was not saved. Please try again.");
    } finally {
      savePendingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleUpdateTask = async () => {
    if (!editingTask || !formTitle.trim() || savePendingRef.current) return;
    const projectId = formProjectId.trim();
    if (projectId && !isValidProjectId(projectId)) {
      setTaskSaveError("Project ID must be a valid UUID.");
      return;
    }
    if (!validTaskSubtasks(subtasks)) {
      setTaskSaveError("Use up to 50 subtasks with titles of 1–200 characters.");
      return;
    }
    setTaskSaveError(null);
    savePendingRef.current = true;
    setIsSubmitting(true);
    const changes = {
      title: formTitle.trim(),
      description: formDescription.trim() || null,
      priority: formPriority,
      category: formCategory,
      due_date: formDueDate || null,
      project_id: projectId || null,
    };
    try {
      if (checklistAvailable && JSON.stringify(subtasks) !== JSON.stringify(taskSubtasks(editingTask))) {
        const result = await saveChecklistEdit(editingTask, { ...changes, subtasks });
        if (result !== "saved") {
          setTaskSaveError(result === "conflict"
            ? "Another tab changed or deleted this task. Your edits are still here. Copy them, then close and reopen the task to retry with the latest version."
            : "Task was not saved. Check the fields and try again.");
          return;
        }
      } else if (!await updateTask(editingTask.id, changes)) {
        setTaskSaveError("Task was not saved. Check the fields and try again.");
        return;
      }
      handleCancelEdit();
    } catch (error) {
      logger.error("Failed to update task", error);
      setTaskSaveError("Task was not saved. Please try again.");
    } finally {
      savePendingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleEditClick = (task: Task, opener?: HTMLElement) => {
    taskFocus.remember(opener);
    setEditingTask(task);
    setSubtasks(taskSubtasks(task));
    setFormTitle(task.title);
    setFormDescription(task.description || "");
    setFormPriority(task.priority);
    setFormCategory((task.category as TaskCategory) || "Research");
    setFormDueDate(task.due_date || "");
    setFormProjectId(task.project_id || "");
  };

  const handleToggleComplete = async (task: Task) => {
    await completeTask(task.id);
  };

  const handleStartFocus = (task: Task) => {
    if (task.completed) return;
    useAppStore.getState().setSelectedTask(task);
    useTodayPlanStore.getState().setPendingFocusTaskId(task.id);
    navigateToView("focus");
  };

  const { handleDeleteWithUndo } = useUndoDelete(
    (task: Task) => deleteTask(task.id),
    (task: Task) => restoreTask(task),
    { entityLabel: "Task" },
  );

  const handleCancelEdit = () => {
    setSubtasks([]);
    setEditingTask(null);
    setFormTitle("");
    setFormDescription("");
    setFormPriority("medium");
    setFormCategory("Research");
    setFormDueDate("");
    setFormProjectId("");
  };

  const handleExport = (format: "markdown" | "csv" | "json") => {
    if (sortedTasks.length === 0) {
      toast.error("No tasks to export");
      return;
    }

    const timestamp = new Date().toISOString().split("T")[0];
    let content = "";
    let filename = "";
    let type = "";

    try {
      switch (format) {
        case "markdown":
          content = convertTasksToMarkdown(sortedTasks);
          filename = `research-tasks-${timestamp}.md`;
          type = "text/markdown";
          break;
        case "csv":
          content = convertTasksToCSV(sortedTasks);
          filename = `research-tasks-${timestamp}.csv`;
          type = "text/csv";
          break;
        case "json":
          content = convertTasksToJSON(sortedTasks);
          filename = `research-tasks-${timestamp}.json`;
          type = "application/json";
          break;
      }

      downloadFile(content, filename, type);
      toast.success(
        `Exported ${sortedTasks.length} tasks as ${format.toUpperCase()}`,
      );
    } catch (err) {
      logger.error("Export failed", err);
      toast.error("Failed to export tasks");
    }
  };

  if (loading && tasks.length === 0) {
    return (
      <div className="p-4 sm:p-6">
        <ListSkeleton count={6} itemType="task" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg-base">
      <PageHeader
        className="bg-bg-surface"
        title="Task Manager"
        actions={
          <>
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <Button type="button" variant="outline" title="Export tasks">
                  <Download aria-hidden="true" />
                  <span className="hidden sm:inline">Export</span>
                </Button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  className="z-dropdown min-w-[180px] rounded-surface border border-border-subtle bg-bg-surface p-1 shadow-md animate-in fade-in-0 zoom-in-95"
                  align="end"
                  sideOffset={5}
                >
                  <DropdownMenu.Item
                    onSelect={() => handleExport("markdown")}
                    className="flex cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-small text-text-primary outline-hidden hover:bg-bg-elevated focus:bg-bg-elevated"
                  >
                    <FileText className="h-4 w-4" aria-hidden="true" />
                    Markdown (.md)
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() => handleExport("csv")}
                    className="flex cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-small text-text-primary outline-hidden hover:bg-bg-elevated focus:bg-bg-elevated"
                  >
                    <Table className="h-4 w-4" aria-hidden="true" />
                    CSV (.csv)
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() => handleExport("json")}
                    className="flex cursor-pointer items-center gap-2 rounded-control px-3 py-2 text-small text-text-primary outline-hidden hover:bg-bg-elevated focus:bg-bg-elevated"
                  >
                    <FileJson className="h-4 w-4" aria-hidden="true" />
                    JSON (.json)
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
            <Button type="button" onClick={(event) => { taskFocus.remember(event.currentTarget); setShowAddModal(true); }}>
              <Plus aria-hidden="true" />
              New Task
            </Button>
          </>
        }
      />

      <div className="border-b border-border-subtle bg-bg-surface p-4 sm:p-6">
        {/* Progress Bar */}
        {totalCount > 0 && (
          <div className="mb-4" aria-label="Task completion progress">
            <div className="mb-2 flex items-center justify-between gap-4">
              <span className="text-small text-text-secondary">
                {completedCount} of {totalCount} tasks completed
              </span>
              <span className="font-mono text-small font-semibold tabular-nums text-primary-500">
                {progressPercentage}%
              </span>
            </div>
            <div
              className="h-2 overflow-hidden rounded-full border border-border-subtle bg-bg-elevated"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPercentage}
              aria-label="Task completion progress"
            >
              <div
                className="h-full bg-primary-500"
                style={{ width: `${progressPercentage}%` }}
              />
            </div>
          </div>
        )}

        {/* Filters & search */}
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2" aria-label="Task status filters">
            {(["all", "pending", "completed", "overdue"] as TaskFilter[]).map(
              (f) => (
                <Button
                  key={f}
                  type="button"
                  size="sm"
                  variant={filter === f ? "default" : "secondary"}
                  onClick={() => selectFilter(f)}
                  aria-pressed={filter === f}
                  className="min-w-11 text-small capitalize md:min-h-10"
                >
                  {f}
                </Button>
              ),
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-3 xl:flex-row xl:items-center">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="task-filter-category" className="sr-only">
                Filter by category
              </label>
              <select
                id="task-filter-category"
                value={categoryFilter}
                onChange={(e) =>
                  setCategoryFilter(e.target.value as "all" | TaskCategory)
                }
                className="min-h-11 rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus md:min-h-0"
              >
                <option value="all">All categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {/* Project ids are raw ids with no name resolver — hide the
                  filter instead of showing a dead-end dropdown. */}
              {projectIdsInUse.length > 0 && (
                <>
                  <label htmlFor="task-filter-project" className="sr-only">
                    Filter by project
                  </label>
                  <select
                    id="task-filter-project"
                    value={projectFilter}
                    onChange={(e) => setProjectFilter(e.target.value)}
                    className="min-h-11 max-w-full rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus sm:max-w-56 md:min-h-0"
                  >
                    <option value="all">All projects</option>
                    {projectIdsInUse.map((id) => (
                      <option key={id} value={id}>
                        {id}
                      </option>
                    ))}
                  </select>
                </>
              )}
              {courseCounts.length > 0 && (
                <>
                  <label htmlFor="task-filter-course" className="sr-only">
                    Filter by course
                  </label>
                  <select
                    id="task-filter-course"
                    value={courseFilter}
                    onChange={(e) => setCourseFilter(e.target.value)}
                    className="min-h-11 max-w-full rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus sm:max-w-56 md:min-h-0"
                  >
                    <option value="all">All courses</option>
                    {courseCounts.map(([slug, count]) => (
                      <option key={slug} value={slug}>
                        {atlasCourseLabel(slug)} ({count})
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>

            <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative min-w-0 flex-1 sm:min-w-64">
                <label htmlFor="task-search-input" className="sr-only">
                  Search tasks
                </label>
                <SearchIcon
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary"
                  aria-hidden="true"
                />
                <Input
                  id="task-search-input"
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search tasks..."
                  aria-label="Search tasks"
                  className="bg-bg-base pl-10 pr-12 text-small"
                />
                {searchQuery && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      setSearchQuery("");
                      searchInputRef.current?.focus();
                    }}
                    className="absolute right-0 top-1/2 -translate-y-1/2 rounded-full text-text-tertiary hover:text-text-primary"
                    aria-label="Clear search"
                    title="Clear search"
                  >
                    <X aria-hidden="true" />
                  </Button>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <label htmlFor="task-sort" className="text-small text-text-tertiary">
                  Sort by
                </label>
                <select
                  id="task-sort"
                  value={sortOption}
                  onChange={(event) =>
                    setSortOption(event.target.value as SortOption)
                  }
                  className="min-h-11 rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus md:min-h-0"
                >
                  <option value="due_date">Due date</option>
                  <option value="priority">Priority</option>
                  <option value="recent">Recently added</option>
                </select>
              </div>

              <Button
                type="button"
                size="sm"
                variant={compactView ? "secondary" : "outline"}
                onClick={() => setCompactView((prev) => !prev)}
                aria-pressed={compactView}
                className="shrink-0 text-small"
              >
                {compactView ? "Comfortable view" : "Compact view"}
              </Button>
            </div>
          </div>
        </div>
      </div>

      {resumableDraft && !showAddModal && (
        <div role="status" className="mx-4 mt-4 flex shrink-0 flex-wrap items-center gap-2 rounded-control border border-border-subtle bg-bg-elevated px-3 py-2 text-small text-text-secondary sm:mx-6">
          <span className="min-w-0 flex-1">Unfinished Learning Atlas task: {resumableDraft.title}</span>
          <Button type="button" size="sm" onClick={() => openHandoff(resumableDraft)}>Resume</Button>
          <Button type="button" size="sm" variant="outline" onClick={discardLearningDraft}>Discard</Button>
        </div>
      )}
      <SyncErrorNotice error={tasksSyncError} className="mx-4 mt-4 shrink-0 sm:mx-6" />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        {sortedTasks.length === 0 ? !tasksSyncError && (
          <EmptyState
            className="min-h-64 py-16"
            icon={<CheckCircle2 className="h-6 w-6" />}
            title={searchQuery ? "No matches found" : "No tasks match your filters"}
            description={
              searchQuery
                ? "Try a different keyword or clear your search."
                : "Create a new task or adjust filters to see more items."
            }
            action={
              <Button type="button" onClick={(event) => { taskFocus.remember(event.currentTarget); setShowAddModal(true); }}>
                <Plus aria-hidden="true" />
                New Task
              </Button>
            }
          />
        ) : (
          <div className="space-y-3">
            {sortedTasks.map((task) => {
              const isSelected =
                selectedTaskId != null && task.id === selectedTaskId;
              return (
                <div
                  key={task.id}
                  ref={isSelected ? handleSelectedCardRef : undefined}
                  className={
                    isSelected
                      ? "rounded-surface ring-2 ring-primary-500"
                      : undefined
                  }
                >
                  <TaskCard
                    task={task}
                    onToggleComplete={handleToggleComplete}
                    onEdit={handleEditClick}
                    onDelete={() => void handleDeleteWithUndo(task)}
                    onFocus={handleStartFocus}
                    compact={compactView}
                    highlightQuery={searchQuery}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add/Edit Modal */}
      <FormDialog
        isOpen={showAddModal || editingTask !== null}
        onCloseAutoFocus={taskFocus.restore}
        onClose={() => {
          if (savePendingRef.current) return;
          setShowAddModal(false);
          setTaskSaveError(null);
          setIsLearningHandoff(false);
          setLearningReturnUrl(`${ATLAS_ORIGIN}/`);
          setPendingHandoff(null);
          if (userId) clearLearningDraft(userId);
          handleCancelEdit();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (editingTask) {
            handleUpdateTask();
          } else {
            handleAddTask();
          }
        }}
        title={editingTask ? "Edit Task" : "New Task"}
        fitVisibleViewport
        icon={
          <CheckCircle2
            className="h-6 w-6 text-primary-500"
            aria-hidden="true"
          />
        }
        submitText={editingTask ? "Update" : "Create"}
        isLoading={isSubmitting}
        isSubmitDisabled={!formTitle.trim() || isSubmitting || duplicateBlocked}
      >
        <div className="space-y-4">
          {taskSaveError && (
            <p role="alert" className="text-small text-destructive">{taskSaveError}</p>
          )}
          {pendingHandoff && (
            <div role="status" className="space-y-2 rounded-control border border-border-moderate bg-bg-elevated px-3 py-2 text-small text-text-secondary">
              <p>A new lesson task is waiting: {pendingHandoff.title}. Your current edits are unchanged.</p>
              <div className="flex gap-2">
                <Button type="button" size="sm" onClick={() => openHandoff(pendingHandoff)}>Replace my draft</Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setPendingHandoff(null)}>Keep my draft</Button>
              </div>
            </div>
          )}
          {existingLessonTask && (
            <div role="status" className="space-y-2 rounded-control border border-border-moderate bg-bg-elevated px-3 py-2 text-small text-text-secondary">
              <p>This lesson is already queued: {existingLessonTask.title}.</p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    const task = existingLessonTask;
                    setShowAddModal(false);
                    setIsLearningHandoff(false);
                    setLearningReturnUrl(`${ATLAS_ORIGIN}/`);
                    if (userId) clearLearningDraft(userId);
                    handleEditClick(task);
                  }}
                >
                  Open existing task
                </Button>
                {duplicateBlocked && (
                  <Button type="button" size="sm" variant="outline" onClick={() => setAllowDuplicateLesson(true)}>
                    Create another anyway
                  </Button>
                )}
              </div>
            </div>
          )}
          {isLearningHandoff && !editingTask && (
            <p className="rounded-control border border-border-subtle bg-bg-elevated px-3 py-2 text-small text-text-secondary">
              Started from Learning Atlas.{" "}
              <a
                href={learningReturnUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-primary-500 underline underline-offset-2"
              >
                Back to lesson
              </a>
            </p>
          )}
          {/* Title */}
          <div>
            <Label
              htmlFor="task-title"
              className="mb-2 block text-small font-medium text-text-primary"
            >
              Title
            </Label>
            <Input
              id="task-title"
              type="text"
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              className="bg-bg-base text-small"
              placeholder="What needs to be done?"
              autoFocus={editingTask !== null}
            />
          </div>

          {/* Description */}
          <div>
            <Label
              htmlFor="task-description"
              className="mb-2 block text-small font-medium text-text-primary"
            >
              Description (Optional)
            </Label>
            <textarea
              id="task-description"
              value={formDescription}
              onChange={(e) => setFormDescription(e.target.value)}
              className="min-h-20 w-full resize-y rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus"
              placeholder="Add more details..."
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Priority */}
            <div>
              <Label
                htmlFor="task-priority"
                className="mb-2 block text-small font-medium text-text-primary"
              >
                Priority
              </Label>
              <select
                id="task-priority"
                value={formPriority}
                onChange={(e) =>
                  setFormPriority(e.target.value as TaskPriority)
                }
                className="min-h-11 w-full rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus capitalize md:min-h-0"
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p} className="capitalize">
                    {p}
                  </option>
                ))}
              </select>
            </div>

            {/* Category */}
            <div>
              <Label
                htmlFor="task-category"
                className="mb-2 block text-small font-medium text-text-primary"
              >
                Category
              </Label>
              <select
                id="task-category"
                value={formCategory}
                onChange={(e) =>
                  setFormCategory(e.target.value as TaskCategory)
                }
                className="min-h-11 w-full rounded-control border border-border-moderate bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus md:min-h-0"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Due Date */}
          <div>
            <Label
              htmlFor="task-due-date"
              className="mb-2 block text-small font-medium text-text-primary"
            >
              Due Date
            </Label>
            <Input
              id="task-due-date"
              type="date"
              value={formDueDate}
              onChange={(e) => setFormDueDate(e.target.value)}
              className="bg-bg-base text-small"
            />
          </div>

          {/* Project */}
          <div>
            <Label
              htmlFor="task-project"
              className="mb-2 block text-small font-medium text-text-primary"
            >
              Project ID (Optional)
            </Label>
            <Input
              id="task-project"
              type="text"
              value={formProjectId}
              onChange={(e) => setFormProjectId(e.target.value)}
              className="bg-bg-base text-small"
              placeholder="Assign to a project id"
            />
          </div>
          {checklistAvailable && <SubtaskEditor value={subtasks} onChange={setSubtasks} disabled={isSubmitting} />}
        </div>
      </FormDialog>
    </div>
  );
}

