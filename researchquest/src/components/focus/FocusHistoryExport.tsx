import { useEffect, useRef, useState } from "react";
import { useShellStore } from "../../store/shellStore";
import { Button } from "../ui/button";
import { focusExportDay, focusExportRange, readFocusExport, type ExportedFocusSession, type FocusExportRange } from "./focusHistoryExportData";

interface Preview {
  range: FocusExportRange;
  rows: ExportedFocusSession[];
}

export function FocusHistoryExport({ owner }: { owner: string | undefined }) {
  const [from, setFrom] = useState(focusExportDay);
  const [to, setTo] = useState(focusExportDay);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const active = useRef<AbortController | null>(null);
  const locked = useRef(false);
  const range = focusExportRange(from, to);
  const isCurrent = (controller: AbortController) =>
    active.current === controller && !controller.signal.aborted &&
    useShellStore.getState().user?.id === owner;

  useEffect(() => () => active.current?.abort(), []);
  function clear() {
    active.current?.abort();
    active.current = null;
    locked.current = false;
    setPreview(null);
    setBusy(false);
    setMessage("");
  }

  async function load() {
    if (!owner || !range || locked.current || useShellStore.getState().user?.id !== owner) return;
    clear();
    const controller = new AbortController();
    active.current = controller;
    locked.current = true;
    setBusy(true);
    try {
      const rows = await readFocusExport(owner, range, controller.signal);
      if (isCurrent(controller)) setPreview({ range, rows });
    } catch {
      if (isCurrent(controller)) setMessage("Could not read complete Focus history. Try again. No file was downloaded.");
    } finally {
      if (isCurrent(controller)) { locked.current = false; setBusy(false); }
    }
  }

  async function save() {
    const controller = active.current;
    if (!preview || !controller || locked.current || !isCurrent(controller)) return;
    locked.current = true;
    setBusy(true);
    try {
      const { downloadFile } = await import("../../utils/export");
      if (!isCurrent(controller)) return;
      downloadFile(JSON.stringify({
        version: 1,
        kind: "researchquest-focus-history",
        range: preview.range,
        sessions: preview.rows,
      }, null, 2), `focus-history-${preview.range.from}-${preview.range.to}.json`, "application/json");
      setMessage("Focus history exported.");
    } catch {
      if (isCurrent(controller)) setMessage("Could not download Focus history. Try again.");
    } finally {
      if (isCurrent(controller)) { locked.current = false; setBusy(false); }
    }
  }

  return (
    <details className="rounded-surface border border-border-subtle bg-bg-surface p-4" onToggle={event => {
      if (!event.currentTarget.open) clear();
    }}>
      <summary className="cursor-pointer font-semibold text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">Export Focus history</summary>
      <div className="mt-3 space-y-3">
        <p className="text-small text-text-secondary">Choose inclusive dates in this device’s time zone. Only recorded sessions for your account are included; target titles and private content are not exported.</p>
        <form className="space-y-3" onSubmit={event => { event.preventDefault(); void load(); }}>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label className="min-w-0 text-small font-medium text-text-primary">
              From date
              <input type="date" className="mt-1 block w-full min-w-0 rounded-control border border-border-subtle bg-bg-base p-2 text-text-primary" required value={from} onChange={event => { clear(); setFrom(event.target.value); }} />
            </label>
            <label className="min-w-0 text-small font-medium text-text-primary">
              Through date
              <input type="date" className="mt-1 block w-full min-w-0 rounded-control border border-border-subtle bg-bg-base p-2 text-text-primary" required value={to} min={from} onChange={event => { clear(); setTo(event.target.value); }} />
            </label>
          </div>
          {!range && <p role="status" className="text-small text-text-secondary">Choose a valid start and end date in order.</p>}
          <Button type="submit" variant="outline" disabled={!owner || !range || busy}>{busy ? "Working…" : "Preview Focus history"}</Button>
        </form>
        {preview && (
          <div className="space-y-2 text-small">
            <p role="status" className="text-text-primary">{preview.rows.length} recorded sessions · {Math.floor(preview.rows.reduce((sum, row) => sum + row.duration_seconds, 0) / 60)} min</p>
            {preview.rows.length > 0 && (
              <ul className="max-h-48 space-y-1 overflow-y-auto text-text-secondary" tabIndex={0} aria-label="Focus history preview">
                {preview.rows.slice(0, 10).map(row => <li key={row.id}>{new Date(row.completed_at).toLocaleString()} · {row.target_type ?? "Free focus"} · {row.duration_seconds} seconds</li>)}
              </ul>
            )}
            {preview.rows.length > 10 && <p className="text-text-secondary">First 10 shown; the file includes all matching sessions.</p>}
            <Button type="button" onClick={() => void save()} disabled={busy}>Download Focus history JSON</Button>
          </div>
        )}
        <p role="status" className="text-small text-text-secondary">{message}</p>
      </div>
    </details>
  );
}
