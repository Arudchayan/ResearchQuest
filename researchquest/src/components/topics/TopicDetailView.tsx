import { ConfirmDialog, useConfirmDialog } from "../ui/ConfirmDialog";
import { logger } from "../../utils/logger";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { isDemoMode, supabase } from "../../lib/supabase";
import { useAppStore } from "../../store/appStore";
import { useShallow } from "zustand/react/shallow";
import { navigateToView } from "../../lib/softNavigation";
import { pathFromTopic, topicPlaces } from "../../lib/paperTopicOrigin";
import { useTopics } from "../../hooks/useTopics";
import { useTopicConnectedWork } from "../../hooks/useTopicConnectedWork";
import {
  CONNECTED_KINDS,
  KIND_CONFIG,
  connectedItemTitle,
  fetchLinkPage,
  type ConnectedItem,
  type ConnectedKind,
} from "../../lib/topicConnectedWork";
import type {
  TopicWithCounts,
  Note,
  Paper,
  Idea,
  TopicQuest,
} from "../../types/database";
import { Badge, type BadgeVariant } from "../ui/Badge";
import { formatDueDate } from "../../utils/time";
import {
  Pencil,
  Save,
  XCircle,
  FileText,
  Trash2,
  Download,
  Table,
  FileJson,
} from "lucide-react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  convertTopicsToMarkdown,
  convertTopicsToCSV,
  convertTopicsToJSON,
  downloadFile,
} from "../../utils/export";
import { Skeleton } from "../ui/Skeleton";
import { TopicBriefDialog } from "./TopicBriefDialog";
import { ConnectedWork } from "./ConnectedWork";
import {
  TOPIC_KIND_LABELS,
  TOPIC_KINDS,
  topicKindOf,
  useTopicKindStore,
  type TopicKind,
} from "../../store/topicKindStore";
import { AddExistingDialog } from "./AddExistingDialog";
import { ClaimEvidenceMatrix } from "./ClaimEvidenceMatrix";
import { OnboardingGuide } from "../layout/OnboardingGuide";
import {
  DEMO_FIRST_RUN_TOPIC_ID,
  markDemoWorkspaceEntered,
} from "../../lib/demoData";

interface TopicDetailViewProps {
  topic: TopicWithCounts;
  onUpdate: (
    topicId: string,
    updates: { name?: string; description?: string; kind?: TopicKind },
  ) => Promise<boolean>;
  onDelete: (topicId: string) => Promise<boolean>;
}

export function TopicDetailView({
  topic,
  onUpdate,
  onDelete,
}: TopicDetailViewProps) {
  // ⚡ OPTIMIZATION: Use useShallow with an object selector to prevent TopicDetailView from unnecessarily re-rendering on unrelated state changes in the global appStore.
  const { setSelectedNote, setSelectedPaper, setSelectedIdea } =
    useAppStore(
      useShallow((state) => ({
        setSelectedNote: state.setSelectedNote,
        setSelectedPaper: state.setSelectedPaper,
        setSelectedIdea: state.setSelectedIdea,
      })),
    );
  const [name, setName] = useState(topic.name);
  const [description, setDescription] = useState(topic.description || "");
  const localKinds = useTopicKindStore((state) => state.kinds);
  const savedKind = topicKindOf(topic, localKinds);
  // Null until the user picks one, so an untouched kind follows the saved value.
  const [draftKind, setDraftKind] = useState<TopicKind | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  // The saved values the current draft started from; a field is dirty when the
  // draft differs from it.
  const [base, setBase] = useState({
    id: topic.id,
    name: topic.name,
    description: topic.description || "",
  });
  const [remote, setRemote] = useState<{ name?: string; description?: string }>({});
  const { confirm: confirmDialog, isOpen, config } = useConfirmDialog();
  const [userId, setUserId] = useState<string | null>(null);
  const [addKind, setAddKind] = useState<{ scope: string; kind: ConnectedKind } | null>(null);
  const [matrixOpen, setMatrixOpen] = useState<string | null>(null);
  const [briefScope, setBriefScope] = useState<string | null>(null);
  const exportTrigger = useRef<HTMLButtonElement>(null);
  const briefAfterMenu = useRef<string | null>(null);
  const scope = JSON.stringify([userId, topic.id]);
  const briefOpen = briefScope === scope;

  const {
    quests,
    questsLoading,
    refreshQuests,
    advanceQuest,
    attachTopicToEntity,
    detachTopicFromEntity,
  } = useTopics(userId ?? undefined, { owner: false });

  const recordedCounts = useMemo(
    () => ({ notes: topic.note_count, papers: topic.paper_count, ideas: topic.idea_count }),
    [topic.idea_count, topic.note_count, topic.paper_count],
  );
  const connected = useTopicConnectedWork({
    topicId: topic.id,
    userId,
    counts: recordedCounts,
  });
  const { loadAll, reload } = connected;
  const notesState = connected.state.notes;
  const papersState = connected.state.papers;
  const matrixIsOpen = matrixOpen === scope;

  /** True until every row of a category is loaded (or loading failed). */
  const incomplete = (category: typeof notesState) =>
    category.status === "loading" ||
    category.loadingMore ||
    (category.status === "ready" && !category.moreError && category.items.length < category.total);
  const failedLoad = (category: typeof notesState) =>
    category.status === "error" || Boolean(category.moreError);
  const wantsAllPapers = briefOpen || matrixIsOpen;
  const wantsAllNotes = briefOpen;
  const needAllPapers = wantsAllPapers && papersState.status === "ready" && !papersState.loadingMore && !papersState.moreError && papersState.items.length < papersState.total;
  const needAllNotes = wantsAllNotes && notesState.status === "ready" && !notesState.loadingMore && !notesState.moreError && notesState.items.length < notesState.total;

  // The brief and claim matrix need every linked row, so page in the rest on demand.
  useEffect(() => {
    if (needAllPapers) void loadAll("papers");
  }, [loadAll, needAllPapers]);
  useEffect(() => {
    if (needAllNotes) void loadAll("notes");
  }, [loadAll, needAllNotes]);

  const topicQuests = useMemo(
    () => quests.filter((quest) => quest.topic_id === topic.id),
    [quests, topic.id],
  );

  const questStatusVariant: Record<TopicQuest["status"], BadgeVariant> = {
    active: "neutral",
    completed: "success",
    expired: "warning",
  };

  // Returning from a record opened here: reopen the expanded lists, then
  // scroll back once their rows are on screen.
  const root = useRef<HTMLDivElement>(null);
  const expanded = useRef<Partial<Record<ConnectedKind, boolean>>>({});
  const [place, setPlace] = useState(() => topicPlaces.get(topic.id));
  useEffect(() => {
    topicPlaces.delete(topic.id);
  }, [topic.id]);
  const { loadMore } = connected;
  useEffect(() => {
    if (!place) return;
    let waiting = questsLoading;
    for (const kind of CONNECTED_KINDS) {
      const category = connected.state[kind];
      if (category.status === "loading" || category.loadingMore) waiting = true;
      else if (category.status === "ready" && !category.moreError &&
        category.items.length < Math.min(place.expanded[kind] ?? 0, category.total)) {
        waiting = true;
        void loadMore(kind);
      }
    }
    if (waiting) return;
    const panel = root.current?.parentElement;
    if (panel) panel.scrollTop = place.top;
    setPlace(undefined);
  }, [connected.state, loadMore, place, questsLoading]);

  const rememberPlace = useCallback(() => {
    const counts: Partial<Record<ConnectedKind, number>> = {};
    for (const kind of CONNECTED_KINDS) {
      if (expanded.current[kind]) counts[kind] = connected.state[kind].items.length;
    }
    topicPlaces.set(topic.id, { top: root.current?.parentElement?.scrollTop ?? 0, expanded: counts });
  }, [connected.state, topic.id]);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setUserId(data.user?.id ?? null);
    });
  }, []);

  useEffect(() => {
    const savedDescription = topic.description || "";
    if (base.id !== topic.id) {
      setName(topic.name);
      setDescription(savedDescription);
      setIsEditing(false);
      setRemote({});
      setDraftKind(null);
      setBase({ id: topic.id, name: topic.name, description: savedDescription });
      return;
    }
    if (base.name === topic.name && base.description === savedDescription) return;
    // Saved metadata changed for the same topic: adopt it for untouched fields
    // and keep whatever the user is still typing.
    if (name !== base.name && topic.name !== base.name) {
      setRemote((previous) => ({ ...previous, name: topic.name }));
    }
    if (description !== base.description && savedDescription !== base.description) {
      setRemote((previous) => ({ ...previous, description: savedDescription }));
    }
    setName((draft) => (draft === base.name ? topic.name : draft));
    setDescription((draft) => (draft === base.description ? savedDescription : draft));
    setBase({ id: topic.id, name: topic.name, description: savedDescription });
  }, [base, description, name, topic.id, topic.name, topic.description]);

  useEffect(() => { setBriefScope(null); setAddKind(null); setMatrixOpen(null); }, [scope]);

  /** Keep the first-run guidance with the starter sample. */
  const isFirstRunTopic =
    isDemoMode && topic.id === DEMO_FIRST_RUN_TOPIC_ID;

  const handleSave = async () => {
    // Send only the fields this draft changed so another session's edit to the
    // other field is not reverted.
    const updates: { name?: string; description?: string; kind?: TopicKind } = {};
    if (draftKind && draftKind !== savedKind) updates.kind = draftKind;
    if (name !== base.name) updates.name = name;
    if (description !== base.description) updates.description = description;
    if (Object.keys(updates).length === 0) {
      setIsEditing(false);
      setRemote({});
      setDraftKind(null);
      return;
    }
    const success = await onUpdate(topic.id, updates);
    if (success) {
      setIsEditing(false);
      setRemote({});
      setDraftKind(null);
      // The stored value is trimmed; keep the draft in step with it.
      setName((draft) => (updates.name !== undefined ? draft.trim() : draft));
      setDescription((draft) => (updates.description !== undefined ? draft.trim() : draft));
    }
  };

  const handleDelete = async () => {
    const shouldDelete = await confirmDialog({
      title: "Delete Topic",
      message: "Delete this topic? This will remove its links to notes, papers, and ideas.",
      confirmText: "Delete",
      variant: "danger",
    });
    if (!shouldDelete) return;

    const success = await onDelete(topic.id);
    if (success) {
      toast.success("Topic deleted");
    }
  };

  const handleNavigate = useCallback(
    (view: "notes" | "papers" | "ideas", item: Note | Paper | Idea) => {
      rememberPlace();
      if (view === "notes") setSelectedNote(item as Note);
      else if (view === "papers") setSelectedPaper(item as Paper);
      else setSelectedIdea(item as Idea);
      navigateToView(view, pathFromTopic(view, item.id, topic.id));
    },
    [rememberPlace, setSelectedIdea, setSelectedNote, setSelectedPaper, topic.id],
  );

  const handleOpenNote = useCallback(
    (noteId: string) => {
      const loaded = notesState.items.find((note) => note.id === noteId);
      if (loaded) handleNavigate("notes", loaded as Note);
      else {
        rememberPlace();
        navigateToView("notes", pathFromTopic("notes", noteId, topic.id));
      }
    },
    [handleNavigate, notesState.items, rememberPlace, topic.id],
  );

  /** Pins lead the list, so ask for the newest link when the first row is pinned. */
  const handleOpenLatest = useCallback(
    async (kind: ConnectedKind) => {
      const category = connected.state[kind];
      let item = category.items[0];
      if (item && category.meta[item.id]?.pinnedAt) {
        try {
          item = (await fetchLinkPage(kind, topic.id, 0, 1, false)).items[0];
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Unable to open the latest item");
          return;
        }
      }
      if (item) handleNavigate(kind, item);
    },
    [connected.state, handleNavigate, topic.id],
  );

  const handleAttachExisting = useCallback(
    async (kind: ConnectedKind, item: ConnectedItem) => {
      if (!attachTopicToEntity) return false;
      const attached = await attachTopicToEntity(
        topic.id,
        item.id,
        KIND_CONFIG[kind].entityType,
      );
      if (attached) void reload(kind, { quiet: true });
      return attached;
    },
    [attachTopicToEntity, reload, topic.id],
  );

  const handleRemoveFromTopic = useCallback(
    async (kind: ConnectedKind, item: ConnectedItem) => {
      if (!detachTopicFromEntity) return;
      const { entityType } = KIND_CONFIG[kind];
      const title = connectedItemTitle(kind, item);
      const link = connected.state[kind].meta[item.id];
      const confirmed = await confirmDialog({
        title: "Remove from topic",
        message: `Remove “${title}” from ${topic.name}? This only removes the link. The ${entityType} stays in your library and in any other topics, and you can add it back with Add existing.`,
        confirmText: "Remove from topic",
        variant: "warning",
      });
      if (!confirmed) return;
      if (!(await detachTopicFromEntity(topic.id, item.id, entityType))) return;
      connected.removeItem(kind, item.id);
      toast.success(`Removed “${title}” from ${topic.name}`, {
        action: {
          label: "Undo",
          onClick: () => {
            void (async () => {
              if (!(await attachTopicToEntity(topic.id, item.id, entityType))) return;
              // Put back what the removed link carried.
              if (link?.role || link?.memo) {
                await connected.setLink(item.id, { role: link.role ?? null, memo: link.memo ?? null });
              }
              if (link?.pinnedAt) await connected.setPin(kind, item.id, link.pinnedAt);
              void reload(kind, { quiet: true });
            })();
          },
        },
      });
    },
    [attachTopicToEntity, confirmDialog, connected, detachTopicFromEntity, reload, topic.id, topic.name],
  );

  const handleExport = (format: "markdown" | "csv" | "json") => {
    try {
      let content = "";
      let filename = "";
      const timestamp = new Date().toISOString().split("T")[0];

      switch (format) {
        case "markdown":
          content = convertTopicsToMarkdown([topic]);
          filename = `topic-${topic.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${timestamp}.md`;
          break;
        case "csv":
          content = convertTopicsToCSV([topic]);
          filename = `topic-${topic.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${timestamp}.csv`;
          break;
        case "json":
          content = convertTopicsToJSON([topic]);
          filename = `topic-${topic.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${timestamp}.json`;
          break;
        default: {
          const _exhaustive: never = format;
          throw new Error(`Unhandled export format: ${_exhaustive}`);
        }
      }

      downloadFile(content, filename, format);
      toast.success(`Exported topic as ${format.toUpperCase()}`);
    } catch (error) {
      logger.error("Export failed", error);
      toast.error(
        error instanceof Error ? error.message : "Failed to export topic",
      );
    }
  };

  return (
    <>
      <ConfirmDialog
        isOpen={isOpen}
        title={config.title || "Confirm Action"}
        message={config.message || "Are you sure?"}
        {...(config.confirmText !== undefined ? { confirmText: config.confirmText } : {})}
        {...(config.cancelText !== undefined ? { cancelText: config.cancelText } : {})}
        {...(config.variant !== undefined ? { variant: config.variant } : {})}
        onConfirm={config.onConfirm ?? (() => {})}
        onClose={config.onClose ?? (() => {})}
      />
      <TopicBriefDialog
        key={scope}
        open={briefOpen}
        onClose={() => setBriefScope(null)}
        returnFocus={exportTrigger}
        topic={topic}
        notes={(notesState.items as Note[]).filter((note) => note.user_id === userId)}
        papers={(papersState.items as Paper[]).filter((paper) => paper.user_id === userId)}
        loading={!userId || incomplete(notesState) || incomplete(papersState)}
        hasError={failedLoad(notesState) || failedLoad(papersState)}
      />
      <div ref={root} className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      {isFirstRunTopic && (
        <section
          aria-label="Getting started with the demo"
          className="rounded-xl border border-border-subtle bg-bg-surface p-4 shadow-sm sm:p-6"
        >
          <p className="mt-1 text-body text-text-secondary">
            Four sample topics — you’re on AI Agents (three papers + a note).
            Focus Studio starts empty. Explore freely — nothing here affects
            real data.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                markDemoWorkspaceEntered();
                navigateToView("dashboard");
              }}
              className="inline-flex items-center gap-2 rounded-control bg-primary-500 px-3 py-2 text-bg-base transition-colors hover:bg-primary-600 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
            >
              Go to full workspace
            </button>
          </div>
          <div className="mt-4">
            <OnboardingGuide storageKey="rq_demo_onboarding_complete" />
          </div>
        </section>
      )}
      <div className="bg-bg-surface border border-border-subtle rounded-xl shadow-sm p-4 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div className="flex-1 space-y-2">
            {isEditing ? (
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={50}
                placeholder="Topic name..."
                aria-label="Topic name"
                className="w-full rounded-control border border-border-subtle bg-bg-base px-3 py-2 text-subtitle font-semibold text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus"
              />
            ) : (
              <h2 className="text-2xl font-bold text-text-primary">
                {topic.name}
              </h2>
            )}
            {isEditing ? (
              <label className="flex items-center gap-2 text-caption text-text-secondary">
                Topic kind
                <select
                  value={draftKind ?? savedKind}
                  onChange={(event) => setDraftKind(event.target.value as TopicKind)}
                  className="rounded-control border border-border-subtle bg-bg-base px-3 py-2 text-small text-text-primary"
                >
                  {TOPIC_KINDS.map((kind) => (
                    <option key={kind} value={kind}>{TOPIC_KIND_LABELS[kind]}</option>
                  ))}
                </select>
              </label>
            ) : (
              <Badge variant="neutral">{TOPIC_KIND_LABELS[savedKind]}</Badge>
            )}
            {isEditing && remote.name !== undefined && remote.name !== name && (
              <p role="status" className="text-caption text-text-secondary">
                The saved name changed elsewhere to “{remote.name}”. Your draft is kept; saving will replace it.
              </p>
            )}
            {isEditing ? (
              <textarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={4}
                maxLength={500}
                className="w-full rounded-control border border-border-subtle bg-bg-base px-3 py-2 text-small text-text-primary focus:outline-hidden focus:ring-2 focus:ring-focus"
                placeholder="Describe what belongs in this topic..."
                aria-label="Topic description"
              />
            ) : (
              <p className="text-body text-text-secondary whitespace-pre-wrap">
                {topic.description ||
                  "Add a description to guide your future self."}
              </p>
            )}
            {isEditing && remote.description !== undefined && remote.description !== description && (
              <p role="status" className="text-caption text-text-secondary">
                The saved description changed elsewhere. Your draft is kept; saving will replace it.
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2 md:w-auto">
            {isEditing ? (
              <div className="flex gap-2">
                <button
                  onClick={handleSave}
                  className="inline-flex items-center gap-2 rounded-control bg-primary-500 px-3 py-2 text-bg-base transition-colors hover:bg-primary-600 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                >
                  <Save className="w-4 h-4" aria-hidden="true" />
                  Save
                </button>
                <button
                  onClick={() => {
                    setIsEditing(false);
                    setRemote({});
                    setDraftKind(null);
                    setName(topic.name);
                    setDescription(topic.description || "");
                  }}
                  className="inline-flex items-center gap-2 rounded-control bg-bg-elevated px-3 py-2 text-text-secondary transition-colors hover:bg-bg-base focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                >
                  <XCircle className="w-4 h-4" aria-hidden="true" />
                  Cancel
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger asChild>
                    <button
                      className="inline-flex items-center gap-2 rounded-control bg-bg-elevated px-3 py-2 text-text-secondary transition-colors hover:bg-bg-base focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                      ref={exportTrigger}
                      title="Export topic"
                      aria-label="Export topic"
                    >
                      <Download className="w-4 h-4" />
                      Export
                    </button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      className="z-dropdown min-w-40 rounded-control border border-border-subtle bg-bg-surface p-1 shadow-md animate-in fade-in zoom-in-95"
                      align="end"
                      onCloseAutoFocus={(event) => {
                        const requestedScope = briefAfterMenu.current;
                        briefAfterMenu.current = null;
                        if (requestedScope !== scope) return;
                        // Do not mount a second focus scope while the menu is still closing.
                        event.preventDefault();
                        setBriefScope(requestedScope);
                      }}
                    >
                      <DropdownMenu.Item
                        className="flex cursor-pointer items-center gap-2 rounded-control px-2 py-1.5 text-small text-text-primary outline-hidden hover:bg-bg-elevated focus-visible:bg-bg-elevated"
                        onSelect={() => handleExport("markdown")}
                      >
                        <FileText className="w-4 h-4 text-text-secondary" />
                        Markdown
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        className="flex cursor-pointer items-center gap-2 rounded-control px-2 py-1.5 text-small text-text-primary outline-hidden hover:bg-bg-elevated focus-visible:bg-bg-elevated"
                        onSelect={() => handleExport("csv")}
                      >
                        <Table className="w-4 h-4 text-text-secondary" />
                        CSV
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        className="flex cursor-pointer items-center gap-2 rounded-control px-2 py-1.5 text-small text-text-primary outline-hidden hover:bg-bg-elevated focus-visible:bg-bg-elevated"
                        onSelect={() => handleExport("json")}
                      >
                        <FileJson className="w-4 h-4 text-text-secondary" />
                        JSON
                      </DropdownMenu.Item>
                      <DropdownMenu.Separator className="my-1 h-px bg-border-subtle" />
                      <DropdownMenu.Item
                        className="flex cursor-pointer items-center gap-2 rounded-control px-2 py-1.5 text-small text-text-primary outline-hidden hover:bg-bg-elevated focus-visible:bg-bg-elevated"
                        onSelect={() => { briefAfterMenu.current = scope; }}
                      >
                        Export topic brief
                      </DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
                <button
                  onClick={() => setIsEditing(true)}
                  className="inline-flex items-center gap-2 rounded-control bg-bg-elevated px-3 py-2 text-text-secondary transition-colors hover:bg-bg-base focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                >
                  <Pencil className="w-4 h-4" />
                  Edit
                </button>
                <button
                  onClick={handleDelete}
                  className="inline-flex items-center gap-2 rounded-control bg-destructive-bg px-3 py-2 text-destructive transition-colors hover:bg-destructive/20 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-3 bg-bg-elevated rounded-lg border border-border-subtle">
            <p className="text-caption text-text-secondary">Created</p>
            <p className="text-small font-semibold text-text-primary">
              {new Date(topic.created_at).toLocaleDateString()}
            </p>
          </div>
          <div className="p-3 bg-bg-elevated rounded-lg border border-border-subtle">
            <p className="text-caption text-text-secondary">Last updated</p>
            <p className="text-small font-semibold text-text-primary">
              {new Date(topic.updated_at).toLocaleString()}
            </p>
          </div>
          <div className="p-3 bg-bg-elevated rounded-lg border border-border-subtle">
            <p className="text-caption text-text-secondary">Total links</p>
            <p className="text-small font-semibold text-text-primary">
              {topic.note_count + topic.paper_count + topic.idea_count}
            </p>
          </div>
        </div>
      </div>

      {userId && (
        <details
          key={scope}
          className="rounded-xl border border-border-subtle bg-bg-surface"
          onToggle={(event) => setMatrixOpen(event.currentTarget.open ? scope : null)}
        >
          <summary className="cursor-pointer p-4 font-semibold text-text-primary">Claim-to-evidence draft</summary>
          <ClaimEvidenceMatrix
            key={JSON.stringify([userId, topic.id])}
            ownerId={userId}
            topic={{ id: topic.id, name: topic.name }}
            papers={(papersState.items as Paper[]).filter((paper) => paper.user_id === userId)}
            loading={!matrixIsOpen || incomplete(papersState)}
            failed={failedLoad(papersState)}
          />
        </details>
      )}

      <div className="bg-bg-surface border border-border-subtle rounded-xl shadow-sm">
        <div className="px-6 py-4 border-b border-border-subtle flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold text-text-primary">
              Topic Quests
            </h3>
            <p className="text-caption text-text-secondary">
              Small challenges to keep this topic moving.
            </p>
          </div>
          <button
            onClick={() => void refreshQuests()}
            disabled={questsLoading}
            aria-label="Refresh topic quests"
            className="inline-flex items-center gap-2 rounded-control bg-bg-elevated px-3 py-2 text-small text-text-secondary transition-colors hover:bg-bg-base focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {questsLoading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
        <div className="divide-y divide-border-subtle">
          {questsLoading && topicQuests.length === 0 ? (
            <div
              className="space-y-2 px-6 py-4"
              role="status"
              aria-label="Loading quests"
            >
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-1.5 w-full" />
            </div>
          ) : topicQuests.length === 0 ? (
            <p className="px-6 py-4 text-caption text-text-tertiary">
              No quests for this topic yet.
            </p>
          ) : (
            topicQuests.map((quest) => {
              const progressPercent =
                quest.target_count > 0
                  ? Math.min(
                      100,
                      Math.round(
                        (quest.progress_count / quest.target_count) * 100,
                      ),
                    )
                  : 0;
              return (
                <div key={quest.id} className="space-y-3 px-6 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="text-body font-medium text-text-primary">
                        {quest.objective}
                      </p>
                      <p className="text-small text-text-secondary">
                        {quest.progress_count} of {quest.target_count}{" "}
                        {quest.target_count === 1 ? "item" : "items"}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge variant={questStatusVariant[quest.status]}>
                        {quest.status.charAt(0).toUpperCase() +
                          quest.status.slice(1)}
                      </Badge>
                      {quest.status === "active" && (
                        <button
                          type="button"
                          onClick={() => void advanceQuest(topic.id)}
                          disabled={questsLoading}
                          className="inline-flex items-center gap-1 rounded-control bg-bg-elevated px-2.5 py-1.5 text-small font-medium text-text-secondary transition-colors hover:bg-bg-base focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          Mark progress
                        </button>
                      )}
                    </div>
                  </div>
                  <div
                    className="h-1.5 w-full overflow-hidden rounded-full bg-bg-elevated"
                    role="progressbar"
                    aria-label={`Progress for ${quest.objective}`}
                    aria-valuemin={0}
                    aria-valuemax={quest.target_count}
                    aria-valuenow={quest.progress_count}
                  >
                    <div
                      className="h-full bg-primary-500"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                  {quest.due_date && (
                    <p className="text-caption text-text-tertiary">
                      Due {formatDueDate(quest.due_date)}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      <ConnectedWork
        state={connected.state}
        recordedCounts={recordedCounts}
        references={connected.references}
        loading={connected.loading}
        onRefresh={connected.reloadAll}
        onRetry={(kind) => void reload(kind)}
        onLoadMore={(kind) => void connected.loadMore(kind)}
        onLoadAll={(kind) => void loadAll(kind)}
        onOpen={(kind, item) => handleNavigate(kind, item as Note | Paper | Idea)}
        onOpenNote={handleOpenNote}
        onAddExisting={(kind) => setAddKind({ scope, kind })}
        onRemove={(kind, item) => void handleRemoveFromTopic(kind, item)}
        onSetRole={(paperId, role) => void connected.setLink(paperId, { role })}
        onSaveMemo={(paperId, memo) => connected.setLink(paperId, { memo })}
        onPin={(kind, itemId, pinned) =>
          void connected.setPin(kind, itemId, pinned ? new Date().toISOString() : null)
        }
        onOpenLatest={(kind) => void handleOpenLatest(kind)}
        initialExpanded={place?.expanded}
        onExpandedChange={(next) => { expanded.current = next; }}
      />
      {userId && addKind?.scope === scope && (
        <AddExistingDialog
          kind={addKind.kind}
          topicId={topic.id}
          topicName={topic.name}
          userId={userId}
          onClose={() => setAddKind(null)}
          onAttach={handleAttachExisting}
        />
      )}
    </div>
    </>
  );
}
