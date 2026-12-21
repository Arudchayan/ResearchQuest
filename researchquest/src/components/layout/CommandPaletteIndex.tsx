import {
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { Command } from "cmdk";
import {
  FileText,
  BookOpen,
  Lightbulb,
  CheckSquare,
  Plus,
  Moon,
  Sun,
  Search,
  Download,
  Keyboard,
  Database,
  Hash,
  Maximize2,
} from "lucide-react";
import { toast } from "sonner";
import { useAppStore } from "../../store/appStore";
import { useShallow } from "zustand/react/shallow";
import { useNotes } from "../../hooks/useNotes";
import { usePapers } from "../../hooks/usePapers";
import { useIdeas } from "../../hooks/useIdeas";
import { useTasks } from "../../hooks/useTasks";
import {
  findSavedPaperByDoi,
  serverSearch,
  type GlobalSearchRow,
  type GlobalSearchScope,
} from "../../lib/apiGateway";
import type { Paper } from "../../types/database";
import { DOI_PATTERN, normalizeDoi } from "../../utils/paperUtils";
import { exportData, UNVERIFIED_BACKUP_NOTICE } from "../../utils/export";
import { navigateToView } from "../../lib/softNavigation";
import type { AppView } from "../../lib/router";
import { libraryItems, planItems } from "./v2/navigation";
import { normalizePhraseText, parseSearchQuery } from "../../lib/searchPhrases";
import "./CommandPalette.css";

type SearchEntryType = GlobalSearchRow["entity_type"];

interface SearchEntry {
  type: SearchEntryType;
  item: { id: string };
  label: string;
  snippet?: string | null;
  doi?: string | null;
  /** Long-form text, searched only for quoted exact-phrase queries. */
  body?: string | null;
  /** Why the entry matched when it was not the title. */
  matched?: "phrase" | "tag" | "author" | "body";
  /** Saved note tags, matched exactly (case-insensitive). */
  tags?: string[];
  /** Paper authors, indexed for the local fallback. */
  authors?: string[];
  /** Scope facets: task completion, paper publication year, last update. */
  completed?: boolean;
  year?: number | null;
  updatedAt?: string;
}

const SCOPE_OPTIONS = [
  { value: "all", label: "All types" },
  { value: "note", label: "Notes" },
  { value: "paper", label: "Papers" },
  { value: "idea", label: "Ideas" },
  { value: "task", label: "Tasks" },
  { value: "open", label: "Open tasks" },
  { value: "completed", label: "Completed tasks" },
  { value: "topic", label: "Topics" },
] as const;
type ScopeValue = (typeof SCOPE_OPTIONS)[number]["value"];

const scopeFieldClass =
  "rounded-md border border-border-subtle bg-bg-surface px-2 py-1 text-xs text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus";

/** A four-digit year typed into a bound field, or undefined while empty or partial. */
function parseYear(value: string): number | undefined {
  return /^\d{4}$/.test(value.trim()) ? Number(value) : undefined;
}

function paperEntry(paper: Paper): SearchEntry {
  return {
    type: "paper",
    item: paper,
    label: paper.title || "Untitled Paper",
    doi: paper.doi,
    body: paper.abstract,
    authors: paper.authors,
    year: parseYear(paper.publication_date?.slice(0, 4) ?? "") ?? null,
    updatedAt: paper.updated_at,
  };
}

/** Client-side page size: ranking runs over the full collection BEFORE capping. */
const SEARCH_PAGE_SIZE = 50;
const GLOBAL_SEARCH_DEBOUNCE_MS = 250;
const navigationItems = [...planItems, ...libraryItems];
const searchIcons = {
  note: { icon: FileText, className: "text-primary-500" },
  paper: { icon: BookOpen, className: "text-info" },
  idea: { icon: Lightbulb, className: "text-warning" },
  task: { icon: CheckSquare, className: "text-success" },
  topic: { icon: Hash, className: "text-purple" },
} satisfies Record<SearchEntryType, { icon: typeof FileText; className: string }>;

/** Below every exact, prefix and substring score. */
const TOKEN_MATCH_SCORE = 5;
const MAX_QUERY_TOKENS = 8;
/** An exact tag hit ranks under a title substring but above token matches. */
const TAG_MATCH_SCORE = 8;
/** An author hit ranks under title hits and exact tags. */
const AUTHOR_MATCH_SCORE = 6;

/**
 * Rank a client-side label against the query (higher is better, < 0 is no
 * match). Runs over the full collection before the 50-item cap so deep
 * matches are never cut off by a pre-slice.
 */
function rankLabel(label: string, query: string): number {
  const haystack = label.toLowerCase();
  const needle = query.toLowerCase();
  if (!needle) return 0;
  if (haystack === needle) return 100;
  if (haystack.startsWith(needle)) return 75;
  const index = haystack.indexOf(needle);
  if (index >= 0) return 50 - Math.min(index, 40);
  return matchesAllTokens(haystack, needle) ? TOKEN_MATCH_SCORE : -1;
}

/** Every whitespace-separated query token occurs somewhere, in any order. */
function matchesAllTokens(haystack: string, query: string): boolean {
  const tokens = query.split(/\s+/).filter(Boolean);
  if (tokens.length < 2 || tokens.length > MAX_QUERY_TOKENS) return false;
  return tokens.every((token) => haystack.includes(token));
}

/** Score an entry; < 0 means no match. */
function rankEntry(
  entry: SearchEntry,
  query: string,
  parsed: ReturnType<typeof parseSearchQuery>,
): { score: number; matched?: SearchEntry["matched"] } {
  if (!parsed.phrases.length) {
    const needle = (parsed.rest || query).toLowerCase();
    const titleScore = rankLabel(entry.label, needle);
    if (titleScore >= 0) return { score: titleScore };
    if (entry.tags?.some((tag) => tag.trim().toLowerCase() === needle)) {
      return { score: TAG_MATCH_SCORE, matched: "tag" };
    }
    const authors = entry.authors?.join(" ").toLowerCase();
    if (authors && (authors.includes(needle) || matchesAllTokens(authors, needle))) {
      return { score: AUTHOR_MATCH_SCORE, matched: "author" };
    }
    return { score: -1 };
  }
  const label = normalizePhraseText(entry.label);
  const body = normalizePhraseText(entry.body ?? "");
  const text = label + " " + body;
  const restTokens = parsed.rest.toLowerCase().split(/\s+/).filter(Boolean);
  if (
    !parsed.phrases.every((phrase) => phrase.test(label) || phrase.test(body)) ||
    !restTokens.every((token) => text.includes(token))
  ) {
    return { score: -1 };
  }
  return parsed.phrases.every((phrase) => phrase.test(label))
    ? { score: 60 }
    : { score: 40, matched: "phrase" };
}

function searchEntryValue({ type, item }: SearchEntry): string {
  return `entity:${type}:${item.id}`;
}

function isSelectionKey(event: KeyboardEvent): boolean {
  if (event.nativeEvent.isComposing) return false;
  return ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) ||
    (event.ctrlKey && ["n", "j", "p", "k"].includes(event.key));
}

function createNoteOptionValue(query: string) {
  return `Create note "${query}"`;
}

/** Matches no option, so Enter does nothing until the user navigates. */
const INERT_SELECTION = "palette:inert";

function usePaletteSelection(entries: SearchEntry[], query: string) {
  const [selectedValue, setSelectedValue] = useState("");
  const [selectionMoved, setSelectionMoved] = useState(false);
  // cmdk overwrites its own selection when it re-selects the first item, even
  // when controlled, so the inert value changes to make it re-apply.
  const [inertTick, setInertTick] = useState(0);
  const selectedHitMissing = selectedValue.startsWith("entity:") &&
    !entries.some((entry) => searchEntryValue(entry) === selectedValue);
  // Keep deliberate choices unless an updated result set removed the selected hit.
  const preferred = query && (!selectionMoved || selectedHitMissing)
    ? entries[0]
    : undefined;
  // A vanished hit never turns into "Create note": fall back to a remaining
  // result, or to an inert state until the user explicitly moves.
  const fallback = query && selectedHitMissing
    ? `${INERT_SELECTION}:${inertTick}`
    : selectedValue;
  const value = preferred ? searchEntryValue(preferred) : fallback;

  return {
    value,
    // While the choice is invalidated, ignore cmdk's own re-selection so only
    // deliberate navigation can pick another option.
    onValueChange: (next: string) => {
      if (!selectedHitMissing) setSelectedValue(next);
      else if (next !== value) setInertTick((tick) => tick + 1);
    },
    reset: () => setSelectionMoved(false),
    onKeyDownCapture: (event: KeyboardEvent) => {
      if (!query || !isSelectionKey(event)) return;
      if (event.target instanceof Element && event.target.closest("[data-search-scope]")) return;
      // Keep the current item if cmdk cannot move farther in this direction.
      setSelectedValue(value);
      setSelectionMoved(true);
    },
    onPointerMoveCapture: (event: PointerEvent) => {
      if (!query || !(event.target instanceof Element)) return;
      const option = event.target.closest('[cmdk-item]:not([aria-disabled="true"])');
      const pointedValue = option?.getAttribute("data-value");
      if (pointedValue) {
        setSelectedValue(pointedValue);
        setSelectionMoved(true);
      }
    },
  };
}

function SearchResultsGroup({ entries, onSelect }: {
  entries: SearchEntry[];
  onSelect: (entry: SearchEntry) => void;
}) {
  if (!entries.length) return null;
  return (
    <Command.Group heading="Search Results" forceMount>
      {entries.map((entry) => {
        const { icon: Icon, className } = searchIcons[entry.type];
        return (
          <Command.Item
            key={`${entry.type}-${entry.item.id}`}
            onSelect={() => onSelect(entry)}
            value={searchEntryValue(entry)}
            className="command-palette-result"
          >
            <Icon className={className} />
            <div className="flex min-w-0 flex-col">
              <span>{entry.label}</span>
              {entry.snippet && (
                <span className="command-palette-snippet">{entry.snippet}</span>
              )}
              {entry.matched === "tag" && (
                <span className="command-palette-snippet">Tag matched</span>
              )}
              {entry.matched === "author" && (
                <span className="command-palette-snippet">Author matched</span>
              )}
              {entry.matched === "phrase" && (
                <span className="command-palette-snippet">Exact phrase matched in text</span>
              )}
              {entry.matched === "body" && (
                <span className="command-palette-snippet">Matched in text</span>
              )}
              <span className="text-xs text-text-tertiary capitalize">
                {entry.type}
              </span>
            </div>
          </Command.Item>
        );
      })}
    </Command.Group>
  );
}

/** Store-backed search index — mounted only while the palette is open. */
export function CommandPaletteIndex({
  onOpenChange,
  onActionClose,
  onOpenDataManagement,
  onOpenShortcuts,
}: {
  onOpenChange: (open: boolean) => void;
  onActionClose: () => void;
  onOpenShortcuts?: () => void;
  onOpenDataManagement: () => void;
}) {
  const [query, setQuery] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const [scopeType, setScopeType] = useState<ScopeValue>("all");
  const [scopeTopic, setScopeTopic] = useState("");
  const [recent, setRecent] = useState(false);
  const [yearFrom, setYearFrom] = useState("");
  const [yearTo, setYearTo] = useState("");
  const [remote, setRemote] = useState<{
    userId: string;
    query: string;
    scopeKey: string;
    rows: GlobalSearchRow[] | null;
    paper: Paper | null;
  } | null>(null);

  // ⚡ PERFORMANCE OPTIMIZATION:
  // Using useShallow with an object selector to prevent CommandPalette from
  // unnecessarily re-rendering on unrelated state changes in the global appStore.
  const {
    setTheme,
    effectiveTheme,
    setSelectedNote,
    setSelectedPaper,
    setSelectedIdea,
    setSelectedTopic,
    setSelectedTask,
    user,
    topics,
  } = useAppStore(
    useShallow((state) => ({
      setTheme: state.setTheme,
      effectiveTheme: state.effectiveTheme,
      setSelectedNote: state.setSelectedNote,
      setSelectedPaper: state.setSelectedPaper,
      setSelectedIdea: state.setSelectedIdea,
      setSelectedTopic: state.setSelectedTopic,
      setSelectedTask: state.setSelectedTask,
      user: state.user,
      topics: state.topics,
    })),
  );

  const topicsArray = useMemo(() => Object.values(topics), [topics]);

  // Fetch data for search (create* fns back the honest "New X" actions)
  const { notes, createNote } = useNotes(user?.id);
  const { papers } = usePapers(user?.id);
  const { ideas, createIdea } = useIdeas(user?.id);
  const { tasks, createTask } = useTasks(user?.id, { owner: false });

  const trimmedQuery = query.trim();
  const parsedQuery = useMemo(() => parseSearchQuery(trimmedQuery), [trimmedQuery]);
  const { unclosedQuote } = parsedQuery;
  const userId = user?.id;
  const normalizedDoi = normalizeDoi(trimmedQuery);
  const doiQuery = DOI_PATTERN.test(normalizedDoi) ? normalizedDoi : null;
  const years = scopeType === "paper"
    ? { from: parseYear(yearFrom), to: parseYear(yearTo) }
    : { from: undefined, to: undefined };
  const scope = useMemo<GlobalSearchScope>(() => ({
    ...(scopeType === "all" ? {} : {
      entityTypes: [scopeType === "open" || scopeType === "completed" ? "task" : scopeType],
    }),
    ...(scopeType === "open" || scopeType === "completed" ? { taskState: scopeType } : {}),
    ...(scopeTopic ? { topicId: scopeTopic } : {}),
    ...(years.from !== undefined ? { publishedFrom: years.from } : {}),
    ...(years.to !== undefined ? { publishedTo: years.to } : {}),
    ...(recent ? { sort: "recent" as const } : {}),
  }), [scopeType, scopeTopic, recent, years.from, years.to]);
  const scopeKey = JSON.stringify(scope);
  const scoped = scopeKey !== "{}";
  const currentRemote = remote?.query === trimmedQuery && remote.userId === userId &&
    remote.scopeKey === scopeKey
    ? remote
    : null;
  const serverRows = currentRemote?.rows ?? null;
  const remotePaper = currentRemote?.paper ?? null;
  // The latest query has not settled yet: local matches are usable meanwhile.
  const searching = !unclosedQuote && !!trimmedQuery && !!userId && !currentRemote;
  // A settled request failure (null rows) is not the same as zero matches.
  const limited = !!currentRemote && currentRemote.rows === null;
  const retrySearch = () => {
    setRemote(null);
    setRetryCount((count) => count + 1);
  };

  useEffect(() => {
    if (!trimmedQuery || !userId || unclosedQuote) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const [rows, paper] = await Promise.all([
        serverSearch(userId, trimmedQuery, scope),
        doiQuery ? findSavedPaperByDoi(userId, doiQuery) : null,
      ]);
      if (!cancelled) setRemote({ userId, query: trimmedQuery, scopeKey, rows, paper });
    }, GLOBAL_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmedQuery, userId, doiQuery, retryCount, unclosedQuote, scope, scopeKey]);

  // Navigation handlers using App's custom routing
  const handleNavigate = (view: AppView) => {
    navigateToView(view);
    onActionClose();
  };

  const handleSelectNote = (note: any) => {
    setSelectedNote(note);
    navigateToView("notes", `/notes/${note.id}`);
    onActionClose();
  };

  const handleSelectPaper = (paper: any) => {
    setSelectedPaper(paper);
    navigateToView("papers", `/papers/${paper.id}`);
    onActionClose();
  };

  const handleSelectIdea = (idea: any) => {
    setSelectedIdea(idea);
    navigateToView("ideas", `/ideas/${idea.id}`);
    onActionClose();
  };

  const handleSelectTask = (task: any) => {
    setSelectedTask(task);
    navigateToView("tasks", `/tasks/${task.id}`);
    onActionClose();
  };

  const handleSelectTopic = (topic: any) => {
    setSelectedTopic(topic);
    navigateToView("topics", `/topics/${topic.id}`);
    onActionClose();
  };

  // Honest "New X" actions: create the entity for real, then deep-link to it.
  // (The crud hooks own their success/error toasts.)
  const handleCreateNote = async (title?: string) => {
    const trimmed = title?.trim();
    const created = await createNote({
      ...(trimmed ? { title: trimmed } : {}),
      markdown_body: trimmed ?? "",
    });
    if (created) {
      setSelectedNote(created);
      navigateToView("notes", `/notes/${created.id}`);
    }
    onActionClose();
  };

  const handleCreateIdea = async (title?: string) => {
    const created = await createIdea({
      title: title?.trim() ? title.trim() : "Untitled Idea",
    });
    if (created) {
      setSelectedIdea(created);
      navigateToView("ideas", `/ideas/${created.id}`);
    }
    onActionClose();
  };

  const handleCreateTask = async (title?: string) => {
    const created = await createTask({
      title: title?.trim() ? title.trim() : "Untitled Task",
    });
    if (created) {
      setSelectedTask(created);
      navigateToView("tasks", `/tasks/${created.id}`);
    }
    onActionClose();
  };

  const selectEntry = (entry: SearchEntry) => {
    if (entry.type === "note") handleSelectNote(entry.item);
    if (entry.type === "paper") handleSelectPaper(entry.item);
    if (entry.type === "idea") handleSelectIdea(entry.item);
    if (entry.type === "task") handleSelectTask(entry.item);
    if (entry.type === "topic") handleSelectTopic(entry.item);
  };

  const toggleTheme = () => {
    const newTheme = effectiveTheme === "light" ? "dark" : "light";
    document.body.classList.add("theme-transitioning");
    setTheme(newTheme);
    setTimeout(() => {
      document.body.classList.remove("theme-transitioning");
    }, 300);
    onActionClose();
  };

  const handleToggleZenMode = () => {
    useAppStore.getState().toggleZenMode();
    onActionClose();
  };

  const handleExport = async () => {
    const { user, notes, papers, ideas, topics, tasks } =
      useAppStore.getState();
    if (!user?.id) {
      toast.error("Sign in to export your data.");
      onActionClose();
      return;
    }

    try {
      const cleanTopics = Object.values(topics).map((t) => ({
        id: t.id,
        user_id: t.user_id,
        name: t.name,
        ...(t.description !== undefined ? { description: t.description } : {}),
        created_at: t.created_at,
        updated_at: t.updated_at,
      }));

      const result = await exportData({
        includeResearchGoals: true,
        userId: user.id,
        completeWorkspace: true,
        user,
        notes,
        papers,
        ideas,
        topics: cleanTopics,
        tasks,
      });
      if (result?.unverified) toast.warning(UNVERIFIED_BACKUP_NOTICE);
      else toast.success("Backup download started");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Backup export failed",
      );
    }
    onActionClose();
  };

  const changeScope = (apply: () => void) => {
    setRemote(null);
    selection.reset();
    apply();
  };

  const clearScope = () => changeScope(() => {
    setScopeType("all");
    setScopeTopic("");
    setRecent(false);
    setYearFrom("");
    setYearTo("");
  });

  const updateQuery = (next: string) => {
    if (next.trim() !== trimmedQuery) {
      setRemote(null);
      selection.reset();
    }
    setQuery(next);
  };

  // Client-side rank-then-cap: score every candidate BEFORE slicing so deep
  // matches are never cut off by a pre-slice.
  const index = useMemo<SearchEntry[]>(() => [
    ...notes.map((note) => ({
      type: "note" as const,
      item: note,
      label: note.title || "Untitled Note",
      body: note.markdown_body,
      tags: note.tags,
      updatedAt: note.updated_at,
    })),
    ...papers.filter((paper) => paper.id !== remotePaper?.id).map(paperEntry),
    ...(remotePaper ? [paperEntry(remotePaper)] : []),
    ...ideas.map((idea) => ({
      type: "idea" as const,
      item: idea,
      label: idea.title || "Untitled Idea",
      body: idea.description,
      updatedAt: idea.updated_at,
    })),
    ...tasks.map((task) => ({
      type: "task" as const,
      item: task,
      label: task.title || "Untitled Task",
      body: task.description,
      completed: task.completed,
      updatedAt: task.updated_at,
    })),
    ...topicsArray.map((topic) => ({
      type: "topic" as const,
      item: topic,
      label: topic.name || "Untitled Topic",
      body: topic.description,
      updatedAt: topic.updated_at,
    })),
  ], [notes, papers, ideas, tasks, topicsArray, remotePaper]);

  const searchEntries = useMemo(() => {
    if (!trimmedQuery) return index.slice(0, SEARCH_PAGE_SIZE);
    const isExactDoi = (entry: SearchEntry) =>
      !!(doiQuery && entry.doi && normalizeDoi(entry.doi) === doiQuery);
    if (parsedQuery.unclosedQuote) return [];
    const inScope = (entry: SearchEntry) => {
      // Topic membership lives on the server, so local matches cannot honour it.
      if (scope.topicId) return false;
      if (scope.entityTypes && !scope.entityTypes.includes(entry.type)) return false;
      if (scope.taskState && (scope.taskState === "completed") !== !!entry.completed) return false;
      if (entry.type === "paper" && (years.from !== undefined || years.to !== undefined)) {
        return entry.year != null && entry.year >= (years.from ?? 0) && entry.year <= (years.to ?? 9999);
      }
      return true;
    };
    const byRecency = (a: SearchEntry, b: SearchEntry) =>
      (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "");
    const clientEntries = index
      .filter(inScope)
      .map((entry) => {
        if (isExactDoi(entry)) return { entry, score: 101 };
        const { score, matched } = rankEntry(entry, trimmedQuery, parsedQuery);
        return { entry: matched ? { ...entry, matched } : entry, score };
      })
      .filter(({ score }) => score >= 0)
      .sort((a, b) => (recent ? byRecency(a.entry, b.entry) : 0) || b.score - a.score)
      .slice(0, SEARCH_PAGE_SIZE)
      .map(({ entry }) => entry);
    if (!serverRows) return clientEntries;

    const byKey = new Map(index.map(({ type, item }) => [`${type}:${item.id}`, item]));
    const serverEntries = serverRows.slice(0, SEARCH_PAGE_SIZE).map((row) => {
      const type = Object.prototype.hasOwnProperty.call(searchIcons, row.entity_type)
        ? row.entity_type
        : "note";
      return {
        type,
        item: byKey.get(`${type}:${row.entity_id}`) ?? { id: row.entity_id },
        label: row.title || `Untitled ${type}`,
        snippet: row.snippet,
        updatedAt: row.updated_at,
        ...(row.matched_field === "tag" || row.matched_field === "author" || row.matched_field === "body"
          ? { matched: row.matched_field }
          : {}),
      };
    });
    // Locally cached edits (any entity type) can be newer than the server
    // snapshot, and RPC rows do not cover exact DOI; keep every local match
    // the response lacks, deduplicated by typed identity.
    const localByKey = new Map(
      clientEntries.map((entry) => [`${entry.type}:${entry.item.id}`, entry]),
    );
    const annotated = serverEntries.map((entry) => {
      const local = localByKey.get(`${entry.type}:${entry.item.id}`)?.matched;
      // A quoted phrase explanation is more specific than the generic text label.
      const matched = local === "phrase" || !entry.matched ? local ?? entry.matched : entry.matched;
      return matched ? { ...entry, matched } : entry;
    });
    const seen = new Set(annotated.map((entry) => `${entry.type}:${entry.item.id}`));
    // A DOI query is an identifier lookup: only the exact saved paper joins.
    const extras = clientEntries.filter(
      (entry) =>
        !seen.has(`${entry.type}:${entry.item.id}`) &&
        (!doiQuery || entry.type === "task" || entry.type === "topic" || isExactDoi(entry)),
    );
    const merged = [...annotated, ...extras];
    if (recent) merged.sort(byRecency);
    if (doiQuery) {
      // An exact identifier outranks generic text hits, even when they arrive later.
      const paperIds = new Set(clientEntries.filter(isExactDoi).map(({ item }) => item.id));
      const isDoiPaper = (entry: SearchEntry) =>
        entry.type === "paper" && paperIds.has(entry.item.id);
      return [...merged.filter(isDoiPaper), ...merged.filter((entry) => !isDoiPaper(entry))]
        .slice(0, SEARCH_PAGE_SIZE);
    }
    return merged.slice(0, SEARCH_PAGE_SIZE);
  }, [index, serverRows, trimmedQuery, doiQuery, parsedQuery, scope, years.from, years.to, recent]);

  const selection = usePaletteSelection(searchEntries, trimmedQuery);
  const resultGroup = (
    <SearchResultsGroup entries={searchEntries} onSelect={selectEntry} />
  );

  return (
      <Command.Dialog
        className="w-[calc(100vw-2rem)] max-w-xl"
        open
        onOpenChange={onOpenChange}
        value={selection.value}
        onValueChange={selection.onValueChange}
        onKeyDownCapture={selection.onKeyDownCapture}
        onPointerMoveCapture={selection.onPointerMoveCapture}
        label="Command Menu"
      >
        <div
          className="flex items-center border-b border-border-subtle px-3"
          cmdk-input-wrapper=""
        >
          <Search className="w-5 h-5 text-text-tertiary mr-2" />
          <Command.Input
            className="focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
            placeholder="Type a command or search..."
            value={query}
            aria-invalid={unclosedQuote || undefined}
            onValueChange={updateQuery}
          />
        </div>

        {trimmedQuery && (
          <div
            data-search-scope=""
            role="group"
            aria-label="Search scope"
            className="flex flex-wrap items-center gap-2 border-b border-border-subtle px-3 py-2"
            onKeyDown={(event) => {
              // Keep arrow keys for the controls; Escape still closes the palette.
              if (event.key !== "Escape") event.stopPropagation();
            }}
          >
            <select
              aria-label="Search scope type"
              className={scopeFieldClass}
              value={scopeType}
              onChange={(event) => changeScope(() => setScopeType(event.target.value as ScopeValue))}
            >
              {SCOPE_OPTIONS.map(({ value, label }) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <select
              aria-label="Search within topic"
              className={scopeFieldClass}
              value={scopeTopic}
              onChange={(event) => changeScope(() => setScopeTopic(event.target.value))}
            >
              <option value="">Any topic</option>
              {topicsArray.map((topic) => (
                <option key={topic.id} value={topic.id}>{topic.name}</option>
              ))}
            </select>
            <select
              aria-label="Sort results"
              className={scopeFieldClass}
              value={recent ? "recent" : "relevance"}
              onChange={(event) => changeScope(() => setRecent(event.target.value === "recent"))}
            >
              <option value="relevance">Best match</option>
              <option value="recent">Recently updated</option>
            </select>
            {scopeType === "paper" && (
              <>
                <input
                  aria-label="Published from year"
                  className={`${scopeFieldClass} w-20`}
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="From"
                  value={yearFrom}
                  onChange={(event) => changeScope(() => setYearFrom(event.target.value))}
                />
                <input
                  aria-label="Published to year"
                  className={`${scopeFieldClass} w-20`}
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="To"
                  value={yearTo}
                  onChange={(event) => changeScope(() => setYearTo(event.target.value))}
                />
              </>
            )}
            {scoped && (
              <button type="button" className="text-xs underline" onClick={clearScope}>
                Clear scope
              </button>
            )}
            {scopeTopic && (
              <span className="command-palette-snippet w-full">
                Topic scope shows linked notes, papers and ideas.
              </span>
            )}
            {(years.from !== undefined || years.to !== undefined) && (
              <span className="command-palette-snippet w-full">
                Papers without a publication year are excluded.
              </span>
            )}
          </div>
        )}

        {unclosedQuote && (
          <div role="status" aria-live="polite" className="command-palette-snippet px-3 py-2">
            Close the quotation mark to search for an exact phrase.
          </div>
        )}

        {searching && (
          <div
            role="status"
            aria-live="polite"
            className="command-palette-snippet px-3 py-2"
          >
            Searching your workspace…
          </div>
        )}

        {limited && (
          <div
            role="status"
            aria-live="polite"
            className="command-palette-snippet flex items-center justify-between gap-2 px-3 py-2"
          >
            <span>Limited results: workspace content search is unavailable, showing local title matches only.</span>
            <button
              type="button"
              className="shrink-0 underline"
              onClick={retrySearch}
            >
              Retry search
            </button>
          </div>
        )}

        <Command.List>
          {trimmedQuery ? resultGroup : null}
          {searchEntries.length === 0 && !searching && !unclosedQuote && (
            <Command.Empty role="status" aria-live="polite">
              No results found.
            </Command.Empty>
          )}

          <Command.Group heading="Navigation">
            {navigationItems.map(({ id, label, icon: Icon }) => (
              <Command.Item key={id} onSelect={() => handleNavigate(id)}>
                <Icon />
                <span>Go to {id === "focus" ? "Focus" : label}</span>
              </Command.Item>
            ))}
          </Command.Group>

          <Command.Group heading="Actions">
            <Command.Item onSelect={() => void handleCreateNote()}>
              <Plus />
              <span>New Note</span>
            </Command.Item>

            <Command.Item onSelect={() => handleNavigate("papers")}>
              <BookOpen />
              <span>Go to Papers to add</span>
            </Command.Item>

            <Command.Item onSelect={() => void handleCreateIdea()}>
              <Plus />
              <span>New Idea</span>
            </Command.Item>

            <Command.Item onSelect={() => void handleCreateTask()}>
              <Plus />
              <span>New Task</span>
            </Command.Item>

            <Command.Item onSelect={() => handleNavigate("topics")}>
              <Hash />
              <span>Go to Topics to manage</span>
            </Command.Item>

            {trimmedQuery && (
              <Command.Item
                value={createNoteOptionValue(trimmedQuery)}
                onSelect={() => void handleCreateNote(trimmedQuery)}
              >
                <Plus />
                <span>Create note &ldquo;{trimmedQuery}&rdquo;</span>
              </Command.Item>
            )}

            <Command.Item onSelect={onOpenDataManagement}>
              <Database />
              <span>Data Management...</span>
            </Command.Item>

            <Command.Item onSelect={() => void handleExport()}>
              <Download />
              <span>Quick Export All Data</span>
            </Command.Item>

            <Command.Item onSelect={toggleTheme}>
              {effectiveTheme === "light" ? <Moon /> : <Sun />}
              <span>Toggle Theme</span>
            </Command.Item>

            <Command.Item onSelect={handleToggleZenMode}>
              <Maximize2 />
              <span>Toggle Zen Mode</span>
            </Command.Item>

            <Command.Item
              onSelect={() => {
                if (onOpenShortcuts) onOpenShortcuts();
                else {
                  document.dispatchEvent(new CustomEvent("open-shortcuts-help"));
                  onActionClose();
                }
              }}
            >
              <Keyboard />
              <span>Keyboard Shortcuts</span>
            </Command.Item>
          </Command.Group>

          {!trimmedQuery && resultGroup}
        </Command.List>
      </Command.Dialog>
  );
}
