import { Download, Loader2 } from "lucide-react";
import { isDemoMode } from "../../lib/supabase";
import { EntityCheckboxes } from "./EntityCheckboxes";
import { ENTITY_KEYS, type Counts } from "./backupEntities";
import type { useBackupExport } from "./useBackupExport";

interface BackupExportPanelProps {
  backup: ReturnType<typeof useBackupExport>;
  counts: Counts;
}

export function BackupExportPanel({ backup, counts }: BackupExportPanelProps) {
  const { selection, setSelection, busy } = backup;
  const records = ENTITY_KEYS.reduce((total, key) => total + (selection[key] ? counts[key] ?? 0 : 0), 0);
  return <>
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
      <section className="rounded-surface border border-border-subtle bg-bg-elevated p-4">
        <p className="text-small font-medium text-text-primary">Backup contents</p>
        <p className="mt-1 text-small text-text-secondary">
          Your download contains the selected records below{selection.user ? ", your profile and progress" : ""}, plus all topic connections stored for this account.{isDemoMode && Object.values(selection).every(Boolean) ? " Full demo backups also include Projects and Milestones." : ""}
        </p>
        <p className="mt-3 font-mono text-small tabular-nums text-text-primary">
          {records} selected research records
        </p>
      </section>
      <EntityCheckboxes counts={counts} selection={selection} suffix="included" onChange={(key, checked) => setSelection((current) => ({ ...current, [key]: checked }))} />
      <label className="flex min-h-12 items-center gap-3 rounded-control border border-border-subtle bg-bg-base p-3 text-small has-checked:border-border-strong has-checked:bg-bg-elevated">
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
      <p role="status" className="w-full text-small text-text-secondary empty:sr-only sm:flex-1">{backup.progress || backup.notice}</p>
      <button type="button" aria-disabled={busy} onClick={() => void backup.run()} className="inline-flex min-h-10 items-center gap-2 rounded-control bg-primary-500 px-4 py-2 text-small font-medium text-bg-surface transition-colors hover:bg-primary-600 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus aria-disabled:cursor-not-allowed aria-disabled:opacity-50">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
        Download Backup <span className="font-mono tabular-nums">({records} records)</span>
      </button>
    </div>
  </>;
}
