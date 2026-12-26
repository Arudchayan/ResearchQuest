import { useDialogFocusReturn } from "../../hooks/useDialogFocusReturn";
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
import type { CrossrefPaper, Paper, ReadingStatus } from "../../types/database";
import { toast } from "sonner";
import { isValidUrl } from "../../utils/security";
import { useAppStore } from "../../store/appStore";
import {
  checkPaperIdentifierEdit,
  type PaperIdentifierErrors,
} from "../../utils/paperIdentifierEdit";
import { PaperIdentifierFields } from "./PaperIdentifierFields";
import { TopicReturn } from "../topics/TopicReturn";
import { TopicSelector } from "../topics/TopicSelector";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { CitationDialog } from "../papers/CitationDialog";
import { PaperBibliographicDetails } from "../papers/PaperBibliographicDetails";
import { PaperRefreshButton } from "../papers/PaperRefreshButton";
import { Tooltip, TooltipTrigger, TooltipContent } from "../ui/tooltip";
import { usePaperLinkedNote } from "../../hooks/usePaperLinkedNote";
import type { usePapers } from "../../hooks/usePapers";
import { isHeldBack } from "../../lib/rowSaves";
import { useUnsavedForm } from "../../lib/unsavedText";
import {
  convertPapersToMarkdown,
  convertPapersToCSV,
  convertPapersToJSON,
  convertPapersToBibTeX,
  downloadFile,
} from "../../utils/export";
import { logger } from "../../utils/logger";
import { parseManualAuthors } from "../../utils/paperUtils";
import { displayAuthors } from "../../utils/authorName";
import { PinOffline } from "../offline/OfflinePins";
import { PaperExtraFields, type PaperExtraDraft } from "../papers/PaperExtraFields";
import { ReadingPosition } from "../papers/ReadingPosition";
import {
  accessLinksText,
  captureSource,
  cleanAccessLinks,
  cleanLocator,
  parseAccessLinks,
  positionPercent,
} from "../../utils/paperFields";

const joinAuthors = (authors: string[]) => authors.join("; ");

const extraDraft = (paper: Paper): PaperExtraDraft => ({
  volume: paper.volume ?? "",
  issue: paper.issue ?? "",
  pages: paper.pages ?? "",
  links: accessLinksText(paper.access_links),
});

interface PaperDetailViewProps {
  paper: Paper;
  onUpdate: ReturnType<typeof usePapers>["updatePaper"];
  onDelete?: (paperId: string) => Promise<boolean>;
  /** Looks a DOI up at the provider; enables "Refresh from DOI" when given. */
  onLookupDoi?: (doi: string) => Promise<CrossrefPaper | null>;
}

export function PaperDetailView({
  paper,
  onUpdate,
  onDelete,
  onLookupDoi,
}: PaperDetailViewProps) {
  const [isEditing, setIsEditing] = useState(false);
  const editGeneration = useRef(0);
  const [editedTitle, setEditedTitle] = useState(paper.title);
  const [editedAuthors, setEditedAuthors] = useState(joinAuthors(paper.authors));
  const [editedAbstract, setEditedAbstract] = useState(paper.abstract || "");
  const [editedStatus, setEditedStatus] = useState(paper.status);
  const [editedDoi, setEditedDoi] = useState(paper.doi ?? "");
  const [editedUrl, setEditedUrl] = useState(paper.source_url ?? "");
  const [identifierErrors, setIdentifierErrors] = useState<PaperIdentifierErrors>({});
  const [editedExtra, setEditedExtra] = useState(() => extraDraft(paper));
  const [linksError, setLinksError] = useState("");
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const citationFocus = useDialogFocusReturn();
  const detailContainerRef = useRef<HTMLDivElement>(null);
  const [showCitation, setShowCitation] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const isMounted = useRef(true);

  const { createPaperLinkedNote, isCreatingLinkedNote } = usePaperLinkedNote(paper);

  useEffect(() => {
    return () => {
      isMounted.current = false;
      editGeneration.current += 1;
    };
  }, []);

  // Values the draft was initialised from; save only sends fields the user
  // actually changed so a concurrent write to another field is never reverted.
  const baselineRef = useRef({
    title: paper.title,
    authors: joinAuthors(paper.authors),
    abstract: paper.abstract || "",
    status: paper.status,
    doi: paper.doi ?? "",
    url: paper.source_url ?? "",
    extra: extraDraft(paper),
  });
  // The stored row at that moment, so a save can tell what changed elsewhere.
  const openedRef = useRef(paper);
  const lastPaperIdRef = useRef(paper.id);

  // Re-sync from the saved paper, but never clobber an in-progress draft
  // (realtime updates for the same paper must not discard edits).
  useEffect(() => {
    const idChanged = lastPaperIdRef.current !== paper.id;
    lastPaperIdRef.current = paper.id;
    if (isEditing && !idChanged) return;
    openedRef.current = paper;
    baselineRef.current = {
      title: paper.title,
      authors: joinAuthors(paper.authors),
      abstract: paper.abstract || "",
      status: paper.status,
      doi: paper.doi ?? "",
      url: paper.source_url ?? "",
      extra: extraDraft(paper),
    };
    setEditedExtra(baselineRef.current.extra);
    setLinksError("");
    setEditedTitle(paper.title);
    setEditedAuthors(joinAuthors(paper.authors));
    setEditedAbstract(paper.abstract || "");
    setEditedStatus(paper.status);
    setEditedDoi(paper.doi ?? "");
    setEditedUrl(paper.source_url ?? "");
    setIdentifierErrors({});
    if (idChanged) {
      editGeneration.current += 1;
      setIsEditing(false);
    }
  }, [
    isEditing,
    paper.id,
    paper.title,
    paper.authors,
    paper.abstract,
    paper.status,
    paper.doi,
    paper.source_url,
    paper.volume,
    paper.issue,
    paper.pages,
    paper.access_links,
  ]);

  const handleSave = async () => {
    const base = baselineRef.current;
    const identifiers = checkPaperIdentifierEdit(
      { id: paper.id, doi: base.doi, source_url: base.url },
      editedDoi,
      editedUrl,
      useAppStore.getState().papers,
    );
    setIdentifierErrors(identifiers.errors);
    const links = parseAccessLinks(editedExtra.links);
    setLinksError(links.error ?? "");
    if (identifiers.errors.doi || identifiers.errors.url || links.error) return;

    const extra: Partial<Paper> = {};
    for (const field of ["volume", "issue", "pages"] as const) {
      if (editedExtra[field] !== base.extra[field]) extra[field] = cleanLocator(editedExtra[field]) ?? null;
    }
    if (editedExtra.links !== base.extra.links) extra.access_links = links.links;

    const updates: Partial<Paper> = {
      ...(editedTitle !== base.title ? { title: editedTitle } : {}),
      ...(editedAuthors !== base.authors
        ? { authors: parseManualAuthors(editedAuthors) }
        : {}),
      ...(editedAbstract !== base.abstract
        ? { abstract: editedAbstract || null }
        : {}),
      ...(editedStatus !== base.status ? { status: editedStatus } : {}),
      ...identifiers.updates,
      ...extra,
    };

    if (Object.keys(updates).length === 0) {
      setIsEditing(false);
      return;
    }
    const generation = ++editGeneration.current;
    const success = await onUpdate(paper.id, updates, {}, openedRef.current);
    // An edit that clashed or has to wait is kept, and the notice above the page says so.
    const held = isHeldBack("papers", paper.id);
    // An old acknowledgment must not dismiss a reopened or newer edit.
    if ((success || held) && generation === editGeneration.current) {
      setIsEditing(false);
      if (!held) toast.success("Paper updated successfully");
    }
  };

  const isDirty = JSON.stringify(baselineRef.current) !== JSON.stringify({
    title: editedTitle, authors: editedAuthors, abstract: editedAbstract, status: editedStatus,
    doi: editedDoi, url: editedUrl, extra: editedExtra,
  });
  useUnsavedForm(isEditing && isDirty ? { label: `paper “${paper.title}”`, save: handleSave } : null);

  const handleCancel = () => {
    editGeneration.current += 1;
    setIdentifierErrors({});
    setLinksError("");
    setIsEditing(false); // the sync effect restores the saved values
  };

  const handleStatusChange = async (status: ReadingStatus) => {
    const success = await onUpdate(paper.id, { status });
    if (isHeldBack("papers", paper.id)) return;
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
  // A recorded position stands in for the status estimate until it is read.
  const position = statusForProgress === "Read" ? null : positionPercent(paper.reading_position);
  const progressPercent =
    position ?? Math.round(((statusIndex + 1) / statusOrder.length) * 100);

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
      <div ref={detailContainerRef} className="p-6 max-w-4xl mx-auto">
        <TopicReturn view="papers" itemId={paper.id} />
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
                    onChange={(e) => setEditedTitle(e.target.value)}
                    maxLength={255}
                    className="flex-1 text-2xl font-bold text-text-primary bg-bg-base border border-border-subtle rounded-md px-4 py-2 focus:outline-hidden focus:ring-2 focus:ring-primary-500"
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
                          className="rounded-control bg-primary-500 p-2 text-bg-base transition-colors hover:bg-primary-600 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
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
                            className="flex items-center gap-2 px-2 py-1.5 text-sm text-text-primary hover:bg-bg-elevated rounded cursor-pointer outline-hidden"
                            onSelect={() => handleExport("markdown")}
                          >
                            <FileText className="w-4 h-4 text-text-secondary" />
                            Markdown
                          </DropdownMenu.Item>
                          <DropdownMenu.Item
                            className="flex items-center gap-2 px-2 py-1.5 text-sm text-text-primary hover:bg-bg-elevated rounded cursor-pointer outline-hidden"
                            onSelect={() => handleExport("bibtex")}
                          >
                            <Quote className="w-4 h-4 text-text-secondary" />
                            BibTeX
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
                          onClick={() => {
                            editGeneration.current += 1;
                            setIsEditing(true);
                          }}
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
                          onClick={(event) => { citationFocus.remember(event.currentTarget); setShowCitation(true); }}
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
                            className="rounded-control bg-bg-elevated p-2 text-destructive transition-colors hover:bg-destructive-bg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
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

            <div className="mb-4"><PinOffline kind="paper" record={paper} /></div>

            {/* Authors */}
            <div className="space-y-2 mb-4">
              <label className="block text-sm font-medium text-text-secondary">
                Authors
              </label>
              {isEditing ? (
                <input
                  type="text"
                  value={editedAuthors}
                  onChange={(e) => setEditedAuthors(e.target.value)}
                  maxLength={1000}
                  className="w-full px-4 py-2 bg-bg-base border border-border-subtle rounded-md text-body text-text-primary focus:outline-hidden focus:ring-2 focus:ring-primary-500"
                  placeholder="Author 1; Author 2"
                  aria-label="Authors"
                />
              ) : (
                <p className="text-lg text-text-secondary">
                  {displayAuthors(paper.authors)}
                </p>
              )}
            </div>

            {isEditing && (
              <PaperIdentifierFields
                doi={editedDoi}
                url={editedUrl}
                errors={identifierErrors}
                onDoiChange={(value) => {
                  setEditedDoi(value);
                  setIdentifierErrors((prev) => ({ ...prev, doi: undefined }));
                }}
                onUrlChange={(value) => {
                  setEditedUrl(value);
                  setIdentifierErrors((prev) => ({ ...prev, url: undefined }));
                }}
              />
            )}

            {isEditing && (
              <PaperExtraFields value={editedExtra} onChange={setEditedExtra} error={linksError} />
            )}

            {/* Status Selector */}
            <div className="space-y-2">
              <label className="block text-sm font-medium text-text-secondary">
                Reading Status
              </label>
              {isEditing ? (
                <select
                  value={editedStatus}
                  onChange={(e) =>
                    setEditedStatus(e.target.value as ReadingStatus)
                  }
                  className={`px-4 py-2 rounded-md border text-sm font-medium ${getStatusColor(editedStatus)} focus:outline-hidden focus:ring-2 focus:ring-primary-500`}
                >
                  <option value="To Read">To Read</option>
                  <option value="Reading">Reading</option>
                  <option value="Read">Read</option>
                </select>
              ) : (
                <div className="flex items-center gap-2 flex-wrap">
                  <select
                    aria-label="Change reading status"
                    className={`rounded-control border px-4 py-2 text-small font-medium transition-colors focus:outline-hidden focus:ring-2 focus:ring-focus ${getStatusColor(paper.status)}`}
                    onChange={(event) => void handleStatusChange(event.target.value as ReadingStatus)}
                    value={paper.status}
                  >
                    <option value="To Read">To Read</option>
                    <option value="Reading">Reading</option>
                    <option value="Read">Read</option>
                  </select>
                  {(paper.status === "Reading" || paper.reading_position) && (
                    <ReadingPosition key={paper.id} paper={paper} onUpdate={onUpdate} />
                  )}
                </div>
              )}
              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between text-caption text-text-tertiary uppercase tracking-wide">
                  <span>{statusCopy[statusForProgress].title}</span>
                  <span>
                    {position !== null && paper.reading_position?.includes(" of ")
                      ? `Page ${paper.reading_position} · `
                      : ""}
                    {progressPercent}% complete
                  </span>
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
                  onChange={(e) => setEditedAbstract(e.target.value)}
                  rows={8}
                  maxLength={10000}
                  className="w-full px-4 py-3 bg-bg-base border border-border-subtle rounded-md text-body text-text-primary focus:outline-hidden focus:ring-2 focus:ring-primary-500 resize-none"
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

              <PaperBibliographicDetails paper={paper} />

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
                  {captureSource(paper.captured_from) && `, ${captureSource(paper.captured_from)}`}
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
                    className="inline-flex items-center gap-2 rounded-control bg-primary-500 px-4 py-2 text-bg-base transition-colors hover:bg-primary-600 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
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
                    className="inline-flex items-center gap-2 rounded-control border border-border-subtle bg-bg-elevated px-4 py-2 text-text-primary transition-colors hover:bg-bg-base focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                  >
                    <ExternalLink className="w-4 h-4" />
                    View Source
                  </a>
                )}
                {cleanAccessLinks(paper.access_links)?.map((link, index) => (
                  <a
                    key={index}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-w-0 items-center gap-2 break-all rounded-control border border-border-subtle bg-bg-elevated px-4 py-2 text-text-primary transition-colors hover:bg-bg-base focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                  >
                    <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {link.label}
                  </a>
                ))}
                <button
                  onClick={(event) => { citationFocus.remember(event.currentTarget); setShowCitation(true); }}
                  className="inline-flex items-center gap-2 rounded-control border border-border-subtle bg-bg-elevated px-4 py-2 text-text-primary transition-colors hover:bg-bg-base focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                >
                  <Quote className="w-4 h-4" aria-hidden="true" />
                  Cite paper
                </button>
                <PaperRefreshButton
                  paper={paper}
                  lookupDoi={onLookupDoi}
                  onUpdate={onUpdate}
                  className="inline-flex items-center gap-2 rounded-control border border-border-subtle bg-bg-elevated px-4 py-2 text-text-primary transition-colors hover:bg-bg-base focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 disabled:opacity-60"
                />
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
        onCloseAutoFocus={(event) => {
          // A rapidly closed parent owns focus return. The nested dialog's
          // delayed cleanup must not fall back to main when the opener is gone.
          if (!detailContainerRef.current?.isConnected) {
            event.preventDefault();
            return;
          }
          citationFocus.restore(event);
        }}
      />
    </>
  );
}
