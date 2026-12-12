import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BACKUP_DAY_MS as day, backupReminderKey, beginBackup, observeBackupReminder,
  recordBackupChange, recordBackupDownload, setBackupReminderDismissed, shouldRemind,
  snoozeBackupReminder, useBackupStore,
} from "../../store/backupStore";
import { DEMO_USER_ID } from "../../lib/demoData";

const now = Date.parse("2026-12-10T12:00:00Z");
const iso = (n: number) => new Date(n).toISOString();
const check = (overrides: Partial<Parameters<typeof shouldRemind>[0]> = {}) =>
  shouldRemind({ lastBackupAt: null, changes: 0, snoozedUntil: null, now, ...overrides });

beforeEach(() => {
  localStorage.clear();
  useBackupStore.setState({ byUser: {} });
});

describe("backup reminder thresholds", () => {
  it("waits for 50 changes or 14 days, including the first backup", () => {
    expect(check({ changes: 49 })).toBe(false);
    expect(check({ changes: 50 })).toBe(true);
    expect(check({ firstSeenAt: iso(now - 14 * day + 1) })).toBe(false);
    expect(check({ firstSeenAt: iso(now - 14 * day) })).toBe(true);
    expect(check({ lastBackupAt: iso(now - day), firstSeenAt: iso(now - 40 * day) })).toBe(false);
    expect(check({ lastBackupAt: iso(now - 14 * day) })).toBe(true);
  });

  it("honors snooze up to but not including expiry, and permanent dismissal", () => {
    expect(check({ changes: 75, snoozedUntil: iso(now + 1) })).toBe(false);
    expect(check({ changes: 75, snoozedUntil: iso(now) })).toBe(true);
    expect(check({ changes: 75, dismissedForever: true })).toBe(false);
  });
});

describe("per-account reminder state", () => {
  it("persists confirmed changes, the first visit, snooze and dismissal separately", () => {
    const stop = observeBackupReminder("a", now);
    recordBackupChange("a", now + 2);
    snoozeBackupReminder("a", now);
    recordBackupChange("b", now + 5);
    setBackupReminderDismissed("b", true);
    expect(JSON.parse(localStorage.getItem(backupReminderKey("a")) ?? "")).toMatchObject({
      changesSinceBackup: 1, firstSeenAt: iso(now), snoozedUntil: iso(now + 7 * day), dismissedForever: false,
    });
    expect(beginBackup("b")).toMatchObject({ changesSinceBackup: 1, firstSeenAt: iso(now + 5), dismissedForever: true });
    useBackupStore.setState({ byUser: {} });
    expect(beginBackup("a").changesSinceBackup).toBe(1);
    expect(beginBackup("b").dismissedForever).toBe(true);
    stop();
  });

  it("resets only a downloaded owner's changes and keeps changes made while export was in progress", () => {
    recordBackupChange("a", now);
    recordBackupChange("b", now);
    snoozeBackupReminder("a", now);
    const started = beginBackup("a");
    recordBackupChange("a", now + 1);
    recordBackupDownload("a", started, now + 2);
    expect(beginBackup("a")).toMatchObject({ changesSinceBackup: 1, lastBackupAt: iso(now + 2), snoozedUntil: null });
    expect(beginBackup("b")).toMatchObject({ changesSinceBackup: 1, lastBackupAt: null });
    const next = beginBackup("a");
    recordBackupDownload("a", next, now + 3);
    recordBackupDownload("a", started, now + 4);
    expect(beginBackup("a")).toMatchObject({ changesSinceBackup: 0, lastBackupAt: iso(now + 3) });
  });

  it("ignores demo and malformed saved data, and remains usable if storage is unavailable", () => {
    recordBackupChange(DEMO_USER_ID, now);
    recordBackupDownload(DEMO_USER_ID, beginBackup(DEMO_USER_ID), now);
    expect(localStorage.getItem(backupReminderKey(DEMO_USER_ID))).toBeNull();
    localStorage.setItem(backupReminderKey("broken"), '{"changesSinceBackup":-10,"lastBackupAt":"no"}');
    expect(beginBackup("broken")).toMatchObject({ changesSinceBackup: 0, lastBackupAt: null });
    localStorage.setItem(backupReminderKey("broken"), "{");
    expect(beginBackup("broken").firstSeenAt).toBeNull();
    const storage = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw Error("unavailable"); });
    try {
      recordBackupChange("no-storage", now);
      expect(beginBackup("no-storage").changesSinceBackup).toBe(1);
    } finally {
      storage.mockRestore();
    }
  });

  it("refreshes the visible account from another tab's storage event", () => {
    const stop = observeBackupReminder("a", now);
    window.dispatchEvent(new StorageEvent("storage", {
      key: backupReminderKey("a"), newValue: JSON.stringify({ changesSinceBackup: 50, firstSeenAt: iso(now) }),
    }));
    expect(useBackupStore.getState().byUser.a.changesSinceBackup).toBe(50);
    stop();
  });
});
