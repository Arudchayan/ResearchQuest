import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { Command, defaultFilter } from "cmdk";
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
  History,
  X,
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
  SEARCH_RESULT_LIMIT,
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
import {
  readRecentResults,
  recordRecentResult,
  writeRecentResults,
} from "../../lib/paletteRecents";
import { requestAddPaper } from "../../lib/paperShareTarget";
import { highlightMatch } from "../../utils/highlight";
import "./CommandPalette.css";
import { SavedSearches } from "./SavedSearches";
import type { SearchPreset } from "../../lib/searchPresets";
import { displayAuthor } from "../../utils/authorName";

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
}

const MATCH_LABELS = {
  tag: "Tag matched",
  author: "Author matched",
  phrase: "Exact phrase matched in text",
  body: "Matched in text",
};
const SCOPE_OPTIONS = [
  ["all", "All types"],
  ["note", "Notes"],
  ["paper", "Papers"],
  ["idea", "Ideas"],
  ["task", "Tasks"],
  ["open", "Open tasks"],
  ["completed", "Completed tasks"],
  ["topic", "Topics"],
] as const;
type ScopeValue = (typeof SCOPE_OPTIONS)[number][0];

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
    authors: paper.authors?.map(displayAuthor),
  };
}

/** Rows listed for a query until "Show all"; ranking covers the full collection first. */
const SEARCH_PAGE_SIZE = 20;
/** Catalog rows listed before anything is typed. */
const BROWSE_SIZE = 50;
const SHOW_ALL_VALUE = "palette:show-all";
/** Other words people use for a destination. Matched by cmdk only; never sent to search. */
const COMMAND_KEYWORDS: Partial<Record<AppView, string[]>> = {
  dashboard: ["home", "dashboard"],
  tasks: ["todo", "checklist"],
  focus: ["pomodoro", "timer"],
  notes: ["notebook", "memo"],
  papers: ["bibliography", "references", "citations"],
  ideas: ["brainstorm", "hypotheses"],
  topics: ["subjects", "themes"],
  feeds: ["rss", "subscriptions"],
  insights: ["analytics", "statistics"],
};

/**
 * Result rows are already matched and ranked here. A constant score stops cmdk
 * from re-sorting them by how their ids happen to resemble the query.
 */
const paletteFilter: typeof defaultFilter = (value, search, keywords) =>
  value.startsWith("entity:") || value === SHOW_ALL_VALUE
    ? 1
    : defaultFilter(value, search, keywords);

/** One palette create at a time, even across closing and reopening the palette. */
let createInFlight = false;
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

/**
 * cmdk 1.1.1 leaves the input's aria-activedescendant unset or stale when the
 * selection is controlled, so mirror the highlighted option from the DOM.
 */
function useActiveDescendant() {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!root) return;
    const sync = () => {
      const input = root.querySelector("[cmdk-input]");
      const id = root.querySelector('[cmdk-item][aria-selected="true"]')?.id ?? null;
      if (!input || input.getAttribute("aria-activedescendant") === id) return;
      if (id) input.setAttribute("aria-activedescendant", id);
      else input.removeAttribute("aria-activedescendant");
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributeFilter: ["aria-selected", "aria-activedescendant"],
    });
    return () => observer.disconnect();
  }, [root]);
  return setRoot;
}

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
    choose: (next: string) => {
      setSelectedValue(next);
      setSelectionMoved(true);
    },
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

function SearchResultsGroup({
  entries,
  onSelect,
  heading = "Search Results",
  valuePrefix = "",
  terms = [],
  children,
}: {
  entries: SearchEntry[];
  onSelect: (entry: SearchEntry) => void;
  heading?: string;
  valuePrefix?: string;
  terms?: string[];
  children?: ReactNode;
}) {
  if (!entries.length) return null;
  return (
    <Command.Group heading={heading} forceMount>
      {entries.map((entry) => {
        const { icon: Icon, className } = searchIcons[entry.type];
        return (
          <Command.Item
            key={`${entry.type}-${entry.item.id}`}
            onSelect={() => onSelect(entry)}
            value={valuePrefix + searchEntryValue(entry)}
            className="command-palette-result"
          >
            <Icon className={className} />
            <div className="flex min-w-0 flex-col">
              <span>{highlightMatch(entry.label, terms)}</span>
              {entry.snippet && (
                <span className="command-palette-snippet">
                  {highlightMatch(entry.snippet, terms)}
                </span>
              )}
              {entry.matched && (
                <span className="command-palette-snippet">{MATCH_LABELS[entry.matched]}</span>
              )}
              <span className="text-xs text-text-tertiary capitalize">
                {entry.type}
              </span>
            </div>
          </Command.Item>
        );
      })}
      {children}
    </Command.Group>
  );
}

/** Store-backed search index — mounted only while the palette is open. */
type PaletteProps = {
  onOpenChange: (open: boolean) => void;
  onActionClose: () => void;
  onOpenShortcuts?: () => void;
  onOpenDataManagement: () => void;
};

export function CommandPaletteIndex(props: PaletteProps) {
  const userId = useAppStore(state => state.user?.id);
  // An account switch must discard the old query, scopes, presets and pending request.
  return <AccountPalette key={userId ?? "signed-out"} {...props} />;
}

function AccountPalette({
  onOpenChange,
  onActionClose,
  onOpenDataManagement,
  onOpenShortcuts,
}: PaletteProps) {
  const [query, setQuery] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const [scopeType, setScopeType] = useState<ScopeValue>("all");
  const [scopeTopic, setScopeTopic] = useState("");
  const [recent, setRecent] = useState(false);
  const [yearFrom, setYearFrom] = useState("");
  const [yearTo, setYearTo] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [creation, setCreation] = useState<{ type: SearchEntryType; failed: boolean } | null>(null);
  const mounted = useRef(true);
  const searchInput = useRef<HTMLInputElement>(null);
  const rootRef = useActiveDescendant();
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
  const [recents, setRecents] = useState(() => (user?.id ? readRecentResults(user.id) : null));
  const saveRecents = (next: string[] | null) => {
    if (user?.id) writeRecentResults(user.id, next);
    setRecents(next);
  };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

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

  const openEntry = (type: SearchEntryType, item: { id: string }) => {
    const [select, view] = {
      note: [setSelectedNote, "notes"],
      paper: [setSelectedPaper, "papers"],
      idea: [setSelectedIdea, "ideas"],
      task: [setSelectedTask, "tasks"],
      topic: [setSelectedTopic, "topics"],
    }[type] as [(entity: never) => void, AppView];
    select(item as never);
    if (navigateToView(view, `/${view}/${item.id}`) && userId) {
      recordRecentResult(userId, `${type}:${item.id}`);
    }
  };

  // Honest "New X" actions: create the entity for real, then deep-link to it.
  // The crud hooks own their toasts; a failure keeps the palette and the typed
  // title so the same command can be activated again.
  const runCreate = async (
    type: SearchEntryType,
    create: () => Promise<{ id: string } | null>,
  ) => {
    setCreation({ type, failed: false });
    if (createInFlight) return;
    createInFlight = true;
    let created: { id: string } | null = null;
    try {
      created = await create();
    } catch {
      // Reported below, the same as a rejected write.
    } finally {
      createInFlight = false;
    }
    if (created) openEntry(type, created);
    // A palette dismissed meanwhile must not close the one opened after it.
    if (!mounted.current) return;
    if (created) onActionClose();
    else setCreation({ type, failed: true });
  };

  const handleCreateNote = (title = "") =>
    void runCreate("note", () =>
      createNote({ ...(title ? { title } : {}), markdown_body: title }),
    );

  const handleCreateIdea = () =>
    void runCreate("idea", () => createIdea({ title: "Untitled Idea" }));

  const handleCreateTask = () =>
    void runCreate("task", () => createTask({ title: "Untitled Task" }));

  const handleAddPaper = () => {
    handleNavigate("papers");
    requestAddPaper();
  };

  const selectEntry = ({ type, item }: SearchEntry) => {
    openEntry(type, item);
    onActionClose();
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
    setShowAll(false);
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

  const runPreset = (preset: SearchPreset) => changeScope(() => {
    setQuery(preset.query);
    setScopeType(preset.type);
    setScopeTopic(preset.topic);
    setRecent(preset.recent);
    setYearFrom(preset.yearFrom);
    setYearTo(preset.yearTo);
    setCreation(null);
    setRetryCount(count => count + 1); // even an identical preset reruns against current data
    searchInput.current?.focus();
  });

  const updateQuery = (next: string) => {
    if (next.trim() !== trimmedQuery) {
      setShowAll(false);
      setCreation((current) => (current?.failed ? null : current));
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
    })),
    ...papers.filter((paper) => paper.id !== remotePaper?.id).map(paperEntry),
    ...(remotePaper ? [paperEntry(remotePaper)] : []),
    ...ideas.map((idea) => ({
      type: "idea" as const,
      item: idea,
      label: idea.title || "Untitled Idea",
      body: idea.description,
    })),
    ...tasks.map((task) => ({
      type: "task" as const,
      item: task,
      label: task.title || "Untitled Task",
      body: task.description,
    })),
    ...topicsArray.map((topic) => ({
      type: "topic" as const,
      item: topic,
      label: topic.name || "Untitled Topic",
      body: topic.description,
    })),
  ], [notes, papers, ideas, tasks, topicsArray, remotePaper]);

  const matches = useMemo(() => {
    if (!trimmedQuery) return index.slice(0, BROWSE_SIZE);
    const isExactDoi = (entry: SearchEntry) =>
      !!(doiQuery && entry.doi && normalizeDoi(entry.doi) === doiQuery);
    if (parsedQuery.unclosedQuote) return [];
    // Only the type scope is applied locally. Topic, task state, year and
    // recency facets need server data, so unsettled or limited searches show
    // nothing rather than rows that ignore the scope.
    const inScope = (entry: SearchEntry) =>
      !scope.topicId && !scope.taskState && !recent && years.from === undefined &&
      years.to === undefined && (!scope.entityTypes || scope.entityTypes.includes(entry.type));
    const clientEntries = index
      .filter(inScope)
      .map((entry) => {
        if (isExactDoi(entry)) return { entry, score: 101 };
        const { score, matched } = rankEntry(entry, trimmedQuery, parsedQuery);
        return { entry: matched ? { ...entry, matched } : entry, score };
      })
      .filter(({ score }) => score >= 0)
      .sort((a, b) => b.score - a.score)
      .map(({ entry }) => entry);
    if (!serverRows) return clientEntries;

    const byKey = new Map(index.map(({ type, item }) => [`${type}:${item.id}`, item]));
    const serverEntries = serverRows.map((row) => {
      const type = row.entity_type;
      return {
        type,
        item: byKey.get(`${type}:${row.entity_id}`) ?? { id: row.entity_id },
        label: row.title || `Untitled ${type}`,
        snippet: row.snippet,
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
    if (doiQuery) {
      // An exact identifier outranks generic text hits, even when they arrive later.
      const paperIds = new Set(clientEntries.filter(isExactDoi).map(({ item }) => item.id));
      const isDoiPaper = (entry: SearchEntry) =>
        entry.type === "paper" && paperIds.has(entry.item.id);
      return [...merged.filter(isDoiPaper), ...merged.filter((entry) => !isDoiPaper(entry))];
    }
    return merged;
  }, [index, serverRows, trimmedQuery, doiQuery, parsedQuery, scope, years.from, years.to, recent]);

  // Totals are exact up to the limit; past it only "more than" is known.
  const total = Math.min(matches.length, SEARCH_RESULT_LIMIT);
  const searchEntries = useMemo(
    () => trimmedQuery
      ? matches.slice(0, showAll ? SEARCH_RESULT_LIMIT : SEARCH_PAGE_SIZE)
      : matches,
    [matches, trimmedQuery, showAll],
  );
  const recentEntries = !trimmedQuery && recents
    ? recents.flatMap((key) => index.find(({ type, item }) => `${type}:${item.id}` === key) ?? [])
    : [];
  const terms = useMemo(() => trimmedQuery
    ? [
        parsedQuery.rest,
        ...Array.from(trimmedQuery.matchAll(/"([^"]*)"/g), (match) => match[1]),
        ...parsedQuery.rest.split(/\s+/).filter((token) => token.length > 1),
      ]
    : [], [trimmedQuery, parsedQuery]);

  // One live region, so each settled state is announced once.
  let status = "";
  if (creation) {
    status = creation.failed
      ? `Could not create the ${creation.type}. Your text is kept; select the command again to retry.`
      : `Creating ${creation.type}…`;
  } else if (unclosedQuote) {
    status = "Close the quotation mark to search for an exact phrase.";
  } else if (searching) {
    status = "Searching your workspace…";
  } else if (trimmedQuery && total) {
    const count = matches.length > SEARCH_RESULT_LIMIT ? `${total}+` : total;
    status = `${count} ${total === 1 ? "result" : "results"}${scoped ? " in this scope" : ""}` +
      (searchEntries.length < matches.length ? `, showing ${searchEntries.length}.` : ".");
  }

  const selection = usePaletteSelection(searchEntries, trimmedQuery);
  const resultGroup = (
    <SearchResultsGroup entries={searchEntries} onSelect={selectEntry} terms={terms}>
      {!!trimmedQuery && total > searchEntries.length && (
        <Command.Item
          value={SHOW_ALL_VALUE}
          onSelect={() => {
            // Carry on from the first newly revealed result.
            selection.choose(searchEntryValue(matches[searchEntries.length]));
            setShowAll(true);
          }}
        >
          <Search />
          <span>
            {matches.length > SEARCH_RESULT_LIMIT ? `Show first ${total} results` : `Show all ${total} results`}
          </span>
        </Command.Item>
      )}
    </SearchResultsGroup>
  );

  return (
      <Command.Dialog
        ref={rootRef}
        filter={paletteFilter}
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
            ref={searchInput}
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
            onKeyDown={(event) => {
              // Keep arrow keys for the controls; Escape still closes the palette.
              if (event.key !== "Escape") event.stopPropagation();
            }}
          >
            {([
              ["Search scope type", scopeType, (v: string) => setScopeType(v as ScopeValue), SCOPE_OPTIONS],
              ["Search within topic", scopeTopic, setScopeTopic,
                [["", "Any topic"], ...topicsArray.map((t) => [t.id, t.name]),
                  ...(scopeTopic && !topicsArray.some(t => t.id === scopeTopic) ? [[scopeTopic, "Unavailable topic"]] : [])]],
              ["Sort results", recent ? "r" : "", (v: string) => setRecent(!!v),
                [["", "Best match"], ["r", "Recently updated"]]],
            ] as const).map(([label, value, set, options]) => (
              <select
                key={label}
                aria-label={label}
                value={value}
                onChange={(event) => changeScope(() => set(event.target.value))}
              >
                {options.map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </select>
            ))}
            {scopeType === "paper" &&
              ([["from", yearFrom, setYearFrom], ["to", yearTo, setYearTo]] as const).map(
                ([edge, value, set]) => (
                  <input
                    key={edge}
                    aria-label={`Published ${edge} year`}
                    inputMode="numeric"
                    maxLength={4}
                    placeholder={edge}
                    value={value}
                    onChange={(event) => changeScope(() => set(event.target.value))}
                  />
                ),
              )}
            {scoped && (
              <button type="button" onClick={clearScope}>
                Clear scope
              </button>
            )}
            {(years.from !== undefined || years.to !== undefined) && (
              <span className="command-palette-snippet">
                Papers without a publication year are excluded.
              </span>
            )}
          </div>
        )}

        {userId && (
          <SavedSearches
            userId={userId}
            criteria={{
              query: trimmedQuery, type: scopeType, topic: scopeTopic, recent,
              yearFrom: years.from === undefined ? "" : yearFrom.trim(),
              yearTo: years.to === undefined ? "" : yearTo.trim(),
            }}
            canSave={!!trimmedQuery && !unclosedQuote}
            onRun={runPreset}
          />
        )}

        <div
          role="status"
          aria-live="polite"
          className={status ? "command-palette-snippet command-palette-status" : "sr-only"}
        >
          {status}
        </div>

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

          {recentEntries.length > 0 && (
            <SearchResultsGroup
              heading="Recent"
              valuePrefix="recent:"
              entries={recentEntries}
              onSelect={selectEntry}
            >
              <Command.Item onSelect={() => saveRecents([])}>
                <X />
                <span>Clear recent results</span>
              </Command.Item>
            </SearchResultsGroup>
          )}

          <Command.Group heading="Navigation">
            {navigationItems.map(({ id, label, icon: Icon }) => (
              <Command.Item
                key={id}
                keywords={COMMAND_KEYWORDS[id]}
                onSelect={() => handleNavigate(id)}
              >
                <Icon />
                <span>Go to {id === "focus" ? "Focus" : label}</span>
              </Command.Item>
            ))}
          </Command.Group>

          <Command.Group heading="Actions">
            <Command.Item onSelect={() => handleCreateNote()}>
              <Plus />
              <span>New Note</span>
            </Command.Item>

            <Command.Item onSelect={handleAddPaper}>
              <BookOpen />
              <span>Add Paper…</span>
            </Command.Item>

            <Command.Item onSelect={handleCreateIdea}>
              <Plus />
              <span>New Idea</span>
            </Command.Item>

            <Command.Item onSelect={handleCreateTask}>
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
                onSelect={() => handleCreateNote(trimmedQuery)}
              >
                <Plus />
                <span>Create note &ldquo;{trimmedQuery}&rdquo;</span>
              </Command.Item>
            )}

            {userId && (
              <Command.Item onSelect={() => saveRecents(recents ? null : [])}>
                <History />
                <span>{recents ? "Stop remembering" : "Remember"} recent results</span>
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
