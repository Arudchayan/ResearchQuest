import { useDialogFocusReturn } from "../../hooks/useDialogFocusReturn";
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useFilteredList } from "../../hooks/useFilteredList";
import {
  Plus,
} from "lucide-react";
import { useTasks } from "../../hooks/useTasks";
import { useUndoDelete } from "../../hooks/useUndoDelete";
import type { Task } from "../../types/database";
import { supabase } from "../../lib/supabase";
import { taskChecklistAvailable } from "../../lib/taskChecklistAvailability";
import { ListSkeleton } from "../ui/Skeleton";
import { FormDialog } from "../ui/FormDialog";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { Button } from "../ui/button";
import { logger } from "../../utils/logger";
import { useAppStore } from "../../store/appStore";
import { SyncErrorNotice } from "../layout/SyncErrorNotice";
import { ViewHeader } from "../ui/ViewHeader";
import { LibraryLoadOlder } from "../ui/LibraryLoadOlder";
import { RouteUnavailableBanner } from "../ui/RouteUnavailable";
import type { TaskFilter } from "./taskTypes";
import { DEFAULT_TASK_FILTERS, hasActiveTaskFilters, matchesTaskFilters, type TaskFilters } from "./taskFilters";
import { DEFAULT_TASK_VIEW, loadTaskView, saveTaskView, type TaskView } from "./taskView";
import { BulkEditBar } from "./BulkEditBar";
import { EMPTY_TASK_FORM, duplicateTaskForm, newTaskInput, taskFormValues, type TaskFormValues } from "./taskForm";
import { TaskFormFields } from "./TaskFormFields";
import { ComposerNotices, SaveAndAddAnother } from "./ComposerExtras";
import { LessonNotice } from "./LessonNotice";
import { TaskToolbar } from "./TaskToolbar";
import { TaskProgress } from "./TaskProgress";
import { TaskExportMenu } from "./TaskExportMenu";
import { compareTasks } from "./taskSort";
import { validateTaskFields, type TaskFieldErrors, type TaskFieldName } from "./taskFormValidation";
import { taskSubtasks, validTaskSubtasks } from "../../utils/taskSubtasks";
import { SubtaskEditor } from "./SubtaskEditor";
import { projectLabel, projectLabels } from "./taskProjects";
import type { ProjectChoice } from "./taskProjects";
import { TaskList } from "./TaskList";
import { listSections, PAGE_SIZE } from "./taskGroups";
import {
  clearLearningDraft,
  clearLearningTaskHandoff,
  loadLearningDraft,
  readLearningTaskHandoff,
  saveLearningDraft,
  type LearningTaskDraft,
} from "./learningHandoff";
import { ATLAS_ORIGIN, atlasCourseSlug, savedAtlasLessonUrl } from "./savedLessonLink";
import { consumeComposeIntent } from "../../lib/composeIntent";
import { navigateToView, subscribeSoftNavigation } from "../../lib/softNavigation";
import { useTodayPlanStore } from "../../store/todayPlanStore";
import { dateInputValue, todayKey } from "../../utils/time";

const NO_PINS: string[] = [];

function taskFilterFromUrl(url: URL): TaskFilter | undefined {
  const value = url.searchParams.get("filter");
  return value === "all" || value === "pending" || value === "completed" || value === "overdue" ? value : undefined;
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
  const [projects, setProjects] = useState<ProjectChoice[]>([]);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    // Names are a convenience: a failed read leaves ids as "Unknown project".
    void (async () => {
      try {
        const { data } = await supabase.from("research_projects").select("id,name").eq("user_id", userId).order("name").limit(100);
        if (active) setProjects((data ?? []) as ProjectChoice[]);
      } catch {
        if (active) setProjects([]);
      }
    })();
    return () => { active = false; };
  }, [userId]);
  const projectNames = useMemo(() => projectLabels(projects), [projects]);
  const {
    tasks,
    loading,
    createTask,
    updateTask,
    saveTaskEdit,
    completeTask,
    deleteTask,
    restoreTask,
  } = useTasks(userId);
  const tasksSyncError = useAppStore(
    (state) => state.dataSyncErrors?.tasks ?? null,
  );
  const selectedTaskId = useAppStore(
    (state) => state.selectedTask?.id ?? null,
  );

  const pinnedTodayIds = useTodayPlanStore((state) =>
    state.dayKey === todayKey() ? state.orderedIds : NO_PINS,
  );
  const [view, setView] = useState<TaskView>(() => ({
    ...DEFAULT_TASK_VIEW,
    filters: { ...DEFAULT_TASK_FILTERS, status: taskFilterFromUrl(new URL(window.location.href)) ?? "all" },
  }));
  const { filters, sort: sortOption, groupBy, compact: compactView } = view;
  // The remembered view of this account. A status in the URL wins over it, and
  // so does a choice made before the account was known.
  const viewTouchedRef = useRef(false);
  useEffect(() => {
    if (!userId || viewTouchedRef.current) return;
    const stored = loadTaskView(userId);
    const status = taskFilterFromUrl(new URL(window.location.href)) ?? stored.filters.status;
    setView({ ...stored, filters: { ...stored.filters, status } });
  }, [userId]);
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
  // Title of the task the new composer was copied from.
  const [duplicateOf, setDuplicateOf] = useState<string | null>(null);
  // Title just written by "Save and add another".
  const [savedTitle, setSavedTitle] = useState<string | null>(null);

  const [form, setForm] = useState<TaskFormValues>(EMPTY_TASK_FORM);
  const changeForm = useCallback(
    (patch: Partial<TaskFormValues>) => setForm((current) => ({ ...current, ...patch })),
    [],
  );
  const [fieldErrors, setFieldErrors] = useState<TaskFieldErrors>({});
  // The fields the composer opened with; null until the next render records them.
  const openedSnapshotRef = useRef<string | null>(null);

  const composerRef = useRef({ dirty: false, handoff: false });
  useEffect(() => {
    const hasEdits = Boolean(
      form.title || form.description || form.dueDate || form.projectId || form.subtasks.length,
    );
    composerRef.current = {
      dirty: (showAddModal && hasEdits) || editingTask !== null,
      handoff: isLearningHandoff,
    };
  }, [showAddModal, editingTask, form, isLearningHandoff]);

  const openHandoff = useCallback((draft: LearningTaskDraft) => {
    setEditingTask(null);
    setDuplicateOf(null);
    setForm({ ...EMPTY_TASK_FORM, title: draft.title, description: draft.description, category: "Study" });
    setIsLearningHandoff(true);
    setLearningReturnUrl(draft.lessonUrl || `${ATLAS_ORIGIN}/`);
    setAllowDuplicateLesson(false);
    setPendingHandoff(null);
    setResumableDraft(null);
    setTaskSaveError(null);
    setFieldErrors({});
    openedSnapshotRef.current = null;
    taskFocus.remember(null);
    setShowAddModal(true);
  }, [taskFocus.remember]);

  useEffect(() => {
    const applyRoute = () => {
      const url = new URL(window.location.href);
      const status = taskFilterFromUrl(url);
      // Without one in the URL the remembered status stays.
      if (status) setView((current) => ({ ...current, filters: { ...current.filters, status } }));
      if (consumeComposeIntent(url)) {
        taskFocus.remember(null);
        setShowAddModal(true);
        return;
      }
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
    if (!userId || !isLearningHandoff || editingTask || !showAddModal || !form.title.trim()) return;
    saveLearningDraft(userId, {
      title: form.title,
      description: form.description,
      lessonUrl: learningReturnUrl === `${ATLAS_ORIGIN}/` ? null : learningReturnUrl,
    });
  }, [userId, isLearningHandoff, editingTask, showAddModal, form.title, form.description, learningReturnUrl]);

  useEffect(() => {
    if (userId && !composerRef.current.handoff) setResumableDraft(loadLearningDraft(userId));
  }, [userId]);

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      setUserId(user?.id);
    });
  }, [taskFocus.remember]);

  const changeView = (patch: Partial<TaskView>) => {
    viewTouchedRef.current = true;
    const next = { ...view, ...patch };
    setView(next);
    if (userId) saveTaskView(userId, next);
  };

  // The status filter also lives in the URL.
  function syncStatusUrl(status: TaskFilter) {
    const url = new URL(window.location.href);
    if (status === "all") url.searchParams.delete("filter");
    else url.searchParams.set("filter", status);
    window.history.replaceState(window.history.state, "", url);
  }
  function changeFilters(patch: Partial<TaskFilters>) {
    if (patch.status) syncStatusUrl(patch.status);
    changeView({ filters: { ...filters, ...patch } });
  }

  const filtered = hasActiveTaskFilters(filters);
  // The button unmounts with the empty state, so hand focus to the search box.
  function clearFilters() {
    changeFilters(DEFAULT_TASK_FILTERS);
    document.getElementById("task-search-input")?.focus();
  }
  function resetView() {
    syncStatusUrl("all");
    setView(DEFAULT_TASK_VIEW);
    if (userId) saveTaskView(userId, null);
    document.getElementById("task-search-input")?.focus();
  }

  const projectIdsInUse = useMemo(() => {
    const ids = new Set<string>();
    for (const t of tasks) {
      const pid = t.project_id?.trim();
      if (pid) ids.add(pid);
    }
    return Array.from(ids).sort((a, b) => projectLabel(projectNames, a).localeCompare(projectLabel(projectNames, b)));
  }, [tasks, projectNames]);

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
    filters.query,
    useCallback((task: Task) => [
      task.title,
      task.description ?? "",
      task.category ?? "",
      task.project_id ? projectLabel(projectNames, task.project_id) : "",
      task.priority,
      task.completed ? "completed done" : "pending active",
      task.due_date ?? "",
    ].join(" "), [projectNames]),
    useCallback((a: Task, b: Task) => compareTasks(a, b, sortOption), [sortOption]),
    useCallback((task: Task) => matchesTaskFilters(task, filters), [filters]),
  );

  // A long list is rendered a page at a time; a different view starts at the first page.
  const viewKey = JSON.stringify([filters, sortOption, groupBy]);
  const [page, setPage] = useState({ viewKey, limit: PAGE_SIZE });
  const limit = page.viewKey === viewKey ? page.limit : PAGE_SIZE;
  const { sections, listed } = useMemo(() => listSections(sortedTasks, groupBy, limit), [sortedTasks, groupBy, limit]);

  // The opened task can be outside the listed rows: hidden by a filter, or further down.
  const [revealedId, setRevealedId] = useState<string | null>(null);
  const openedTask = selectedTaskId ? tasks.find((task) => task.id === selectedTaskId) : undefined;
  const openedHidden = openedTask !== undefined && !sortedTasks.includes(openedTask);
  const extraTask = openedTask && (openedHidden ? revealedId === openedTask.id : !listed.includes(openedTask))
    ? openedTask : undefined;
  const onScreen = useMemo(() => extraTask ? [extraTask, ...listed] : listed, [extraTask, listed]);

  // Only rows on screen can stay selected, so a bulk edit never reaches a task unseen.
  const [selection, setSelection] = useState<ReadonlySet<string> | null>(null);
  const selected = useMemo(() => onScreen.filter((task) => selection?.has(task.id)), [onScreen, selection]);
  useEffect(() => {
    if (selection && selection.size !== selected.length) setSelection(new Set(selected.map((task) => task.id)));
  }, [selection, selected]);

  const allSortedTasks = useMemo(
    () => [...tasks].sort((a, b) => compareTasks(a, b, sortOption)),
    [tasks, sortOption],
  );

  const [isSubmitting, setIsSubmitting] = useState(false);
  // Synchronous guard: React state updates are async, so two rapid submits
  // (e.g. double requestSubmit) would both pass the isSubmitting check.
  const savePendingRef = useRef(false);

  const clearFieldError = (field: TaskFieldName) =>
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  // Reports every invalid field at once and moves focus to the first one.
  const rejectInvalidFields = (): boolean => {
    const errors = validateTaskFields(form);
    setFieldErrors(errors);
    const first = (["title", "description", "project"] as const).find((field) => errors[field]);
    if (!first) return false;
    document.getElementById(`task-${first}`)?.focus();
    return true;
  };

  // The next task starts at its title, which takes focus only once the form is unlocked.
  const toTitle = useRef(false);
  useEffect(() => {
    if (isSubmitting || !toTitle.current) return;
    toTitle.current = false;
    document.getElementById("task-title")?.focus();
  }, [isSubmitting]);

  const handleAddTask = async (addAnother = false) => {
    if (!form.title.trim() || isSubmitting || savePendingRef.current || duplicateBlocked) return;
    // project_id is UUID-typed in the DB: reject non-UUID input with a
    // field error instead of surfacing a 22P02 write failure.
    if (rejectInvalidFields()) return;
    if (!validTaskSubtasks(form.subtasks)) {
      setTaskSaveError("Use up to 50 subtasks with titles of 1–200 characters.");
      return;
    }
    savePendingRef.current = true;
    setIsSubmitting(true);
    setTaskSaveError(null);
    try {
      const saved = await createTask(newTaskInput(form, checklistAvailable));
      if (!saved) {
        setTaskSaveError("Task was not saved. Check the fields and try again.");
        return;
      }

      if (addAnother) {
        // Keep the choices that describe the batch; drop what was just saved.
        const { priority, category, projectId: project } = form;
        setForm({ ...EMPTY_TASK_FORM, priority, category, projectId: project });
        setDuplicateOf(null);
        setSavedTitle(form.title.trim());
        openedSnapshotRef.current = null;
        toTitle.current = true;
      } else {
        handleCancelEdit();
        setShowAddModal(false);
      }
      setIsLearningHandoff(false);
      setLearningReturnUrl(`${ATLAS_ORIGIN}/`);
      // Saving an ordinary task must not drop a lesson still waiting to be resumed.
      if (userId && isLearningHandoff) clearLearningDraft(userId);
    } catch (error) {
      logger.error("Failed to create task", error);
      setTaskSaveError("Task was not saved. Please try again.");
    } finally {
      savePendingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleUpdateTask = async () => {
    if (!editingTask || !form.title.trim() || savePendingRef.current) return;
    if (rejectInvalidFields()) return;
    const projectId = form.projectId.trim();
    if (!validTaskSubtasks(form.subtasks)) {
      setTaskSaveError("Use up to 50 subtasks with titles of 1–200 characters.");
      return;
    }
    setTaskSaveError(null);
    savePendingRef.current = true;
    setIsSubmitting(true);
    const changes = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      priority: form.priority,
      category: form.category || null,
      ...(form.dueDate !== dateInputValue(editingTask.due_date) ? { due_date: form.dueDate || null } : {}),
      project_id: projectId || null,
    };
    try {
      const result = await saveTaskEdit(editingTask, {
        ...changes,
        ...(checklistAvailable && JSON.stringify(form.subtasks) !== JSON.stringify(taskSubtasks(editingTask))
          ? { subtasks: form.subtasks } : {}),
      });
      if (result === "missing" || result === "failed") {
        setTaskSaveError(result === "missing"
          ? "This task was deleted on another tab or device. Your edits are still here. Copy what you need before closing."
          : "Task was not saved. Check the fields and try again.");
        return;
      }
      // An edit that clashed or has to wait is kept, and the notice above the page says so.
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
    openedSnapshotRef.current = null;
    setFieldErrors({});
    setIsLearningHandoff(false);
    setEditingTask(task);
    setForm(taskFormValues(task));
  };

  // Nothing is written until the composer is submitted.
  const handleDuplicate = (task: Task, opener?: HTMLElement) => {
    taskFocus.remember(opener);
    openedSnapshotRef.current = null;
    setFieldErrors({});
    setTaskSaveError(null);
    setDuplicateOf(task.title);
    setForm(duplicateTaskForm(task));
    setShowAddModal(true);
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
  const handleDeleteById = (id: string) => {
    const task = tasks.find((t) => t.id === id);
    if (task) void handleDeleteWithUndo(task);
  };

  const openNewTask = (opener: HTMLElement) => {
    taskFocus.remember(opener);
    setShowAddModal(true);
  };

  // Closing a composer whose fields differ from what it opened with asks
  // before discarding; an untouched one closes straight away.
  const draftSnapshot = JSON.stringify(form);
  const composerOpen = showAddModal || editingTask !== null;
  // Tracks the closed form, then holds still while open. A handoff or an
  // existing task that replaces the open draft records a new starting point.
  useEffect(() => {
    if ((openedSnapshotRef.current === null) === composerOpen) {
      openedSnapshotRef.current = draftSnapshot;
    }
  });
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  const closeComposer = () => {
    setConfirmingDiscard(false);
    setShowAddModal(false);
    setTaskSaveError(null);
    setFieldErrors({});
    setIsLearningHandoff(false);
    setLearningReturnUrl(`${ATLAS_ORIGIN}/`);
    setPendingHandoff(null);
    // Only the lesson composer owns the stored draft.
    if (userId && isLearningHandoff && !editingTask) clearLearningDraft(userId);
    handleCancelEdit();
  };

  const requestCloseComposer = () => {
    if (savePendingRef.current) return;
    if (draftSnapshot !== openedSnapshotRef.current) {
      setConfirmingDiscard(true);
      return;
    }
    closeComposer();
  };

  const handleCancelEdit = () => {
    setFieldErrors({});
    setEditingTask(null);
    setDuplicateOf(null);
    setSavedTitle(null);
    setForm(EMPTY_TASK_FORM);
  };

  if (loading && tasks.length === 0) {
    return (
      <div className="p-4 sm:p-6">
        <ListSkeleton count={6} itemType="task" />
      </div>
    );
  }

  return (
    <div
      // On a phone the filters fill most of the screen, so they scroll away with the list.
      className="flex h-full min-h-0 flex-col bg-bg-surface max-md:overflow-y-auto"
      onKeyDown={(event) => { if (selection && event.key === "Escape" && !event.defaultPrevented) setSelection(null); }}
    >
      <ViewHeader
        title="Tasks"
        action={
          <>
            <TaskExportMenu shown={sortedTasks} all={allSortedTasks} />
            <Button type="button" onClick={(event) => openNewTask(event.currentTarget)}>
              <Plus aria-hidden="true" />
              New task
            </Button>
          </>
        }
      />

      <div className="gutter shrink-0 border-b border-border-subtle pb-4 pt-2">
        <TaskProgress tasks={tasks} visible={sortedTasks} filtered={filtered} />

        <TaskToolbar
          filters={filters}
          onChange={changeFilters}
          projectIds={projectIdsInUse}
          projectNames={projectNames}
          courseCounts={courseCounts}
          sort={sortOption}
          onSortChange={(sort) => changeView({ sort })}
          groupBy={groupBy}
          onGroupByChange={(groupBy) => changeView({ groupBy })}
          compact={compactView}
          onCompactChange={(compact) => changeView({ compact })}
          onReset={JSON.stringify(view) === JSON.stringify(DEFAULT_TASK_VIEW) ? undefined : resetView}
        />
      </div>

      {resumableDraft && !showAddModal && (
        <LessonNotice
          className="mx-4 mt-4 shrink-0 sm:mx-6"
          text={`Unfinished Learning Atlas task: ${resumableDraft.title}`}
          actions={[
            ["Resume", () => openHandoff(resumableDraft)],
            ["Discard", () => { if (userId) clearLearningDraft(userId); setResumableDraft(null); }],
          ]}
        />
      )}
      <SyncErrorNotice error={tasksSyncError} resource="tasks" className="mx-4 mt-4 shrink-0 sm:mx-6" />
      <RouteUnavailableBanner resource="tasks" hasSelection={openedTask !== undefined} className="mx-4 mt-4 sm:mx-6" />
      <div className="gutter py-4 md:min-h-0 md:flex-1 md:overflow-y-auto">
        <BulkEditBar
          listed={onScreen}
          selected={selected}
          selecting={selection !== null}
          onSelect={setSelection}
          updateTask={updateTask}
        />
        <TaskList
          tasks={onScreen}
          sections={sections}
          total={sortedTasks.length}
          onShowMore={(count) => setPage({ viewKey, limit: count })}
          extra={extraTask}
          extraHidden={openedHidden}
          hiddenTask={openedHidden && !extraTask ? openedTask : undefined}
          onReveal={setRevealedId}
          selection={selection ? new Set(selected.map((task) => task.id)) : undefined}
          onToggleSelected={(id) => setSelection((current) => {
            const next = new Set(current);
            if (!next.delete(id)) next.add(id);
            return next;
          })}
          query={filters.query}
          selectedTaskId={selectedTaskId}
          pinnedTodayIds={pinnedTodayIds}
          hasSyncError={Boolean(tasksSyncError)}
          onNewTask={openNewTask}
          onClearFilters={filtered ? clearFilters : undefined}
          onToggleComplete={handleToggleComplete}
          onEdit={handleEditClick}
          onDuplicate={handleDuplicate}
          onAssignCategory={(t, category) => void updateTask(t.id, { category })}
          onDelete={handleDeleteById}
          onFocus={handleStartFocus}
          onPinToday={(item) => useTodayPlanStore.getState().pin(item.id)}
          compact={compactView}
        />
        {(filters.status === "all" || filters.status === "completed") && <LibraryLoadOlder table="tasks" />}
      </div>

      {/* Add/Edit Modal */}
      <FormDialog
        isOpen={composerOpen}
        onCloseAutoFocus={taskFocus.restore}
        onClose={requestCloseComposer}
        onSubmit={(e) => {
          e.preventDefault();
          if (editingTask) {
            handleUpdateTask();
          } else {
            handleAddTask();
          }
        }}
        title={editingTask ? "Edit task" : duplicateOf !== null ? "Duplicate task" : "New task"}
        submitText={editingTask ? "Update" : "Create"}
        isLoading={isSubmitting}
        isSubmitDisabled={!form.title.trim() || isSubmitting || duplicateBlocked}
      >
        <div className="space-y-4">
          {taskSaveError && (
            <p role="alert" className="text-small text-destructive">{taskSaveError}</p>
          )}
          <ComposerNotices
            pendingHandoff={pendingHandoff}
            onReplaceDraft={openHandoff}
            onKeepDraft={() => setPendingHandoff(null)}
            existingLessonTask={existingLessonTask}
            onOpenExisting={(task) => { setShowAddModal(false); handleEditClick(task); }}
            onCreateAnyway={duplicateBlocked ? () => setAllowDuplicateLesson(true) : undefined}
            lessonLink={isLearningHandoff && !editingTask ? learningReturnUrl : null}
            duplicateOf={duplicateOf}
          />
          <TaskFormFields
            values={form}
            onChange={changeForm}
            fieldErrors={fieldErrors}
            onClearError={clearFieldError}
            projects={projects}
            projectNames={projectNames}
            autoFocusTitle={editingTask !== null}
          />
          {checklistAvailable && <SubtaskEditor value={form.subtasks} onChange={(subtasks) => changeForm({ subtasks })} disabled={isSubmitting} />}
          {!editingTask && (
            <SaveAndAddAnother
              savedTitle={savedTitle}
              disabled={!form.title.trim() || isSubmitting || duplicateBlocked}
              onClick={() => void handleAddTask(true)}
            />
          )}
        </div>
      </FormDialog>
      <ConfirmDialog
        isOpen={confirmingDiscard}
        onClose={() => setConfirmingDiscard(false)}
        onConfirm={closeComposer}
        title="Discard changes?"
        message="Unsaved edits will be lost."
        confirmText="Discard changes"
        cancelText="Keep editing"
        variant="warning"
      />
    </div>
  );
}

