import { Download, Loader2 } from "lucide-react";
import { isDemoMode } from "../../lib/supabase";
import { EntityCheckboxes } from "./EntityCheckboxes";
import { countLabel, ENTITY_KEYS, labels, type Counts, type EntityKey } from "./backupEntities";
import { EVERYTHING, type useBackupExport } from "./useBackupExport";

interface BackupExportPanelProps {
  backup: ReturnType<typeof useBackupExport>;
  counts: Counts;
  /** Topic links that will be exported; `null` when not known. */
  connections: number | null;
}

interface SummaryProps {
  backup: ReturnType<typeof useBackupExport>;
  records: number;
  unknown: readonly EntityKey[];
  connections: number | null;
  linksOnly: boolean;
}

/** What the next download will and will not hold. */
function BackupSummary({ backup, records, unknown, connections, linksOnly }: SummaryProps) {
  const { selection, setSelection } = backup;
  const full = selection.user && ENTITY_KEYS.every((key) => selection[key]);
  const leftOut = [
    ...ENTITY_KEYS.filter((key) => !selection[key]).map((key) => labels[key]),
    ...(selection.user ? [] : ["your profile and progress"]),
    ...(full ? [] : ["Projects and Milestones"]),
    "feeds, focus history and API keys (never in a backup)",
  ];
  const preset = (label: string, value: typeof EVERYTHING) => {
    const active = Object.entries(value).every(([key, on]) => selection[key as keyof typeof EVERYTHING] === on);
    return <button type="button" aria-pressed={active} onClick={() => setSelection(value)} className="min-h-10 rounded-control border border-border-moderate px-3 text-small text-text-primary hover:bg-bg-base focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus bg-bg-surface aria-pressed:border-primary-500 aria-pressed:bg-primary-50 aria-pressed:font-semibold aria-pressed:text-primary-500">{label}</button>;
  };
  return (
    <section className="rounded-control bg-bg-elevated p-4">
      <p className="text-small font-medium text-text-primary">Backup contents</p>
      <div role="group" aria-label="Backup presets" className="my-2 flex flex-wrap gap-2">
        {preset("Everything", EVERYTHING)}
        {preset("Research data only", { ...EVERYTHING, user: false })}
      </div>
      <p className="mt-1 text-small text-text-secondary">
        Your download contains the selected records below{selection.user ? ", your profile and progress" : ""}, plus all topic connections stored for this account.{isDemoMode && full ? " Full demo backups also include Projects and Milestones." : ""}
      </p>
      <p className="mt-1 text-small text-text-secondary">Left out: {leftOut.join("; ")}.</p>
      {!selection.user && <p className="mt-1 text-small text-text-secondary">Records still carry your account ID and their full text, so check the file before sharing it. It does not count as a full backup.</p>}
      <p className="mt-3 text-small tabular-nums text-text-primary">
        {records} selected research records · {connections === null ? "topic connection count unavailable" : countLabel(connections, "topic connection", "topic connections")}
      </p>
      {unknown.length > 0 && <p className="mt-1 text-small text-text-secondary">Count unavailable, so not in the total: {unknown.map((key) => labels[key]).join(", ")}.</p>}
      {linksOnly && <p className="mt-1 text-small text-text-primary">Connections only: no records or profile. They restore only where the topic and the linked record already exist.</p>}
    </section>
  );
}

export function BackupExportPanel({ backup, counts, connections }: BackupExportPanelProps) {
  const { selection, setSelection, busy } = backup;
  const records = ENTITY_KEYS.reduce((total, key) => total + (selection[key] ? counts[key] ?? 0 : 0), 0);
  const unknown = ENTITY_KEYS.filter((key) => selection[key] && counts[key] === null);
  const nothingElse = records === 0 && unknown.length === 0 && !selection.user;
  const empty = nothingElse && connections === 0;
  const linksOnly = nothingElse && (connections ?? 0) > 0;
  return <>
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
      <BackupSummary backup={backup} records={records} unknown={unknown} connections={connections} linksOnly={linksOnly} />
      <EntityCheckboxes counts={counts} selection={selection} suffix="included" onChange={(key, checked) => setSelection((current) => ({ ...current, [key]: checked }))} />
      <label className="flex min-h-12 items-center gap-3 rounded-control border border-border-subtle p-3 text-small hover:bg-bg-elevated">
        <input
          type="checkbox"
          checked={selection.user}
          onChange={(event) => setSelection((current) => ({ ...current, user: event.target.checked }))}
          className="h-4 w-4 accent-primary-500 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
        />
        <span className="text-text-primary">Profile and progress <span className="ml-2 text-caption text-text-tertiary">{selection.user ? "included" : "left out"}</span></span>
      </label>
    </div>
    <div className="flex shrink-0 flex-col items-end justify-end gap-3 border-t border-border-subtle px-4 py-3 sm:flex-row sm:items-center sm:px-6">
      <p role="alert" className="w-full text-small text-destructive empty:sr-only sm:flex-1">{backup.message}</p>
      <p role="status" className="w-full text-small text-text-secondary empty:sr-only sm:flex-1">{backup.status}</p>
      {empty && <p id="backup-empty" className="w-full text-small text-text-primary sm:flex-1">Nothing to back up: there are no records in this selection, no profile and no topic connections. Select a record type or Profile and progress.</p>}
      <button type="button" aria-disabled={busy || empty} aria-describedby={empty ? "backup-empty" : undefined} onClick={() => { if (!empty) void backup.run(); }} className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-control bg-primary-500 px-4 py-2 text-small font-medium text-bg-surface transition-colors hover:bg-primary-600 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus aria-disabled:cursor-not-allowed aria-disabled:opacity-50">
        {busy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4 shrink-0" aria-hidden="true" />}
        <span className="tabular-nums">Download Backup ({linksOnly ? "connections only" : `${unknown.length ? "at least " : ""}${records} records`})</span>
      </button>
    </div>
  </>;
}
