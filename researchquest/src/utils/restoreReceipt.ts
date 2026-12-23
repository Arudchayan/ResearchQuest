import { backupTables } from "./backupCollections";
import type { BackupData } from "./backupHealth";
import type { ImportDataResult } from "./import";

/**
 * What a completed restore did to each table: counts, the format version and,
 * for connections left out, their IDs. No record content or account details.
 */
export function buildRestoreReceipt(backup: BackupData, result: Extract<ImportDataResult, { success: true }>, restoredAt: string) {
  const files = { ...backupTables, researchGoals: "research_goals", researchProjects: "projects", researchMilestones: "milestones" };
  const inBackup = Object.fromEntries(Object.entries(files).flatMap(([key, table]) => {
    const rows = backup[key];
    return Array.isArray(rows) ? [[table, rows.length]] : [];
  }));
  return {
    type: "ResearchQuest restore receipt",
    restoredAt,
    backupVersion: backup.metadata.version,
    backupCreatedAt: backup.metadata.timestamp,
    inBackup,
    // Tables without an entry had nothing sent: left out by choice or empty.
    restored: result.tables ?? {},
    reasons: {
      alreadyPresent: "The same ID, or the same connection, was already stored. The current record was kept.",
      notRestored: "The research goal could not be saved to this account.",
      missingRelatedRecord: "A connection was left out because one of its records was neither restored nor already saved.",
    },
    ...(result.unlinked ? { missingRelatedRecord: result.unlinked } : {}),
  };
}
