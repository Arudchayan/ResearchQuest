import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  BULK_PAGE_SIZE,
  CONNECTED_KINDS,
  PAGE_SIZE,
  PREVIEW_SIZE,
  clearOtherStartingPoints,
  fetchLinkPage,
  fetchStartingPaperId,
  fetchTopicPaperReferences,
  updateTopicLink,
  type ConnectedItem,
  type LinkMeta,
  type ConnectedKind,
  type PaperReference,
} from "../lib/topicConnectedWork";
import type { TopicPaperRole } from "../types/database";

export interface ConnectedCategory {
  status: "loading" | "ready" | "error";
  items: ConnectedItem[];
  /** Exact number of links in this category (not just the loaded rows). */
  total: number;
  error: string | null;
  /** True while an extra page is being appended to an already-shown list. */
  loadingMore: boolean;
  moreError: string | null;
  meta: Record<string, LinkMeta>;
  /** False before the database can store rationales and pins. */
  extended: boolean;
}

export type ConnectedWorkState = Record<ConnectedKind, ConnectedCategory>;

export interface PaperReferenceState {
  status: "idle" | "loading" | "ready" | "error";
  /** Paper id -> notes in this topic that reference it. */
  byPaper: Record<string, PaperReference[]>;
}

const LOADING: ConnectedCategory = {
  status: "loading",
  items: [],
  total: 0,
  error: null,
  loadingMore: false,
  moreError: null,
  meta: {},
  extended: false,
};

const INITIAL_REFERENCES: PaperReferenceState = { status: "idle", byPaper: {} };

function initialState(): ConnectedWorkState {
  return { notes: LOADING, papers: LOADING, ideas: LOADING };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Unable to load linked work. Please try again.";
}

interface Options {
  topicId: string;
  userId: string | null;
  /** Stored link counts; a mismatch with a loaded category triggers a quiet refresh. */
  counts: Record<ConnectedKind, number>;
}

/** Which of the loaded papers are referenced from this topic's own notes. */
function usePaperReferences(
  scope: string,
  topicId: string,
  state: ConnectedWorkState,
): PaperReferenceState {
  const [references, setReferences] = useState<{ scope: string; value: PaperReferenceState }>(
    () => ({ scope, value: INITIAL_REFERENCES }),
  );
  const request = useRef(0);
  const paperIdsKey = state.papers.items.map((paper) => paper.id).join(",");
  const notesTotal = state.notes.total;
  const ready = state.notes.status === "ready" && state.papers.status === "ready";

  useEffect(() => {
    const current = ++request.current;
    const paperIds = paperIdsKey ? paperIdsKey.split(",") : [];
    if (!ready || paperIds.length === 0 || notesTotal === 0) {
      setReferences({ scope, value: INITIAL_REFERENCES });
      return;
    }
    setReferences({ scope, value: { status: "loading", byPaper: {} } });
    fetchTopicPaperReferences(topicId, paperIds).then(
      (byPaper) => {
        if (current === request.current) setReferences({ scope, value: { status: "ready", byPaper } });
      },
      () => {
        if (current === request.current) setReferences({ scope, value: { status: "error", byPaper: {} } });
      },
    );
    return () => {
      request.current += 1;
    };
  }, [notesTotal, paperIdsKey, ready, scope, topicId]);

  return references.scope === scope ? references.value : INITIAL_REFERENCES;
}

interface LinkWrites {
  topicId: string;
  userId: string | null;
  scopeRef: { readonly current: string };
  stateRef: { readonly current: ConnectedWorkState };
  patch: (scope: string, kind: ConnectedKind, next: Partial<ConnectedCategory> | ((current: ConnectedCategory) => Partial<ConnectedCategory>)) => void;
  reload: (kind: ConnectedKind, options?: { quiet?: boolean }) => Promise<void>;
}

/** Topic-local writes on a link: role, rationale and pin. */
function useLinkWrites({ topicId, userId, scopeRef, stateRef, patch, reload }: LinkWrites) {
  // Field ownership is local to the active topic/owner generation.
  const fieldWrites = useRef(new Map<string, symbol>());
  // Keep one confirmed baseline and a request tail per paper/field while
  // writes overlap. In particular, a second Role change cannot send before
  // the first settles or inherit its unconfirmed optimistic value.
  const fieldQueues = useRef(new Map<string, { tail: Promise<void>; confirmed: LinkMeta }>());
  const linkLifetimes = useRef(new Map<string, number>());
  const generation = useRef(0);
  useLayoutEffect(() => {
    const writes = fieldWrites.current;
    const queues = fieldQueues.current;
    const lifetimes = linkLifetimes.current;
    return () => {
      generation.current += 1;
      writes.clear();
      queues.clear();
      lifetimes.clear();
    };
  }, [topicId, userId]);

  // Unlink retires the old lifetime immediately. An Undo or a fresh attachment
  // with the same paper ID is a different link and gets independent queues.
  const retireLink = useCallback((itemId: string) => {
    linkLifetimes.current.set(itemId, (linkLifetimes.current.get(itemId) ?? 0) + 1);
    for (const field of ["role", "memo"] as const) {
      const key = JSON.stringify([itemId, field]);
      fieldWrites.current.delete(key);
      fieldQueues.current.delete(key);
    }
  }, []);

  /** Saves a link's role or rationale, showing it at once and rolling back on failure. */
  const setLink = useCallback(
    async (itemId: string, change: { role?: TopicPaperRole | null; memo?: string | null }) => {
      const requestScope = JSON.stringify([userId, topicId]);
      if (!userId || scopeRef.current !== requestScope) return false;
      const requestGeneration = generation.current;
      const requestLifetime = linkLifetimes.current.get(itemId) ?? 0;
      const active = () => scopeRef.current === requestScope && generation.current === requestGeneration
        && (linkLifetimes.current.get(itemId) ?? 0) === requestLifetime;
      const previous = stateRef.current.papers.meta[itemId];
      const fields = (["role", "memo"] as const).filter((field) => change[field] !== undefined);
      const token = Symbol();
      const keys = fields.map((field) => JSON.stringify([itemId, field]));
      let release!: () => void;
      const done = new Promise<void>((resolve) => { release = resolve; });
      const predecessors: Promise<void>[] = [];
      const lanes = keys.map((key) => {
        let lane = fieldQueues.current.get(key);
        if (lane) {
          predecessors.push(lane.tail);
          lane.tail = done;
        } else {
          lane = { tail: done, confirmed: { ...previous } };
          fieldQueues.current.set(key, lane);
        }
        fieldWrites.current.set(key, token);
        return lane;
      });
      const confirmedRole = () => lanes[fields.indexOf("role")]?.confirmed.role;
      const confirmedMemo = () => lanes[fields.indexOf("memo")]?.confirmed.memo;
      patch(requestScope, "papers", ({ meta }) => {
        const next = { ...meta[itemId] };
        if (change.role !== undefined) next.role = change.role ?? undefined;
        if (change.memo !== undefined) next.memo = change.memo ?? undefined;
        return { meta: { ...meta, [itemId]: next } };
      });
      try {
        if (predecessors.length) {
          await Promise.all(predecessors);
          // Do not dispatch a queued write from a retired owner/topic or an
          // unlinked paper. Already-issued writes still settle independently.
          if (!active() || !stateRef.current.papers.items.some((item) => item.id === itemId)) return false;
        }
        await updateTopicLink("papers", topicId, itemId, userId, change);
        for (const [index, field] of fields.entries()) {
          const lane = lanes[index]!;
          if (field === "role") lane.confirmed.role = change.role ?? undefined;
          else lane.confirmed.memo = change.memo ?? undefined;
          // The field's latest optimistic value is now confirmed. Keep its
          // queue alive until the follow-up transfer finishes, but don't
          // treat this confirmed value as a pending edit.
          const key = keys[index]!;
          if (fieldWrites.current.get(key) === token) fieldWrites.current.delete(key);
        }
        if (change.role === "starting_point" && active()) {
          try {
            const cleared = await clearOtherStartingPoints(topicId, itemId, userId);
            if (cleared.length > 0 && active()) {
              const pendingRoles = new Set<string>();
              for (const id of cleared) {
                const key = JSON.stringify([id, "role"]);
                // The server confirmed this transfer, even if an optimistic
                // edit is hiding the old starting point in the visible row.
                const lane = fieldQueues.current.get(key);
                if (lane?.confirmed.role === "starting_point") delete lane.confirmed.role;
                if (fieldWrites.current.has(key)) pendingRoles.add(id);
              }
              patch(requestScope, "papers", ({ meta }) => {
                const without = { ...meta };
                for (const id of cleared) {
                  if (!pendingRoles.has(id) && without[id]?.role === "starting_point") without[id] = { ...without[id], role: undefined };
                }
                return { meta: without };
              });
              toast.info("The starting point moved to this paper.");
            }
          } catch (error) {
            if (active()) toast.error(messageOf(error));
          }
        }
        return true;
      } catch (error) {
        if (!active()) return false;
        // Roll back only the failed fields this write still owns, merging into
        // the latest category so independent rows and concurrent fields survive.
        const ownsRole = fieldWrites.current.get(JSON.stringify([itemId, "role"])) === token;
        const ownsMemo = fieldWrites.current.get(JSON.stringify([itemId, "memo"])) === token;
        patch(requestScope, "papers", ({ meta }) => {
          const current = meta[itemId];
          if (!current) return {}; // The link may have been removed or reloaded.
          const restored = { ...current };
          if (ownsRole && current.role === (change.role ?? undefined)) {
            const role = confirmedRole();
            if (role === undefined) delete restored.role;
            else restored.role = role;
          }
          if (ownsMemo && current.memo === (change.memo ?? undefined)) {
            const memo = confirmedMemo();
            if (memo === undefined) delete restored.memo;
            else restored.memo = memo;
          }
          return { meta: { ...meta, [itemId]: restored } };
        });
        toast.error(messageOf(error));
        return false;
      } finally {
        for (const key of keys) {
          if (fieldWrites.current.get(key) === token) fieldWrites.current.delete(key);
          if (fieldQueues.current.get(key)?.tail === done) fieldQueues.current.delete(key);
        }
        release();
      }
    },
    [patch, scopeRef, stateRef, topicId, userId],
  );

  /** Pins or unpins a link, then re-reads the category so it takes its stored place. */
  const setPin = useCallback(
    async (kind: ConnectedKind, itemId: string, pinnedAt: string | null) => {
      if (!userId) return false;
      try {
        await updateTopicLink(kind, topicId, itemId, userId, { pinned_at: pinnedAt });
      } catch (error) {
        toast.error(messageOf(error));
        return false;
      }
      await reload(kind, { quiet: true });
      return true;
    },
    [reload, topicId, userId],
  );

  return { setLink, setPin, retireLink };
}

/**
 * Per-category connected-work loader for a topic. Each category loads, pages,
 * fails and retries independently so one slow or failed query never resets the
 * others, and the first paint only ever requests a small preview page.
 */
export function useTopicConnectedWork({ topicId, userId, counts }: Options) {
  const scope = JSON.stringify([userId, topicId]);
  const [held, setHeld] = useState<{ scope: string; state: ConnectedWorkState }>(
    () => ({ scope, state: initialState() }),
  );
  const state = held.scope === scope ? held.state : initialState();

  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const stateRef = useRef(state);
  stateRef.current = state;
  const requests = useRef<Record<ConnectedKind, number>>({ notes: 0, papers: 0, ideas: 0 });

  const patch = useCallback(
    (requestScope: string, kind: ConnectedKind, next: Partial<ConnectedCategory> | ((current: ConnectedCategory) => Partial<ConnectedCategory>)) => {
      if (scopeRef.current !== requestScope) return;
      setHeld((previous) => {
        const base = previous.scope === requestScope ? previous.state : initialState();
        if (scopeRef.current !== requestScope) return previous;
        const update = typeof next === "function" ? next(base[kind]) : next;
        return {
          scope: requestScope,
          state: { ...base, [kind]: { ...base[kind], ...update } },
        };
      });
    },
    [],
  );

  /** Fetches the first `target` links of a category in bounded pages. */
  const fetchHead = useCallback(
    async (kind: ConnectedKind, target: number) => {
      const items: ConnectedItem[] = [];
      const meta: Record<string, LinkMeta> = {};
      let total = 0;
      let extended = true;
      while (items.length < Math.max(target, 1)) {
        const wanted = Math.min(BULK_PAGE_SIZE, Math.max(target, 1) - items.length);
        const page = await fetchLinkPage(kind, topicId, items.length, wanted);
        total = page.total;
        extended = page.extended;
        Object.assign(meta, page.meta);
        const seen = new Set(items.map((item) => item.id));
        items.push(...page.items.filter((item) => !seen.has(item.id)));
        if (page.items.length === 0 || items.length >= total) break;
      }
      if (items.length < total) {
        // Pins can fill the page, hiding the newest link; the starting paper
        // can be anywhere.
        if (items.every((item) => meta[item.id]?.pinnedAt)) {
          Object.assign(meta, (await fetchLinkPage(kind, topicId, 0, 1, false)).meta);
        }
        if (kind === "papers" && !Object.values(meta).some((link) => link.role === "starting_point")) {
          const start = await fetchStartingPaperId(topicId);
          if (start) meta[start] = { ...meta[start], role: "starting_point" };
        }
      }
      return { items, total, meta, extended };
    },
    [topicId],
  );

  /**
   * (Re)loads one category only. `quiet` keeps the visible rows (and however
   * many were already expanded) on screen instead of showing a skeleton.
   */
  const reload = useCallback(
    async (kind: ConnectedKind, { quiet = false }: { quiet?: boolean } = {}) => {
      if (!userId) return;
      const requestScope = scopeRef.current;
      const request = ++requests.current[kind];
      const target = quiet
        ? Math.max(stateRef.current[kind].items.length, PREVIEW_SIZE)
        : PREVIEW_SIZE;
      if (!quiet) patch(requestScope, kind, { ...LOADING });
      try {
        const head = await fetchHead(kind, target);
        if (request !== requests.current[kind]) return;
        patch(requestScope, kind, {
          status: "ready",
          items: head.items,
          total: head.total,
          meta: head.meta,
          extended: head.extended,
          error: null,
          loadingMore: false,
          moreError: null,
        });
      } catch (error) {
        if (request !== requests.current[kind]) return;
        if (quiet && stateRef.current[kind].status === "ready") return;
        patch(requestScope, kind, { ...LOADING, status: "error", error: messageOf(error) });
      }
    },
    [fetchHead, patch, userId],
  );

  const reloadAll = useCallback(() => {
    for (const kind of CONNECTED_KINDS) void reload(kind);
  }, [reload]);

  /** Appends the next explicit page (or every remaining row) to a category. */
  const loadMore = useCallback(
    async (kind: ConnectedKind, { all = false }: { all?: boolean } = {}) => {
      const current = stateRef.current[kind];
      if (!userId || current.status !== "ready" || current.loadingMore) return;
      if (current.items.length >= current.total) return;
      const requestScope = scopeRef.current;
      const request = ++requests.current[kind];
      patch(requestScope, kind, { loadingMore: true, moreError: null });
      try {
        const items = [...current.items];
        const meta = { ...current.meta };
        let total = current.total;
        do {
          const page = await fetchLinkPage(
            kind,
            topicId,
            items.length,
            all ? BULK_PAGE_SIZE : PAGE_SIZE,
          );
          if (request !== requests.current[kind]) return;
          total = page.total;
          Object.assign(meta, page.meta);
          const seen = new Set(items.map((item) => item.id));
          const fresh = page.items.filter((item) => !seen.has(item.id));
          items.push(...fresh);
          if (page.items.length === 0) break;
        } while (all && items.length < total);
        patch(requestScope, kind, { items, total, meta, loadingMore: false });
      } catch (error) {
        if (request !== requests.current[kind]) return;
        patch(requestScope, kind, { loadingMore: false, moreError: messageOf(error) });
      }
    },
    [patch, topicId, userId],
  );

  const loadAll = useCallback((kind: ConnectedKind) => loadMore(kind, { all: true }), [loadMore]);

  const { setLink, setPin, retireLink } = useLinkWrites({ topicId, userId, scopeRef, stateRef, patch, reload });

  /** Drops a row locally after it was unlinked, without refetching. */
  const removeItem = useCallback(
    (kind: ConnectedKind, itemId: string) => {
      if (scopeRef.current !== scope) return;
      if (kind === "papers") retireLink(itemId);
      const current = stateRef.current[kind];
      const meta = { ...current.meta };
      delete meta[itemId];
      patch(scopeRef.current, kind, {
        items: current.items.filter((item) => item.id !== itemId),
        total: Math.max(0, current.total - (current.items.some((item) => item.id === itemId) ? 1 : 0)),
        meta,
      });
    },
    [patch, retireLink, scope],
  );

  // Initial load for a topic/user: every category starts independently.
  useEffect(() => {
    if (!userId) return;
    const requestSnapshot = requests.current;
    for (const kind of CONNECTED_KINDS) void reload(kind);
    return () => {
      for (const kind of CONNECTED_KINDS) requestSnapshot[kind] += 1;
    };
  }, [reload, scope, userId]);

  // Links changed elsewhere (counts are the source of truth): refresh quietly.
  useEffect(() => {
    for (const kind of CONNECTED_KINDS) {
      const current = stateRef.current[kind];
      if (current.status === "ready" && current.total !== counts[kind]) {
        void reload(kind, { quiet: true });
      }
    }
    // Only count changes should trigger this; totals are read through the ref.
  }, [counts.notes, counts.papers, counts.ideas]);

  const referenceState = usePaperReferences(scope, topicId, state);

  return {
    state,
    references: referenceState,
    reload,
    reloadAll,
    loadMore,
    loadAll,
    removeItem,
    setLink,
    setPin,
    loading: Boolean(userId) && CONNECTED_KINDS.some((kind) => state[kind].status === "loading"),
  };
}
