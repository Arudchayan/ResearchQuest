import { checkBackupIntegrity, type BackupIntegrity } from "./backupIntegrity";
import { readBackupForPreview, type BackupData } from "./backupHealth";

export type BackupInspection = { parsed: BackupData; integrity: BackupIntegrity };
export type BackupInspectionMessage = BackupInspection | { error: string };

export async function inspectBackupContents(file: File): Promise<BackupInspection> {
  const parsed = await readBackupForPreview(file);
  return { parsed, integrity: await checkBackupIntegrity(parsed) };
}
