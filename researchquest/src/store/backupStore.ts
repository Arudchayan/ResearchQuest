import { create } from "zustand";
import { DEMO_USER_ID } from "../lib/demoData";
import { resetOnAccountChange } from "../lib/accountState";

export const BACKUP_DAY_MS = 86_400_000;
const BACKUP_KEY = "rq_backup_reminder_v1:";

export interface BackupReminderState {
  firstSeenAt: string | null;
  lastBackupAt: string | null;
  changesSinceBackup: number;
  snoozedUntil: string | null;
  dismissedForever: boolean;
}

export const EMPTY_BACKUP_REMINDER: BackupReminderState = {
  firstSeenAt: null,
  lastBackupAt: null,
  changesSinceBackup: 0,
  snoozedUntil: null,
  dismissedForever: false,
};

export function backupReminderKey(userId: string): string {
  return BACKUP_KEY + encodeURIComponent(userId);
}

const epoch = (value?: string | null): number => value ? Date.parse(value) : NaN;
const validDate = (value: unknown): string | null =>
  typeof value === "string" && Number.isFinite(epoch(value)) ? value : null;

export function shouldRemind({
  lastBackupAt, firstSeenAt, changes, snoozedUntil, dismissedForever, now,
}: {
  lastBackupAt: string | null;
  firstSeenAt?: string | null;
  changes: number;
  snoozedUntil: string | null;
  dismissedForever?: boolean;
  now: number;
}): boolean {
  if (dismissedForever || epoch(snoozedUntil) > now) return false;
  return changes >= 50 || now - epoch(lastBackupAt ?? firstSeenAt) >= 14 * BACKUP_DAY_MS;
}

function parseStored(raw: string | null): BackupReminderState {
  try {
    const value = JSON.parse(raw ?? "null") as Partial<BackupReminderState> | null;
    if (!value || typeof value !== "object") return EMPTY_BACKUP_REMINDER;
    const count = value.changesSinceBackup;
    return {
      firstSeenAt: validDate(value.firstSeenAt),
      lastBackupAt: validDate(value.lastBackupAt),
      changesSinceBackup: typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : 0,
      snoozedUntil: validDate(value.snoozedUntil),
      dismissedForever: value.dismissedForever === true,
    };
  } catch {
    return EMPTY_BACKUP_REMINDER;
  }
}

const eligible = (userId: string) => Boolean(userId && userId !== DEMO_USER_ID);

export const useBackupStore = create<{ byUser: Record<string, BackupReminderState> }>(() => ({ byUser: {} }));

function readBackup(userId: string): BackupReminderState {
  if (!eligible(userId)) return EMPTY_BACKUP_REMINDER;
  const memory = useBackupStore.getState().byUser[userId] ?? EMPTY_BACKUP_REMINDER;
  try {
    const raw = localStorage.getItem(backupReminderKey(userId));
    return raw === null ? memory : parseStored(raw);
  } catch {
    return memory;
  }
}

function showState(userId: string, state: BackupReminderState) {
  useBackupStore.setState(({ byUser }) => ({ byUser: { ...byUser, [userId]: state } }));
}

function writeBackup(userId: string, state: BackupReminderState) {
  try {
    localStorage.setItem(backupReminderKey(userId), JSON.stringify(state));
  } catch {
    // Persistence can be unavailable; never block a save or download.
  }
  showState(userId, state);
}

export function observeBackupReminder(userId: string, now = Date.now()): () => void {
  if (!eligible(userId)) return () => {};
  const state = readBackup(userId);
  if (state.firstSeenAt) showState(userId, state);
  else writeBackup(userId, { ...state, firstSeenAt: new Date(now).toISOString() });
  const onStorage = (event: StorageEvent) => {
    if (event.key === backupReminderKey(userId)) showState(userId, parseStored(event.newValue));
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

/** Called only after the common CRUD owner has confirmed a mutation. */
export function recordBackupChange(userId: string, now = Date.now()) {
  if (!eligible(userId)) return;
  const state = readBackup(userId);
  writeBackup(userId, {
    ...state,
    firstSeenAt: state.firstSeenAt ?? new Date(now).toISOString(),
    changesSinceBackup: Math.min(state.changesSinceBackup + 1, Number.MAX_SAFE_INTEGER),
  });
}

export function beginBackup(userId: string): BackupReminderState {
  return readBackup(userId);
}

/** Only a complete successful download counts; edits during export stay pending. */
export function recordBackupDownload(userId: string, started: BackupReminderState, now = Date.now()) {
  if (!eligible(userId)) return;
  const latest = readBackup(userId);
  if (latest.lastBackupAt !== started.lastBackupAt) return;
  const at = new Date(now).toISOString();
  writeBackup(userId, {
    ...latest,
    firstSeenAt: latest.firstSeenAt ?? at,
    lastBackupAt: at,
    changesSinceBackup: Math.max(0, latest.changesSinceBackup - started.changesSinceBackup),
    snoozedUntil: null,
  });
}

export function snoozeBackupReminder(userId: string, now = Date.now()) {
  if (!eligible(userId)) return;
  writeBackup(userId, { ...readBackup(userId), snoozedUntil: new Date(now + 7 * BACKUP_DAY_MS).toISOString() });
}

export function setBackupReminderDismissed(userId: string, dismissedForever: boolean) {
  if (!eligible(userId)) return;
  writeBackup(userId, { ...readBackup(userId), dismissedForever, snoozedUntil: null });
}

resetOnAccountChange(useBackupStore);
