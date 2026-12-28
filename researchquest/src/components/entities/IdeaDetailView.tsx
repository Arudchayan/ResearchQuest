import { useState, useEffect, useRef, useId, useMemo, lazy, Suspense } from "react";
import {
  Lightbulb,
  Calendar,
  TrendingUp,
  Edit2,
  Save,
  X,
  Trash,
  FileText,
  Search,
  Download,
  Table,
  FileJson,
  ListTodo,
  PenLine,
  Archive,
  ArchiveRestore,
  Link2,
  CalendarClock,
} from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import type { Idea, IdeaStage } from "../../types/database";
import { toast } from "sonner";
import { TopicReturn } from "../topics/TopicReturn";
import { TopicSelector } from "../topics/TopicSelector";
import { IdeaPriorityRatings } from "../ideas/IdeaPriorityRatings";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { Tooltip, TooltipTrigger, TooltipContent } from "../ui/tooltip";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/button";
import { cn } from "../../lib/utils";
import { useNotes } from "../../hooks/useNotes";
import { useTasks } from "../../hooks/useTasks";
import { useIdeaTaskPromotion } from "../../hooks/useIdeaTaskPromotion";
import { useIdeas } from "../../hooks/useIdeas";
import { isHeldBack } from "../../lib/rowSaves";
import { IDEA_STAGES } from "../ideas/ideaStages";
import { IdeaEvidenceSection } from "../ideas/IdeaEvidenceSection";
import { IdeaActivitySection } from "../ideas/IdeaActivitySection";
import { IdeaStageReviewDialog } from "../ideas/IdeaStageReviewDialog";
import {
  IDEA_CRITERIA_MAX_LENGTH,
  formatReviewDate,
  isIdeaArchived,
  stageNeedsReadinessReview,
} from "../ideas/ideaResearch";
import { useAppStore } from "../../store/appStore";
import { navigateToView, pathForView } from "../../lib/softNavigation";
import { logger } from "../../utils/logger";
import { IdeaDescription } from "../ideas/IdeaDescription";
import { IdeaFieldLimit } from "../ideas/IdeaFieldLimit";
import { IDEA_DESCRIPTION_MAX_LENGTH, IDEA_TITLE_MAX_LENGTH } from "../../lib/ideaLimits";
import { downloadIdeasExport, type IdeaExportFormat } from "../ideas/ideaBoardData";
import { downloadIdeaBrief } from "../ideas/ideaBrief";
import { PinOffline } from "../offline/OfflinePins";
import { readResearchProvenance } from "../../utils/deepResearch";
import {
  dropIdeaEdit,
  heldIdeaEdit,
  holdIdeaEdit,
  ideaColumns,
  ideaEditBase,
  ideaEditKey,
  mergeIdeaEdit,
  openIdeaEditor,
  type IdeaEdit,
} from "../ideas/ideaEditGuard";

const DeepResearchPanel = lazy(() => import("../research/DeepResearchPanel"));

interface IdeaDetailViewProps {
  idea: Idea;
  onUpdate: ReturnType<typeof useIdeas>["updateIdea"];
  onDelete?: (ideaId: string) => Promise<boolean>;
}

export function IdeaDetailView({
  idea,
  onUpdate,
  onDelete,
}: IdeaDetailViewProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editedTitle, setEditedTitle] = useState(idea.title);
  const [editedDescription, setEditedDescription] = useState(
    idea.description || "",
  );
  const [editedStage, setEditedStage] = useState(idea.stage);
  const [editedSuccess, setEditedSuccess] = useState(idea.success_criteria ?? "");
  const [editedFalsification, setEditedFalsification] = useState(
    idea.falsification_criteria ?? "",
  );
  const [editedReviewDate, setEditedReviewDate] = useState(
    idea.next_review_date ?? "",
  );
  const [reviewingStage, setReviewingStage] = useState<{
    updates: Partial<Idea>;
  } | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [saving, setSaving] = useState(false);
  // Set before the optimistic write, which shows the new values as stored.
  const savingRef = useRef(false);
  const [saveError, setSaveError] = useState("");
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const isMounted = useRef(true);
  const stageSelectId = useId();
  const researchTrigger = useRef<HTMLButtonElement>(null);

  // Identifies the idea and account a Deep Research panel was opened for.
  const [researchKey, setResearchKey] = useState<string | null>(null);

  const userId = useAppStore((state) => state.user?.id);
  const { createNote } = useNotes(userId);
  const { createTask } = useTasks(userId);
  const { updateIdea, appendResearch } = useIdeas(userId);
  const promotion = useIdeaTaskPromotion(createTask, updateIdea);

  const [pipelineBusy, setPipelineBusy] = useState(false);

  useEffect(() => {
    return () => {
      isMounted.current = false;
    };
  }, []);

  const editKey = ideaEditKey(userId, idea.id);
  const stored: IdeaEdit = {
    title: idea.title,
    description: idea.description || "",
    stage: idea.stage,
    success: idea.success_criteria ?? "",
    falsification: idea.falsification_criteria ?? "",
    reviewDate: idea.next_review_date ?? "",
  };
  const fill = (edit: IdeaEdit) => {
    setEditedTitle(edit.title);
    setEditedDescription(edit.description);
    setEditedStage(edit.stage);
    setEditedSuccess(edit.success);
    setEditedFalsification(edit.falsification);
    setEditedReviewDate(edit.reviewDate);
  };

  useEffect(() => {
    // Edits left unsaved come back, also when a failed save rolls the row back.
    const held = heldIdeaEdit(editKey);
    const edit = held ? mergeIdeaEdit(held, stored) : stored;
    if (held && !savingRef.current) holdIdeaEdit(editKey, { edit, base: ideaEditBase(held, edit, stored) });
    fill(edit);
    setIsEditing(Boolean(held));
    if (!held) setSaveError("");
  }, [
    idea.id,
    idea.title,
    idea.description,
    idea.stage,
    idea.success_criteria,
    idea.falsification_criteria,
    idea.next_review_date,
  ]);

  const changes = (): Partial<Idea> => {
    const nextTitle = editedTitle.trim();
    const nextDescription = editedDescription.trim();
    const updates: Partial<Idea> = {};
    if (nextTitle !== idea.title) {
      updates.title = nextTitle;
    }

    const currentDescription = (idea.description || "").trim();
    if (nextDescription !== currentDescription) {
      updates.description = nextDescription;
    }

    if (editedStage !== idea.stage) {
      updates.stage = editedStage;
    }

    const nextSuccess = editedSuccess.trim();
    if (nextSuccess !== (idea.success_criteria ?? "").trim()) {
      updates.success_criteria = nextSuccess || null;
    }
    const nextFalsification = editedFalsification.trim();
    if (nextFalsification !== (idea.falsification_criteria ?? "").trim()) {
      updates.falsification_criteria = nextFalsification || null;
    }
    if (editedReviewDate !== (idea.next_review_date ?? "")) {
      updates.next_review_date = editedReviewDate || null;
    }
    return updates;
  };

  useEffect(() => {
    openIdeaEditor.save = handleSave;
    // While saving, the row already shows the new values.
    if (!isEditing || savingRef.current) return;
    if (Object.keys(changes()).length === 0) return dropIdeaEdit(editKey);
    const edit = {
      title: editedTitle,
      description: editedDescription,
      stage: editedStage,
      success: editedSuccess,
      falsification: editedFalsification,
      reviewDate: editedReviewDate,
    };
    holdIdeaEdit(editKey, { base: ideaEditBase(heldIdeaEdit(editKey), edit, stored), edit });
  });

  const handleSave = async (): Promise<boolean> => {
    const nextTitle = editedTitle.trim();

    if (!nextTitle) {
      setSaveError("Title is required to save changes.");
      return false;
    }

    const updates = changes();
    if (Object.keys(updates).length === 0) {
      setSaveError("No changes to save yet.");
      return false;
    }

    // A title-only rename leaves the stored description alone, so older text
    // that is already too long does not block it.
    if (
      nextTitle.length > IDEA_TITLE_MAX_LENGTH ||
      (editedDescription.trim().length > IDEA_DESCRIPTION_MAX_LENGTH &&
        Object.keys(updates).some((key) => key !== "title"))
    ) {
      setSaveError("Shorten the text that is over its limit, then save.");
      return false;
    }

    // Moving into an evidence-backed stage is reviewed first; it never blocks.
    if (updates.stage && stageNeedsReadinessReview(idea.stage, updates.stage)) {
      setReviewingStage({ updates });
      return false;
    }

    return commitSave(updates);
  };

  const commitSave = async (updates: Partial<Idea>) => {
    setSaving(true);
    setSaveError("");
    savingRef.current = true;
    const base = ideaColumns(heldIdeaEdit(editKey)?.base ?? stored);
    const success = await onUpdate(idea.id, updates, idea.stage, base);
    savingRef.current = false;
    setSaving(false);

    // An edit that clashed or has to wait is kept, and the notice above the page says so.
    const held = isHeldBack("ideas", idea.id);
    if (success || held) {
      const stageChanged = updates.stage && updates.stage !== idea.stage;
      const hasContentUpdates = Object.keys(updates).some(
        (key) => key !== "stage",
      );
      dropIdeaEdit(editKey);
      setIsEditing(false);
      if (!held && (hasContentUpdates || !stageChanged)) {
        toast.success("Idea updated successfully");
      }
    } else {
      setSaveError("Unable to save changes. Please try again.");
    }
    return success || held;
  };

  const handleToggleArchive = async () => {
    if (archiving) return;
    const archived = isIdeaArchived(idea);
    setArchiving(true);
    try {
      const ok = await onUpdate(
        idea.id,
        { archived_at: archived ? null : new Date().toISOString() },
        idea.stage,
      );
      if (ok && !isHeldBack("ideas", idea.id)) {
        toast.success(
          archived
            ? `Idea restored to ${idea.stage}`
            : `Idea archived. It stays in ${idea.stage}.`,
        );
      }
    } finally {
      if (isMounted.current) setArchiving(false);
    }
  };

  const handleCancel = () => {
    dropIdeaEdit(editKey);
    fill(stored);
    setIsEditing(false);
    setSaveError("");
  };

  const handleDeleteClick = () => {
    setShowDeleteConfirm(true);
  };

  const handleConfirmDelete = async () => {
    if (!onDelete) return;
    setDeleting(true);
    if (await onDelete(idea.id)) dropIdeaEdit(editKey);

    if (isMounted.current) {
      setDeleting(false);
      setShowDeleteConfirm(false);
    }
  };

  const handleCreateNote = async () => {
    const newNote = await createNote({
      title: `Notes on Idea: ${idea.title}`,
      markdown_body: `# ${idea.title}\n\n**Stage:** ${idea.stage}\n\n${idea.description || ""}\n\n## Brainstorming\n`,
      linked_entity_ids: [idea.id],
    });

    if (newNote) {
      useAppStore.getState().setSelectedNote(newNote);
      useAppStore.getState().setSelectedIdea(null);
      navigateToView("notes", `/notes/${newNote.id}`);
    }
  };

  const handleStartWriting = async () => {
    if (pipelineBusy) return;
    setPipelineBusy(true);
    try {
      const descriptionQuote = idea.description
        ? `\n\n> ${idea.description}`
        : "";
      const newNote = await createNote({
        title: idea.title,
        markdown_body: `# ${idea.title}${descriptionQuote}\n`,
        tags: ["draft"],
        linked_entity_ids: [idea.id],
      });

      if (!newNote) {
        toast.error("Failed to create draft note");
        return;
      }

      const task = await createTask({
        title: `Draft: ${idea.title}`,
        priority: "medium",
        category: "Writing",
        completed: false,
      });

      if (!task) {
        toast.error("Failed to create writing task");
      }

      useAppStore.getState().setSelectedNote(newNote);
      useAppStore.getState().setSelectedIdea(null);
      navigateToView("notes", `/notes/${newNote.id}`);
    } finally {
      if (isMounted.current) {
        setPipelineBusy(false);
      }
    }
  };

  const researchProvenance = useMemo(
    () => readResearchProvenance(idea.description || ""),
    [idea.description],
  );

  const researchScope = JSON.stringify([userId, idea.id]);

  const handleExport = (format: IdeaExportFormat | "brief") => {
    try {
      const slug = idea.title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      if (format === "brief") {
        const current = useAppStore.getState();
        if (current.user?.id !== userId || !downloadIdeaBrief(idea, current.notes, current.papers, userId, `idea-${slug}`)) {
          toast.error("The idea is no longer available in this workspace");
          return;
        }
        toast.success("Exported idea brief");
        return;
      }
      downloadIdeasExport([idea], format, `idea-${slug}`);
      toast.success(`Exported idea as ${format.toUpperCase()}`);
    } catch (err: any) {
      logger.error("Export failed", err);
      toast.error(err.message || "Failed to export idea");
    }
  };

  // The id alone: a link never carries the title or description.
  const copyLink = () => {
    navigator.clipboard.writeText(`${window.location.origin}${pathForView("ideas", idea.id)}`).then(
      () => toast.success("Idea link copied"),
      () => toast.error("Failed to copy the idea link"),
    );
  };

  const editedStageDef =
    IDEA_STAGES.find(({ id }) => id === editedStage) ?? IDEA_STAGES[0];
  const currentStageDef =
    IDEA_STAGES.find(({ id }) => id === idea.stage) ?? IDEA_STAGES[0];

  const getStageDescription = (stage: IdeaStage) => {
    switch (stage) {
      case "Seed":
        return "Initial concept or thought - needs exploration and development";
      case "Developing":
        return "Actively being explored and refined with research backing";
      case "Supported":
        return "Well-researched with evidence supporting the concept";
      case "Mature":
        return "Fully developed idea ready for implementation or publication";
    }
  };

  return (
    <>
      <div className="p-4 sm:p-6 max-w-4xl mx-auto">
        <TopicReturn view="ideas" itemId={idea.id} />
        <div className="bg-bg-surface rounded-lg border border-border-subtle shadow-sm">
          {/* Header */}
          <div className="p-4 sm:p-6 border-b border-border-subtle">
            <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4 mb-4">
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 flex-1">
                <div className="p-3 bg-bg-elevated rounded-lg">
                  <Lightbulb className="w-6 h-6 text-primary-500" />
                </div>
                {isEditing ? (
                  <div className="min-w-0 flex-1">
                    <input
                      type="text"
                      value={editedTitle}
                      onChange={(e) => setEditedTitle(e.target.value)}
                      className="w-full text-2xl font-bold text-text-primary bg-bg-base border border-border-subtle rounded-md px-4 py-2 focus:outline-hidden focus:ring-2 focus:ring-focus"
                      placeholder="Idea title..."
                      aria-label="Idea title"
                      aria-describedby="edit-idea-title-limit"
                      aria-invalid={editedTitle.trim().length > IDEA_TITLE_MAX_LENGTH}
                    />
                    <IdeaFieldLimit
                      id="edit-idea-title-limit"
                      value={editedTitle}
                      max={IDEA_TITLE_MAX_LENGTH}
                    />
                  </div>
                ) : (
                  <h1 className="text-2xl font-bold text-text-primary">
                    {idea.title}
                  </h1>
                )}
              </div>

              <div className="flex items-center gap-2 md:self-start">
                {isEditing ? (
                  <>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          onClick={() => void handleSave()}
                          disabled={saving}
                          className="p-2 bg-primary-500 text-white rounded-md hover:bg-primary-600 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                          aria-label="Save changes"
                        >
                          <Save className="w-5 h-5" aria-hidden="true" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>Save changes</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          onClick={handleCancel}
                          className="p-2 bg-bg-elevated text-text-secondary rounded-md hover:bg-bg-base transition-colors"
                          aria-label="Cancel"
                        >
                          <X className="w-5 h-5" aria-hidden="true" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>Cancel</TooltipContent>
                    </Tooltip>
                  </>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 md:self-start">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void promotion.promote(idea)}
                      disabled={pipelineBusy || promotion.pendingIdeaId !== null}
                    >
                      <ListTodo className="w-4 h-4" aria-hidden="true" />
                      {promotion.byIdea.has(idea.id) ? "Open task" : "Promote to task"}
                    </Button>
                    {idea.stage === "Mature" && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleStartWriting()}
                        disabled={pipelineBusy || promotion.pendingIdeaId !== null}
                      >
                        <PenLine className="w-4 h-4" aria-hidden="true" />
                        Start writing
                      </Button>
                    )}
                    <DropdownMenu.Root>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <DropdownMenu.Trigger asChild>
                            <button
                              className="p-2 bg-bg-elevated text-text-secondary rounded-md hover:bg-bg-base transition-colors"
                              aria-label="Export idea"
                            >
                              <Download className="w-5 h-5" aria-hidden="true" />
                            </button>
                          </DropdownMenu.Trigger>
                        </TooltipTrigger>
                        <TooltipContent>Export idea</TooltipContent>
                      </Tooltip>
                      <DropdownMenu.Portal>
                        <DropdownMenu.Content
                          className="min-w-[160px] bg-bg-surface border border-border-subtle rounded-md shadow-md p-1 z-50 animate-in fade-in zoom-in-95"
                          align="end"
                        >
                          <DropdownMenu.Item
                            className="flex items-center gap-2 px-2 py-1.5 text-sm text-text-primary hover:bg-bg-elevated rounded cursor-pointer outline-hidden"
                            onSelect={() => handleExport("markdown")}
                          >
                            <FileText className="w-4 h-4 text-text-secondary" />
                            Markdown
                          </DropdownMenu.Item>
                          <DropdownMenu.Item
                            className="flex items-center gap-2 px-2 py-1.5 text-sm text-text-primary hover:bg-bg-elevated rounded cursor-pointer outline-hidden"
                            onSelect={() => handleExport("brief")}
                          >
                            <FileText className="w-4 h-4 text-text-secondary" />
                            Research brief (.md)
                          </DropdownMenu.Item>
                          <DropdownMenu.Item
                            className="flex items-center gap-2 px-2 py-1.5 text-sm text-text-primary hover:bg-bg-elevated rounded cursor-pointer outline-hidden"
                            onSelect={() => handleExport("csv")}
                          >
                            <Table className="w-4 h-4 text-text-secondary" />
                            CSV
                          </DropdownMenu.Item>
                          <DropdownMenu.Item
                            className="flex items-center gap-2 px-2 py-1.5 text-sm text-text-primary hover:bg-bg-elevated rounded cursor-pointer outline-hidden"
                            onSelect={() => handleExport("json")}
                          >
                            <FileJson className="w-4 h-4 text-text-secondary" />
                            JSON
                          </DropdownMenu.Item>
                        </DropdownMenu.Content>
                      </DropdownMenu.Portal>
                    </DropdownMenu.Root>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          ref={researchTrigger}
                          onClick={() => setResearchKey(researchScope)}
                          aria-expanded={researchKey === researchScope}
                          className="p-2 bg-info-bg text-info rounded-md hover:bg-info/20 transition-colors"
                          aria-label="Deep research"
                        >
                          <Search className="w-5 h-5" aria-hidden="true" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>Deep research</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          onClick={() => {
                            fill(stored);
                            setIsEditing(true);
                          }}
                          className="p-2 bg-bg-elevated text-text-secondary rounded-md hover:bg-bg-base transition-colors"
                          aria-label="Edit idea"
                        >
                          <Edit2 className="w-5 h-5" aria-hidden="true" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>Edit idea</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          onClick={copyLink}
                          className="p-2 bg-bg-elevated text-text-secondary rounded-md hover:bg-bg-base transition-colors"
                          aria-label="Copy link to idea"
                        >
                          <Link2 className="w-5 h-5" aria-hidden="true" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>Copy link</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          onClick={handleCreateNote}
                          className="p-2 bg-bg-elevated text-text-secondary rounded-md hover:bg-bg-base transition-colors"
                          aria-label="Create linked note"
                        >
                          <FileText className="w-5 h-5" aria-hidden="true" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>Create linked note</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          onClick={() => void handleToggleArchive()}
                          disabled={archiving}
                          className="p-2 bg-bg-elevated text-text-secondary rounded-md hover:bg-bg-base transition-colors disabled:opacity-60"
                          aria-label={isIdeaArchived(idea) ? "Restore idea from archive" : "Archive idea"}
                        >
                          {isIdeaArchived(idea) ? (
                            <ArchiveRestore className="w-5 h-5" aria-hidden="true" />
                          ) : (
                            <Archive className="w-5 h-5" aria-hidden="true" />
                          )}
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>
                        {isIdeaArchived(idea) ? "Restore from archive" : "Archive idea"}
                      </TooltipContent>
                    </Tooltip>
                    {onDelete && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            onClick={handleDeleteClick}
                            className="p-2 bg-bg-elevated text-destructive rounded-md hover:bg-destructive-bg transition-colors"
                            aria-label="Delete idea"
                          >
                            <Trash className="w-5 h-5" aria-hidden="true" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>Delete idea</TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="mb-4"><PinOffline kind="idea" record={idea} /></div>

            {/* Stage Selector */}
            <div className="space-y-2">
              <label
                htmlFor={stageSelectId}
                className="block text-sm font-medium text-text-secondary"
              >
                Development Stage
              </label>
              {isEditing ? (
                <select
                  id={stageSelectId}
                  value={editedStage}
                  onChange={(e) => setEditedStage(e.target.value as IdeaStage)}
                  className={cn(
                    "px-4 py-2 rounded-md border text-sm font-medium focus:outline-hidden focus:ring-2 focus:ring-focus",
                    editedStageDef.selectClassName,
                  )}
                >
                  <option value="Seed">🌱 Seed</option>
                  <option value="Developing">🌿 Developing</option>
                  <option value="Supported">🌳 Supported</option>
                  <option value="Mature">🏆 Mature</option>
                </select>
              ) : (
                <div>
                  <Badge variant={currentStageDef.badgeVariant}>
                    {idea.stage === "Seed" && "🌱"}
                    {idea.stage === "Developing" && "🌿"}
                    {idea.stage === "Supported" && "🌳"}
                    {idea.stage === "Mature" && "🏆"}
                    <span className="ml-2">{idea.stage}</span>
                  </Badge>
                  <p className="text-sm text-text-tertiary mt-2">
                    {getStageDescription(idea.stage)}
                  </p>
                </div>
              )}
              {saveError && isEditing && (
                <p className="text-sm text-destructive">{saveError}</p>
              )}
              {isIdeaArchived(idea) && (
                <p
                  role="status"
                  className="rounded-control border border-border-subtle bg-bg-elevated p-3 text-small text-text-secondary"
                >
                  {`Archived on ${new Date(idea.archived_at as string).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}. It will return to ${idea.stage} when restored.`}
                </p>
              )}
              <IdeaPriorityRatings
                idea={idea}
                onChange={(updates) => void updateIdea(idea.id, updates, idea.stage)}
              />
            </div>
          </div>

          {researchKey === researchScope && (
            <Suspense fallback={<p role="status" className="p-4 sm:p-6 text-small text-text-secondary">Loading research tools…</p>}>
              <DeepResearchPanel
                key={researchScope}
                idea={idea}
                editing={isEditing}
                onSave={(text) => appendResearch(idea.id, text)}
                onClose={() => {
                  setResearchKey(null);
                  researchTrigger.current?.focus();
                }}
              />
            </Suspense>
          )}

          {/* Description */}
          <div className="p-4 sm:p-6 border-b border-border-subtle">
            <h2 className="text-lg font-semibold text-text-primary mb-3">
              Description
            </h2>
            {isEditing ? (
              <>
                <textarea
                  value={editedDescription}
                  onChange={(e) => setEditedDescription(e.target.value)}
                  rows={8}
                  className="w-full px-4 py-3 bg-bg-base border border-border-subtle rounded-md text-body text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus resize-none"
                  placeholder="Describe your idea in detail..."
                  aria-label="Idea description"
                  aria-describedby="edit-idea-description-limit"
                  aria-invalid={editedDescription.trim().length > IDEA_DESCRIPTION_MAX_LENGTH}
                />
                <IdeaFieldLimit
                  id="edit-idea-description-limit"
                  value={editedDescription}
                  max={IDEA_DESCRIPTION_MAX_LENGTH}
                />
              </>
            ) : (
              <div className="prose prose-sm max-w-none dark:prose-invert">
                {idea.description ? (
                  <IdeaDescription markdown={idea.description} />
                ) : (
                  <p className="text-body text-text-tertiary italic">
                    No description yet. Click edit to add one.
                  </p>
                )}
              </div>
            )}
            {!isEditing && researchProvenance.length > 0 && (
              <ul
                aria-label="Deep research provenance"
                className="mt-3 space-y-1 text-caption text-text-tertiary"
              >
                {researchProvenance.map((entry, i) => (
                  <li key={i} data-provenance={entry.kind}>
                    Deep research {i + 1}: {entry.label}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Evaluation criteria */}
          <div className="p-4 sm:p-6 border-b border-border-subtle space-y-4">
            <h2 className="text-lg font-semibold text-text-primary">
              Evaluation criteria
            </h2>
            {isEditing ? (
              <>
                <div>
                  <label
                    htmlFor={`idea-success-${idea.id}`}
                    className="mb-1 block text-sm font-medium text-text-secondary"
                  >
                    Success criterion
                  </label>
                  <textarea
                    id={`idea-success-${idea.id}`}
                    value={editedSuccess}
                    onChange={(e) => setEditedSuccess(e.target.value)}
                    rows={3}
                    maxLength={IDEA_CRITERIA_MAX_LENGTH}
                    className="w-full px-4 py-3 bg-bg-base border border-border-subtle rounded-md text-body text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus resize-none"
                    placeholder="What measurable result would confirm this idea?"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`idea-falsification-${idea.id}`}
                    className="mb-1 block text-sm font-medium text-text-secondary"
                  >
                    Falsification criterion
                  </label>
                  <textarea
                    id={`idea-falsification-${idea.id}`}
                    value={editedFalsification}
                    onChange={(e) => setEditedFalsification(e.target.value)}
                    rows={3}
                    maxLength={IDEA_CRITERIA_MAX_LENGTH}
                    className="w-full px-4 py-3 bg-bg-base border border-border-subtle rounded-md text-body text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus resize-none"
                    placeholder="What result would show this idea is wrong?"
                  />
                </div>
              </>
            ) : (
              <dl className="space-y-3">
                <div>
                  <dt className="text-sm font-medium text-text-tertiary">
                    Success criterion
                  </dt>
                  <dd
                    className={cn(
                      "whitespace-pre-wrap text-body",
                      idea.success_criteria
                        ? "text-text-secondary"
                        : "italic text-text-tertiary",
                    )}
                  >
                    {idea.success_criteria || "Not defined yet."}
                  </dd>
                </div>
                <div>
                  <dt className="text-sm font-medium text-text-tertiary">
                    Falsification criterion
                  </dt>
                  <dd
                    className={cn(
                      "whitespace-pre-wrap text-body",
                      idea.falsification_criteria
                        ? "text-text-secondary"
                        : "italic text-text-tertiary",
                    )}
                  >
                    {idea.falsification_criteria || "Not defined yet."}
                  </dd>
                </div>
              </dl>
            )}
          </div>

          <div className="p-4 sm:p-6 border-b border-border-subtle">
            <IdeaEvidenceSection idea={idea} onUpdate={onUpdate} />
          </div>

          <div className="p-4 sm:p-6 border-b border-border-subtle">
            <TopicSelector entityId={idea.id} entityType="idea" />
          </div>

          {/* Metadata */}
          <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-text-tertiary">
                <Calendar className="w-4 h-4" />
                <span className="text-sm font-medium">Created</span>
              </div>
              <p className="text-text-primary">
                {new Date(idea.created_at).toLocaleDateString("en-US", {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })}
              </p>
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-2 text-text-tertiary">
                <TrendingUp className="w-4 h-4" />
                <span className="text-sm font-medium">Last Updated</span>
              </div>
              <p className="text-text-primary">
                {new Date(idea.updated_at).toLocaleDateString("en-US", {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })}
              </p>
            </div>

            <div className="col-span-full space-y-1">
              <div className="flex items-center gap-2 text-text-tertiary">
                <CalendarClock className="w-4 h-4" aria-hidden="true" />
                {isEditing ? (
                  <label
                    htmlFor={`idea-review-date-${idea.id}`}
                    className="text-sm font-medium"
                  >
                    Next review date
                  </label>
                ) : (
                  <span className="text-sm font-medium">Next review date</span>
                )}
              </div>
              {isEditing ? (
                <div className="flex items-center gap-2">
                  <input
                    id={`idea-review-date-${idea.id}`}
                    type="date"
                    value={editedReviewDate}
                    onChange={(e) => setEditedReviewDate(e.target.value)}
                    className="rounded-md border border-border-subtle bg-bg-base px-3 py-2 text-sm text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus"
                  />
                  {editedReviewDate && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setEditedReviewDate("")}
                    >
                      Clear review date
                    </Button>
                  )}
                </div>
              ) : (
                <p className="text-text-primary">
                  {idea.next_review_date
                    ? formatReviewDate(idea.next_review_date)
                    : "Not scheduled"}
                </p>
              )}
            </div>
          </div>

          <div className="p-4 sm:p-6 border-t border-border-subtle">
            <IdeaActivitySection idea={idea} />
          </div>
        </div>

        {/* Tips Card */}
        <div className="mt-6 p-4 bg-info-bg border border-info/20 rounded-lg">
          <h3 className="text-sm font-semibold text-info mb-2">
            💡 Tip: Develop Your Idea
          </h3>
          <p className="text-sm text-text-secondary">
            Progress your idea through stages as you gather evidence and develop
            it further. Link related papers and notes to build a strong
            foundation for your research.
          </p>
        </div>
      </div>

      <IdeaStageReviewDialog
        move={
          reviewingStage?.updates.stage
            ? { idea, nextStage: reviewingStage.updates.stage }
            : null
        }
        busy={saving}
        onCancel={() => setReviewingStage(null)}
        onConfirm={(reason) => {
          const pending = reviewingStage;
          setReviewingStage(null);
          if (pending) {
            void commitSave({
              ...pending.updates,
              ...(reason ? { stage_change_reason: reason } : {}),
            });
          }
        }}
      />

      <ConfirmDialog
        isOpen={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirm={() => void handleConfirmDelete()}
        title="Delete idea"
        message={`Are you sure you want to delete "${idea.title}"? You can undo for a short time after deleting.`}
        confirmText="Delete"
        cancelText="Cancel"
        isLoading={deleting}
      />
    </>
  );
}
