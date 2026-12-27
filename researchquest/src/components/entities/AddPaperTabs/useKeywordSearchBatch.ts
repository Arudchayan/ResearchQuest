import { useCallback, useEffect, useRef, useState } from "react";
import { useAppStore } from "../../../store/appStore";
import type { CrossrefPaper } from "../../../types/database";
import {
  MAX_KEYWORD_BATCH, keywordPaperKey, knownKeywordPaper, saveKeywordBatch,
  type BatchAdd, type BatchChoice, type BatchReceipt,
} from "./keywordBatch";

type Scope = { owner: string; view: ReturnType<typeof useAppStore.getState>["currentView"] };
type Session = {
  scope: Scope;
  selected: Map<string, BatchChoice>;
  ids: Map<string, string>;
  report: Map<string, BatchReceipt>;
  busy: boolean;
};

const sameScope = (state: ReturnType<typeof useAppStore.getState>, scope: Scope) =>
  state.user?.id === scope.owner && state.currentView === scope.view;

/** Session-local, explicit selection. Retire on any owner/view transition
 * (including ABA), cancel or query change. An already issued batch is not
 * cancellable; don't deliver its receipt into a later selection. */
export function useKeywordSearchBatch(add?: BatchAdd) {
  const [session, setSession] = useState<Session | null>(null);
  const [pending, setPending] = useState(false);
  const current = useRef<Session | null>(null);
  const unsubscribe = useRef<(() => void) | null>(null);
  const flight = useRef(false);
  const mounted = useRef(true);
  const owner = useAppStore(state => state.user?.id);
  const library = useAppStore(state => state.papers);
  const createReadingTasks = useAppStore(state => state.user?.auto_create_reading_tasks !== false);

  const publish = useCallback((next: Session | null) => {
    current.current = next;
    if (mounted.current) setSession(next);
  }, []);

  const retire = useCallback(() => {
    unsubscribe.current?.();
    unsubscribe.current = null;
    publish(null);
  }, [publish]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      current.current = null;
      unsubscribe.current?.();
      unsubscribe.current = null;
    };
  }, []);

  const start = useCallback(() => {
    if (!add || flight.current || current.current) return;
    const state = useAppStore.getState();
    if (!state.user?.id) return;
    const scope = { owner: state.user.id, view: state.currentView };
    unsubscribe.current = useAppStore.subscribe(next => {
      if (!sameScope(next, scope)) retire();
    });
    publish({ scope, selected: new Map(), ids: new Map(), report: new Map(), busy: false });
  }, [add, publish, retire]);

  const toggle = useCallback((paper: CrossrefPaper) => {
    const active = current.current;
    const state = useAppStore.getState();
    if (!active || active.busy || !sameScope(state, active.scope)) return;
    const key = keywordPaperKey(paper);
    const selected = new Map(active.selected);
    const ids = new Map(active.ids);
    if (selected.has(key)) selected.delete(key);
    else {
      if (selected.size >= MAX_KEYWORD_BATCH || !paper.title.trim() ||
        knownKeywordPaper(paper, state.papers, active.scope.owner)) return;
      const previous = active.report.get(key)?.result.outcome;
      if (previous && previous !== "failed") return;
      const id = ids.get(key) ?? crypto.randomUUID();
      ids.set(key, id);
      selected.set(key, { paper, id });
    }
    publish({ ...active, selected, ids });
  }, [publish]);

  const confirm = useCallback(async () => {
    const active = current.current;
    const state = useAppStore.getState();
    if (!add || !active || active.busy || flight.current || !active.selected.size ||
      !sameScope(state, active.scope)) return;
    const busy = { ...active, busy: true };
    const isCurrent = () => current.current === busy && sameScope(useAppStore.getState(), busy.scope);
    flight.current = true;
    setPending(true);
    publish(busy);
    try {
      const result = await saveKeywordBatch([...busy.selected.values()], state.papers, busy.scope.owner, add, isCurrent);
      if (!result || !isCurrent()) return;
      const report = new Map([...busy.report, ...result]);
      const selected = new Map([...busy.selected].filter(([key]) => result.get(key)?.result.outcome === "failed"));
      publish({ ...busy, busy: false, report, selected });
    } finally {
      flight.current = false;
      if (mounted.current) setPending(false);
    }
  }, [add, publish]);

  const statusFor = (paper: CrossrefPaper): string | null => {
    const outcome = session?.report.get(keywordPaperKey(paper))?.result.outcome;
    if (outcome === "imported") return "Saved";
    if (outcome === "existing" || (owner && knownKeywordPaper(paper, library, owner))) return "Already in library";
    if (outcome === "invalid" || !paper.title.trim()) return "Cannot save this record";
    return null;
  };

  return {
    enabled: !!add && !!owner, pending, session, start, retire, toggle, confirm, statusFor, createReadingTasks,
  };
}

export type KeywordSearchBatch = ReturnType<typeof useKeywordSearchBatch>;
