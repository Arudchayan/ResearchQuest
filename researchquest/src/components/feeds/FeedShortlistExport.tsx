import { useLayoutEffect, useRef, useState } from "react";
import type { FeedItem, FeedSource } from "../../types/database";
import type { FeedFilters } from "../../lib/feedFilters";
import { useShellStore } from "../../store/shellStore";
import { Button } from "../ui/button";
import { buildFeedShortlist } from "./feedShortlistData";

const EMPTY_IDS: ReadonlySet<string> = new Set();

export function useFeedShortlist({ owner, filters, items, sources, sourcesLoaded, blocked, loadingOlder }: {
  owner: string | undefined;
  filters: FeedFilters;
  items: readonly FeedItem[];
  sources: readonly FeedSource[];
  sourcesLoaded: boolean;
  blocked: boolean;
  loadingOlder: boolean;
}) {
  const scope = JSON.stringify([owner, filters]);
  const [selection, setSelection] = useState<{ scope: string; ids: ReadonlySet<string> }>({ scope, ids: EMPTY_IDS });
  const [includeAnnotations, setIncludeAnnotations] = useState(false);
  const [reviewed, setReviewed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const generation = useRef(0);
  const downloading = useRef(false);
  const selectedIds = selection.scope === scope && !blocked ? selection.ids : EMPTY_IDS;
  const projection = buildFeedShortlist({ owner, filters, selectedIds, items, sources, sourcesLoaded, includeAnnotations });
  const json = projection && !blocked && !loadingOlder ? JSON.stringify(projection, null, 2) : null;
  const ready = Boolean(json && reviewed === json);
  const latest = useRef({ scope, json, ready });
  useLayoutEffect(() => { latest.current = { scope, json, ready }; }, [scope, json, ready]);
  useLayoutEffect(() => () => { generation.current++; }, []);

  function resetReview() {
    generation.current++;
    downloading.current = false;
    setReviewed(null);
    setBusy(false);
    setMessage("");
  }
  function clear() {
    resetReview();
    setSelection({ scope, ids: EMPTY_IDS });
    setIncludeAnnotations(false);
  }
  // A filter/owner transition or first-page refresh invalidates selection;
  // load older alone is allowed to retain a matching set.
  useLayoutEffect(() => {
    if (selection.scope !== scope || (blocked && selection.ids.size)) clear();
    // The scope and blocked flag are the invalidation signals; clear captures the current scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, blocked, selection.scope, selection.ids.size]);
  useLayoutEffect(() => {
    if (reviewed && (!json || reviewed !== json)) resetReview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [json, reviewed]);

  function toggle(id: string) {
    if (blocked || loadingOlder || !owner || useShellStore.getState().user?.id !== owner) return;
    if (!items.some(item => item.id === id && item.user_id === owner)) return;
    resetReview();
    if (selectedIds.size === 1 && selectedIds.has(id)) setIncludeAnnotations(false);
    setSelection(previous => {
      const ids = new Set(previous.scope === scope ? previous.ids : EMPTY_IDS);
      if (!ids.delete(id)) ids.add(id);
      return { scope, ids };
    });
  }
  function setAnnotations(value: boolean) {
    resetReview();
    setIncludeAnnotations(value);
  }
  function preview() {
    if (json && useShellStore.getState().user?.id === owner) {
      resetReview();
      setReviewed(json);
    }
  }
  async function download() {
    if (!ready || !reviewed || downloading.current || useShellStore.getState().user?.id !== owner) return;
    const turn = generation.current;
    const snapshot = reviewed;
    downloading.current = true;
    setBusy(true);
    try {
      const { downloadFile } = await import("../../utils/export");
      if (generation.current !== turn || useShellStore.getState().user?.id !== owner ||
        latest.current.scope !== scope || !latest.current.ready || latest.current.json !== snapshot) return;
      downloadFile(snapshot, "researchquest-feed-shortlist.json", "application/json");
      setMessage("Shortlist downloaded.");
    } catch {
      if (generation.current === turn) setMessage("Could not download the shortlist. Try again.");
    } finally {
      if (generation.current === turn) {
        downloading.current = false;
        setBusy(false);
      }
    }
  }

  return { selectedIds, toggle, clear, includeAnnotations, setAnnotations, preview, download, busy, message,
    canPreview: Boolean(json), ready, reviewed: ready ? reviewed : null,
    staleSelection: selectedIds.size > 0 && !projection,
  };
}

export function FeedShortlistExport({ shortlist, filters }: {
  shortlist: ReturnType<typeof useFeedShortlist>;
  filters: FeedFilters;
}) {
  const count = shortlist.selectedIds.size;
  return (
    <section aria-label="Reviewed lead shortlist" className="mb-3 space-y-3 rounded-surface border border-border-subtle bg-bg-surface p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-small font-medium text-text-primary" role="status">{count} selected for shortlist</p>
        <Button type="button" size="sm" variant="outline" onClick={shortlist.preview} disabled={!shortlist.canPreview || shortlist.busy}>Preview shortlist export</Button>
        {count > 0 && <Button type="button" size="sm" variant="outline" onClick={shortlist.clear}>Clear shortlist</Button>}
      </div>
      <p className="text-caption text-text-secondary">Select individual leads below. Only selected, loaded matching IDs, titles, types, statuses and source attribution are exported by default. Private triage annotations are excluded unless you opt in. Search text, source settings, raw payloads and authentication data are never exported.</p>
      {count > 0 && (
        <label className="flex items-center gap-2 text-small text-text-primary">
          <input type="checkbox" checked={shortlist.includeAnnotations} onChange={event => shortlist.setAnnotations(event.target.checked)} />
          Include private triage notes and dismissal reasons
        </label>
      )}
      {shortlist.staleSelection && <p role="status" className="text-small text-text-secondary">Some selected leads no longer match. Clear the shortlist and select again before exporting.</p>}
      {shortlist.reviewed && (
        <div className="min-w-0 space-y-2 rounded-control border border-border-subtle p-3">
          <p className="text-small font-semibold text-text-primary">Review exactly what will be downloaded</p>
          {filters.q.trim() && <p className="break-words text-caption text-text-secondary">Current search: {filters.q} (search text stays here, not in the file).</p>}
          <pre tabIndex={0} aria-label="Shortlist export preview" className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-control bg-bg-base p-2 text-caption text-text-secondary">{shortlist.reviewed}</pre>
          <Button type="button" size="sm" onClick={() => void shortlist.download()} disabled={shortlist.busy}>Download shortlist JSON</Button>
        </div>
      )}
      {shortlist.message && <p role="status" className="text-small text-text-secondary">{shortlist.message}</p>}
    </section>
  );
}
