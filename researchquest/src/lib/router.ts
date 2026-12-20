import type { Paper, Idea, Note, TopicWithCounts, Task } from "../types/database";

// ---------------------------------------------------------------------------
// Types & constants
// ---------------------------------------------------------------------------

export type AppView =
  | "dashboard"
  | "insights"
  | "notes"
  | "papers"
  | "ideas"
  | "tasks"
  | "focus"
  | "topics"
  | "feeds";

/** Every valid top-level view name. */
export const VALID_VIEWS: readonly AppView[] = [
  "dashboard",
  "insights",
  "notes",
  "papers",
  "ideas",
  "tasks",
  "topics",
  "focus",
  "feeds",
] as const;

/** Views that support deep-link item selection via `/[view]/[itemId]`. */
export const ENTITY_VIEWS: readonly AppView[] = [
  "papers",
  "ideas",
  "notes",
  "topics",
  "tasks",
] as const;

// ---------------------------------------------------------------------------
// ParsedRoute
// ---------------------------------------------------------------------------

export interface ParsedRoute {
  /** The recognised view name, or `null` when the path is not a valid route. */
  view: AppView | null;
  /** Optional item id segment (second path component). */
  itemId: string | null;
  /** `true` when the path matched a known view. */
  isValid: boolean;
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/**
 * Parse a URL pathname into a typed `ParsedRoute`.
 *
 * Examples:
 * ```
 * parseRoute("/")        → { view: "dashboard", itemId: null, isValid: true }
 * parseRoute("/notes")   → { view: "notes",     itemId: null, isValid: true }
 * parseRoute("/papers/x") → { view: "papers",   itemId: "x",  isValid: true }
 * parseRoute("/unknown") → { view: null,        itemId: null, isValid: false }
 * ```
 */
export function parseRoute(path: string): ParsedRoute {
  const withoutLeadingSlash = path.startsWith("/") ? path.slice(1) : path;
  const normalized = withoutLeadingSlash.endsWith("/") && withoutLeadingSlash.length > 1
    ? withoutLeadingSlash.slice(0, -1)
    : withoutLeadingSlash;

  if (normalized === "add-paper") return { view: "papers", itemId: null, isValid: true };

  if (normalized === "") {
    return { view: "dashboard", itemId: null, isValid: true };
  }

  const parts = normalized.split("/");
  const viewStr = parts[0];
  const itemId = parts[1] ?? null;

  if (
    viewStr && isValidView(viewStr) &&
    (parts.length === 1 || (parts.length === 2 && itemId && ENTITY_VIEWS.includes(viewStr)))
  ) {
    return { view: viewStr, itemId, isValid: true };
  }

  return { view: null, itemId: null, isValid: false };
}

/** Type guard — returns `true` when `view` is one of the recognised view names. */
export function isValidView(view: string): view is AppView {
  return (VALID_VIEWS as readonly string[]).includes(view);
}

/**
 * Key written by `public/404.html` before it force-redirects to `/`.
 *
 * Hosts without SPA fallback (or transient misconfig) serve 404.html for deep
 * links; that page stores the attempted path here, then full-navigates to `/`.
 * Restoring it on boot converts that forced reload into a soft route recovery
 * so the user lands on the view they asked for instead of the dashboard.
 */
export const REDIRECT_PATH_STORAGE_KEY = "redirectPath";

/**
 * If `404.html` stashed a deep-link path, replace the current URL with it
 * (no second document load). Returns the restored path, or `null` when there
 * was nothing safe to restore.
 */
export function restoreRedirectPath(
  storage: Pick<Storage, "getItem" | "removeItem"> | null = typeof sessionStorage !== "undefined"
    ? sessionStorage
    : null,
  loc: Pick<Location, "pathname" | "search" | "hash"> | null = typeof window !== "undefined"
    ? window.location
    : null,
  historyApi: Pick<History, "replaceState"> | null = typeof window !== "undefined"
    ? window.history
    : null,
): string | null {
  if (!storage || !loc || !historyApi) return null;

  let raw: string | null;
  try {
    raw = storage.getItem(REDIRECT_PATH_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;

  try {
    storage.removeItem(REDIRECT_PATH_STORAGE_KEY);
  } catch {
    // Still attempt restore even if remove fails (private mode quirks).
  }

  // Only same-origin relative paths — reject protocol-relative / open redirects.
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("://")) {
    return null;
  }

  const current = `${loc.pathname}${loc.search}${loc.hash}`;
  if (raw === current) return raw;

  historyApi.replaceState(null, "", raw);
  return raw;
}

// ---------------------------------------------------------------------------
// Selection hydration (deep-link entity resolution)
// ---------------------------------------------------------------------------

export interface RouteDataSnapshot {
  papers: Paper[];
  papersLoading: boolean;
  selectedPaper?: Paper | null;
  ideas: Idea[];
  ideasLoading: boolean;
  notes: Note[];
  notesLoading: boolean;
  topics: TopicWithCounts[];
  topicsLoading: boolean;
  tasks: Task[];
  tasksLoading: boolean;
}

export interface RouteSelectionSetters {
  setSelectedPaper: (p: Paper | null) => void;
  setSelectedIdea: (i: Idea | null) => void;
  setSelectedNote: (n: Note | null) => void;
  setSelectedTopic: (t: TopicWithCounts | null) => void;
  setSelectedTask: (t: Task | null) => void;
}

/**
 * Attempt to select (hydrate) the entity referenced by a deep-link route once
 * the relevant data has finished loading.
 *
 * **Contract:**
 * 1. If the route has no `itemId`, or is invalid, this is a no-op.
 * 2. If the relevant data is still loading, the function returns early (the
 *    caller must re-invoke when loading finishes).
 * 3. When data is ready and the item is found, the corresponding setter is
 *    called with the entity.
 * 4. Keep an already resolved paper for the same route when it is outside
 *    the list window. Otherwise clear a selection not found in loaded data.
 *
 * This is a **pure function** (takes data + setters) so it can be tested
 * without a React environment.
 */
export function selectEntityForRoute(
  route: ParsedRoute,
  data: RouteDataSnapshot,
  setters: RouteSelectionSetters,
): void {
  if (!route.isValid || !route.itemId || !route.view) return;

  const { view, itemId } = route;

  switch (view) {
    case "papers": {
      if (data.papersLoading) return;
      setters.setSelectedPaper(
        data.papers.find((p) => p.id === itemId) ??
          (data.selectedPaper?.id === itemId ? data.selectedPaper : null),
      );
      break;
    }
    case "ideas": {
      if (data.ideasLoading) return;
      setters.setSelectedIdea(
        data.ideas.find((i) => i.id === itemId) ?? null,
      );
      break;
    }
    case "notes": {
      if (data.notesLoading) return;
      setters.setSelectedNote(
        data.notes.find((n) => n.id === itemId) ?? null,
      );
      break;
    }
    case "topics": {
      if (data.topicsLoading) return;
      setters.setSelectedTopic(data.topics.find((t) => t.id === itemId) ?? null);
      break;
    }
    case "tasks": {
      if (data.tasksLoading) return;
      setters.setSelectedTask(
        data.tasks.find((t) => t.id === itemId) ?? null,
      );
      break;
    }
    // dashboard, focus — no item-level selection
  }
}
