import { useState } from "react";
import { compareBackupRows, type DiffCheck } from "../../utils/backupDiff";
import { countLabel } from "./backupEntities";

type Result = Awaited<ReturnType<typeof compareBackupRows>> | "loading" | "failed";

/** Optional, read-only view of how matching records differ. */
export function BackupDiff({ checks, ownerId }: { checks: DiffCheck[]; ownerId: string }) {
  const [result, setResult] = useState<Result>();
  const open = typeof result === "object";
  const toggle = async () => {
    if (result === "loading") return;
    if (open) return setResult(undefined);
    setResult("loading");
    try { setResult(await compareBackupRows(checks, ownerId)); }
    catch { setResult("failed"); }
  };
  return <div className="mt-2 text-small text-text-secondary">
    <button type="button" aria-expanded={open} onClick={() => void toggle()} className="min-h-10 rounded-control border border-border-moderate px-4 font-medium text-text-primary hover:bg-bg-elevated focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">
      {open ? "Hide comparison" : "Compare matching records"}
    </button>
    <p role="status" className="empty:sr-only">{result === "loading" ? "Comparing…"
      : result === "failed" ? "Could not compare. Try again."
      : result && `${countLabel(result.differing, "record differs", "records differ")}, ${result.identical} identical. Current values are kept.${result.differing > result.records.length ? ` Showing the first ${result.records.length}.` : ""}`}</p>
    {typeof result === "object" && <ul className="space-y-3 break-words">{result.records.map((record) => <li key={record.table + record.id}>
      <p className="font-medium text-text-primary">{record.table.replace("_", " ")}: {record.name}</p>
      {record.fields.map(({ field, current, backup }) => <dl key={field} className="mt-1 border-l-2 border-border-moderate pl-3">
        <dt className="font-medium">{field}</dt>
        <dd className="whitespace-pre-wrap">Current: {current}</dd>
        <dd className="whitespace-pre-wrap">Backup: {backup}</dd>
      </dl>)}
    </li>)}</ul>}
  </div>;
}
