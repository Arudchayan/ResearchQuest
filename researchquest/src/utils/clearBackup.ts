import { readCompleteBackupRows } from "./backupRows";
import { downloadBackup } from "./export";

export async function downloadClearBackup(userId: string): Promise<void> {
  const rows = await readCompleteBackupRows(userId);
  downloadBackup({ ...rows, user: null }, { requireRestorable: true });
}
