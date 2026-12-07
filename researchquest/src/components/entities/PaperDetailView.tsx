import { useState, useEffect, useRef } from "react";
import {
  BookOpen,
  Calendar,
  ExternalLink,
  Edit2,
  Save,
  X,
  Link as LinkIcon,
  Sparkles,
  Trash,
  Quote,
  FileText,
  Download,
  Table,
  FileJson,
} from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import type { Paper, ReadingStatus } from "../../types/database";
import { toast } from "sonner";
import { isValidUrl } from "../../utils/security";
import { TopicSelector } from "../topics/TopicSelector";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { CitationDialog } from "../papers/CitationDialog";
import { Tooltip, TooltipTrigger, TooltipContent } from "../ui/tooltip";
import { usePaperLinkedNote } from "../../hooks/usePaperLinkedNote";
import {
  convertPapersToMarkdown,
  convertPapersToCSV,
  convertPapersToJSON,
  convertPapersToBibTeX,
  downloadFile,
} from "../../utils/export";
import { logger } from "../../utils/logger";
import {
  collectPaperUpdates, conflictingPaperFields, editPaperField, keepPaperChanges, paperEditorValues,
  type PaperEditorDraft, type PaperEditorField,
} from "../../utils/paperEditorDraft";

interface PaperDetailViewProps {
  paper: Paper;
  onUpdate: (paperId: string, updates: Partial<Paper>) => Promise<boolean>;
  onDelete?: (paperId: string) => Promise<boolean>;
}

export function PaperDetailView({
  paper,
  onUpdate,
  onDelete,
}: PaperDetailViewProps) {
  const [draft, setDraft] = useState<PaperEditorDraft | null>(null);
  const [saving, setSaving] = useState<PaperEditorDraft | null>(null);
  const [saveError, setSaveError] = useState<PaperEditorDraft | null>(null);
  const inFlight = useRef<PaperEditorDraft | null>(null);
  const activeDraft = draft?.paperId === paper.id ? draft : null;
  const isEditing = activeDraft !== null;
  const saved = paperEditorValues(paper);
  const editedTitle = activeDraft?.changes.title?.value ?? saved.title;
  const editedAuthors = activeDraft?.changes.authors?.value ?? saved.authors;
  const editedAbstract = activeDraft?.changes.abstract?.value ?? saved.abstract;
  const editedStatus = (activeDraft?.changes.status?.value ?? saved.status) as ReadingStatus;
  const conflicts = activeDraft ? conflictingPaperFields(activeDraft, saved) : [];
  const isSaving = activeDraft !== null && saving === activeDraft;
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showCitation, setShowCitation] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const isMounted = useRef(true);

  const { createPaperLinkedNote, isCreatingLinkedNote } = usePaperLinkedNote(paper);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  const changeField = (field: PaperEditorField, value: string) => {
    setDraft((current) => current?.paperId === paper.id ? editPaperField(current, saved, field, value) : current);
  };

  const handleSave = async () => {
    if (!activeDraft || conflicts.length || inFlight.current) return;
    const candidate = activeDraft;
    const updates = collectPaperUpdates(candidate, saved);
    if (!Object.keys(updates).length) {
      setDraft((current) => current === candidate ? null : current);
      return;
    }
    inFlight.current = candidate;
    setSaving(candidate);
    setSaveError(null);
    try {
      if (await onUpdate(candidate.paperId, updates)) {
        if (isMounted.current) {
          setDraft((current) => current === candidate ? null : current);
          toast.success("Paper updated successfully");
        }
      } else if (isMounted.current) setSaveError(candidate);
    } catch (error) {
      logger.error("Paper update failed", error);
      if (isMounted.current) setSaveError(candidate);
    } finally {
      inFlight.current = null;
      if (isMounted.current) setSaving(null);
    }
  };

  const handleCancel = () => {
    if (!isSaving) setDraft(null);
  };

  const handleStatusChange = async (status: ReadingStatus) => {
    const success = await onUpdate(paper.id, { status });
    if (success) {
      toast.success(`Marked paper as ${status}`);
    } else {
      toast.error("Unable to update the paper status");
    }
  };

  const handleDeleteClick = () => {
    setShowDeleteConfirm(true);
  };

  const handleConfirmDelete = async () => {
    if (!onDelete) return;
    setDeleting(true);
    await onDelete(paper.id);

    if (isMounted.current) {
      setDeleting(false);
      setShowDeleteConfirm(false);
    }
  };

  const getStatusColor = (status: ReadingStatus) => {
    switch (status) {
      case "Read":
        return "border-success bg-success-bg text-success";
      case "Reading":
        return "border-primary-500 bg-primary-50 text-primary-500 dark:bg-primary-900/20";
      default:
        return "border-border-moderate bg-bg-elevated text-text-secondary";
    }
  };

  const statusCopy: Record<ReadingStatus, { title: string; helper: string }> = {
    "To Read": {
      title: "Queue it up",
      helper:
        "Skim the abstract and block a quick focus session to unlock your first XP for this paper.",
    },
    Reading: {
      title: "Stay in flow",
      helper:
        "Log highlights or open questions while you read—updating progress keeps Focus Studio in sync.",
    },
    Read: {
      title: "Wrap and reflect",
      helper:
        "Capture a short summary or next action. Marking papers as read awards bonus XP streak credit.",
    },
  };

  const statusOrder: ReadingStatus[] = ["To Read", "Reading", "Read"];
  const statusForProgress = isEditing ? editedStatus : paper.status;
  const statusIndex = Math.max(0, statusOrder.indexOf(statusForProgress));
  const progressPercent = Math.round(
    ((statusIndex + 1) / statusOrder.length) * 100,
  );

  const handleExport = (format: "markdown" | "bibtex" | "csv" | "json") => {
    try {
      let content = "";
      let filename = "";
      // MIME type for the download Blob (same mapping as the PapersView bulk
      // export): never pass the format key itself as the content type.
      let type = "";
      const timestamp = new Date().toISOString().split("T")[0];

      switch (format) {
        case "markdown":
          content = convertPapersToMarkdown([paper]);
          filename = `paper-${paper.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${timestamp}.md`;
          type = "text/markdown";
          break;
        case "bibtex":
          content = convertPapersToBibTeX([paper]);
          filename = `paper-${paper.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${timestamp}.bib`;
          type = "text/plain";
          break;
        case "csv":
          content = convertPapersToCSV([paper]);
          filename = `paper-${paper.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${timestamp}.csv`;
          type = "text/csv";
          break;
        case "json":
          content = convertPapersToJSON([paper]);
          filename = `paper-${paper.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${timestamp}.json`;
          type = "application/json";
          break;
      }

      downloadFile(content, filename, type);
      toast.success(`Exported paper as ${format.toUpperCase()}`);
    } catch (err) {
      logger.error("Export failed", err);
      toast.error(err instanceof Error ? err.message : "Failed to export paper");
    }
  };

  return (
    <>
      <div className="p-6 max-w-4xl mx-auto">
        {activeDraft && conflicts.length > 0 && (
          <div role="alert" className="mb-3 rounded-control border border-warning bg-warning-bg p-3 text-small">
            The saved {conflicts.join(", ")} changed while you were editing.
            <button type="button" className="ml-2 font-semibold underline" onClick={() => setDraft(keepPaperChanges(activeDraft, saved))}>
              Keep my edits
            </button>
          </div>
        )}
        {activeDraft && saveError === activeDraft && (
          <p role="alert" className="mb-3 text-small text-destructive">Could not save the paper. Your edits are still here.</p>
        )}
        <div className="bg-bg-surface rounded-lg border border-border-subtle shadow-sm">
          {/* Header */}
          <div className="p-6 border-b border-border-subtle">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div className="flex items-center gap-3 flex-1">
                <div className="p-3 bg-bg-elevated rounded-lg">
                  <BookOpen className="w-6 h-6 text-primary-500" />
                </div>
                {isEditing ? (
                  <input
                    type="text"
                    value={editedTitle}
                    disabled={isSaving}
                    onChange={(e) => changeField("title", e.target.value)}
                    maxLength={255}
                    className="flex-1 text-2xl font-bold text-text-primary bg-bg-base border border-border-subtle rounded-md px-4 py-2 focus:outline-none focus:ring-2 focus:ring-primary-500"
                    placeholder="Paper title..."
                    aria-label="Paper title"
                  />
                ) : (
                  <h1 className="text-2xl font-bold text-text-primary">
                    {paper.title}
                  </h1>
                )}
              </div>

              <div className="flex items-center gap-2">
                {isEditing ? (
                  <>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          onClick={handleSave}
                          disabled={isSaving || conflicts.length > 0}
                          className="rounded-control bg-primary-500 p-2 text-bg-base transition-colors hover:bg-primary-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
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
                          disabled={isSaving}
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
                  <div className="flex items-center gap-2">
                    <DropdownMenu.Root>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <DropdownMenu.Trigger asChild>
                            <button
                              className="p-2 bg-bg-elevated text-text-secondary rounded-md hover:bg-bg-base transition-colors"
                              aria-label="Export paper"
                            >
                              <Download className="w-5 h-5" aria-hidden="true" />
                            </button>
                          </DropdownMenu.Trigger>
                        </TooltipTrigger>
                        <TooltipContent>Export paper</TooltipContent>
                      </Tooltip>
                      <DropdownMenu.Portal>
                        <DropdownMenu.Content
                          className="min-w-[160px] bg-bg-surface border border-border-subtle rounded-md shadow-md p-1 z-50 animate-in fade-in zoom-in-95"
                          align="end"
                        >
                          <DropdownMenu.Item
                            className="flex items-center gap-2 px-2 py-1.5 text-sm text-text-primary hover:bg-bg-elevated rounded cursor-pointer outline-none"
                            onSelect={() => handleExport("markdown")}
                          >
                            <FileText className="w-4 h-4 text-text-secondary" />
                            Markdown
                          </DropdownMenu.Item>
                          <DropdownMenu.Item
                            className="flex items-center gap-2 px-2 py-1.5 text-sm text-text-primary hover:bg-bg-elevated rounded cursor-pointer outline-none"
                            onSelect={() => handleExport("bibtex")}
                          >
                            <Quote className="w-4 h-4 text-text-secondary" />
                            BibTeX
                          </DropdownMenu.Item>
                          <DropdownMenu.Item
                            className="flex items-center gap-2 px-2 py-1.5 text-sm text-text-primary hover:bg-bg-elevated rounded cursor-pointer outline-none"
                            onSelect={() => handleExport("csv")}
                          >
                            <Table className="w-4 h-4 text-text-secondary" />
                            CSV
                          </DropdownMenu.Item>
                          <DropdownMenu.Item
                            className="flex items-center gap-2 px-2 py-1.5 text-sm text-text-primary hover:bg-bg-elevated rounded cursor-pointer outline-none"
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
                          onClick={() => setDraft({ paperId: paper.id, changes: {} })}
                          className="p-2 bg-bg-elevated text-text-secondary rounded-md hover:bg-bg-base transition-colors"
                          aria-label="Edit paper"
                        >
                          <Edit2 className="w-5 h-5" aria-hidden="true" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>Edit paper</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          onClick={createPaperLinkedNote}
                          disabled={isCreatingLinkedNote}
                          className="p-2 bg-bg-elevated text-text-secondary rounded-md hover:bg-bg-base transition-colors disabled:opacity-50"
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
                          onClick={() => setShowCitation(true)}
                          className="p-2 bg-bg-elevated text-text-secondary rounded-md hover:bg-bg-base transition-colors"
                          aria-label="Cite paper"
                        >
                          <Quote className="w-5 h-5" aria-hidden="true" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>Cite paper</TooltipContent>
                    </Tooltip>
                    {onDelete && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            onClick={handleDeleteClick}
                            className="rounded-control bg-bg-elevated p-2 text-destructive transition-colors hover:bg-destructive-bg focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                            aria-label="Delete paper"
                          >
                            <Trash className="w-5 h-5" aria-hidden="true" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>Delete paper</TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Authors */}
            <div className="space-y-2 mb-4">
              <label className="block text-sm font-medium text-text-secondary">
                Authors
              </label>
              {isEditing ? (
                <input
                  type="text"
                  value={editedAuthors}
                    disabled={isSaving}
                  onChange={(e) => changeField("authors", e.target.value)}
                  maxLength={1000}
                  className="w-full px-4 py-2 bg-bg-base border border-border-subtle rounded-md text-body text-text-primary focus:outline-none focus:ring-2 focus:ring-primary-500"
                  placeholder="Author 1, Author 2, et al."
                  aria-label="Authors"
                />
              ) : (
                <p className="text-lg text-text-secondary">
                  {paper.authors.join(", ")}
                </p>
              )}
            </div>

            {/* Status Selector */}
            <div className="space-y-2">
              <label className="block text-sm font-medium text-text-secondary">
                Reading Status
              </label>
              {isEditing ? (
                <select
                  value={editedStatus}
                    disabled={isSaving}
                  onChange={(e) =>
                    changeField("status", e.target.value)
                  }
                  className={`px-4 py-2 rounded-md border text-sm font-medium ${getStatusColor(editedStatus)} focus:outline-none focus:ring-2 focus:ring-primary-500`}
                >
                  <option value="To Read">To Read</option>
                  <option value="Reading">Reading</option>
                  <option value="Read">Read</option>
                </select>
              ) : (
                <div className="flex items-center gap-2 flex-wrap">
                  <select
                    aria-label="Change reading status"
                    className={`rounded-control border px-4 py-2 text-small font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-focus ${getStatusColor(paper.status)}`}
                    onChange={(event) => void handleStatusChange(event.target.value as ReadingStatus)}
                    value={paper.status}
                  >
                    <option value="To Read">To Read</option>
                    <option value="Reading">Reading</option>
                    <option value="Read">Read</option>
                  </select>
                </div>
              )}
              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between text-caption text-text-tertiary uppercase tracking-wide">
                  <span>{statusCopy[statusForProgress].title}</span>
                  <span>{progressPercent}% complete</span>
                </div>
                <div className="h-2 bg-bg-base rounded-full overflow-hidden">
                  <div
                    className="h-full w-full origin-left bg-primary-500 transition-transform"
                    style={{ transform: `scaleX(${progressPercent / 100})` }}
                    aria-hidden
                  />
                </div>
                <p className="text-sm text-text-secondary leading-relaxed">
                  {statusCopy[statusForProgress].helper}
                </p>
                <div className="flex items-start gap-3 rounded-lg border border-border-subtle bg-bg-elevated/60 p-3">
                  <Sparkles className="w-4 h-4 text-primary-500 mt-0.5" />
                  <p className="text-sm text-text-secondary leading-relaxed">
                    Updating statuses, linking topics, or finishing summaries
                    all grant XP. Every change is reflected instantly in Focus
                    Studio so you can track your research momentum.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Abstract */}
          {(paper.abstract || isEditing) && (
            <div className="p-6 border-b border-border-subtle">
              <h2 className="text-lg font-semibold text-text-primary mb-3">
                Abstract
              </h2>
              {isEditing ? (
                <textarea
                  value={editedAbstract}
                    disabled={isSaving}
                  onChange={(e) => changeField("abstract", e.target.value)}
                  rows={8}
                  maxLength={10000}
                  className="w-full px-4 py-3 bg-bg-base border border-border-subtle rounded-md text-body text-text-primary focus:outline-none focus:ring-2 focus:ring-primary-500 resize-none"
                  placeholder="Enter or paste the paper's abstract..."
                />
              ) : (
                <div className="prose prose-sm max-w-none dark:prose-invert">
                  <p className="text-body text-text-secondary leading-relaxed whitespace-pre-wrap">
                    {paper.abstract}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Metadata & Links */}
          <div className="p-6 space-y-4">
            <TopicSelector entityId={paper.id} entityType="paper" />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {paper.publication_date && (
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-text-tertiary">
                    <Calendar className="w-4 h-4" />
                    <span className="text-sm font-medium">
                      Publication Date
                    </span>
                  </div>
                  <p className="text-text-primary">{paper.publication_date}</p>
                </div>
              )}

              <div className="space-y-1">
                <div className="flex items-center gap-2 text-text-tertiary">
                  <Calendar className="w-4 h-4" />
                  <span className="text-sm font-medium">Added to Library</span>
                </div>
                <p className="text-text-primary">
                  {new Date(paper.created_at).toLocaleDateString("en-US", {
                    year: "numeric",
                    month: "long",
                    day: "numeric",
                  })}
                </p>
              </div>
            </div>

            {/* External Links */}
            <div className="pt-4 border-t border-border-subtle">
              <div className="flex flex-wrap gap-3">
                {paper.doi && (
                  <a
                    href={`https://doi.org/${paper.doi}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-control bg-primary-500 px-4 py-2 text-bg-base transition-colors hover:bg-primary-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                  >
                    <LinkIcon className="w-4 h-4" />
                    View DOI
                  </a>
                )}
                {paper.source_url && isValidUrl(paper.source_url) && (
                  <a
                    href={paper.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-control border border-border-subtle bg-bg-elevated px-4 py-2 text-text-primary transition-colors hover:bg-bg-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                  >
                    <ExternalLink className="w-4 h-4" />
                    View Source
                  </a>
                )}
                <button
                  onClick={() => setShowCitation(true)}
                  className="inline-flex items-center gap-2 rounded-control border border-border-subtle bg-bg-elevated px-4 py-2 text-text-primary transition-colors hover:bg-bg-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                >
                  <Quote className="w-4 h-4" aria-hidden="true" />
                  Cite paper
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Tips Card */}
        <div className="mt-6 rounded-surface border border-border-subtle bg-primary-50 p-4 dark:bg-primary-900/20">
          <h3 className="mb-2 text-small font-semibold text-text-primary">
            Reading rhythm
          </h3>
          <p className="text-small text-text-secondary">
            Update the reading status as you progress through the paper. This
            helps track your research progress and earns you XP!
          </p>
        </div>
      </div>

      <ConfirmDialog
        isOpen={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirm={() => void handleConfirmDelete()}
        title="Delete paper"
        message={`Are you sure you want to delete "${paper.title}"? You can undo for a short time after deleting.`}
        confirmText="Delete"
        cancelText="Cancel"
        isLoading={deleting}
      />

      <CitationDialog
        paper={paper}
        isOpen={showCitation}
        onOpenChange={setShowCitation}
      />
    </>
  );
}
