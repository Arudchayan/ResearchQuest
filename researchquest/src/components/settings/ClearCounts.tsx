import type { ClearBackupReceipt } from "../../utils/clearBackup";
import { countLabel } from "./backupEntities";

/**
 * What a clear will delete, counted from the snapshot that was just backed up.
 * The database refuses the clear if anything changed since that snapshot.
 */
export function ClearCounts({ counts }: { counts: ClearBackupReceipt["counts"] }) {
  const records = counts.notes + counts.papers + counts.ideas + counts.tasks + counts.topics;
  return <div className="text-small">
    <p className="font-medium">Deleting {countLabel(records, "record", "records")}:</p>
    <p>{[
      countLabel(counts.notes, "note", "notes"), countLabel(counts.papers, "paper", "papers"),
      countLabel(counts.ideas, "idea", "ideas"), countLabel(counts.tasks, "task", "tasks"),
      countLabel(counts.topics, "topic", "topics"),
    ].join(", ")}</p>
    <p>Also {countLabel(counts.connections, "topic connection", "topic connections")} and {countLabel(counts.quests, "review quest", "review quests")}.</p>
  </div>;
}
