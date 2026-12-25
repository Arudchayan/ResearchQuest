import { useEffect, useRef, useState } from "react";
import { DeferredDataManagementDialog as DataManagementDialog } from "../settings/DeferredDataManagementDialog";
import { Button } from "../ui/button";
import { DEMO_USER_ID } from "../../lib/demoData";
import {
  BACKUP_DAY_MS, EMPTY_BACKUP_REMINDER, observeBackupReminder, setBackupReminderDismissed,
  shouldRemind, snoozeBackupReminder, useBackupStore,
} from "../../store/backupStore";

const relativeDays = new Intl.RelativeTimeFormat(undefined, { numeric: "always" });

export function BackupReminder({ userId, demo }: { userId: string; demo: boolean }) {
  return demo || !userId || userId === DEMO_USER_ID ? null : <AccountReminder key={userId} userId={userId} />;
}

function AccountReminder({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(Date.now);
  const statusAnchor = useRef<HTMLParagraphElement>(null);
  const downloadButton = useRef<HTMLButtonElement>(null);
  const state = useBackupStore((store) => store.byUser[userId] ?? EMPTY_BACKUP_REMINDER);

  useEffect(() => {
    const unobserve = observeBackupReminder(userId);
    const refresh = () => setNow(Date.now());
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      unobserve();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [userId]);

  const remind = shouldRemind({ ...state, changes: state.changesSinceBackup, now });
  const daysAgo = state.lastBackupAt
    ? Math.max(0, Math.floor((now - Date.parse(state.lastBackupAt)) / BACKUP_DAY_MS))
    : null;

  return (
    <section aria-label="Backup reminders" className="space-y-2 text-small">
      <p ref={statusAnchor} tabIndex={-1} className="text-text-secondary">
        Last full backup download started: {state.lastBackupAt ? (
          <time dateTime={state.lastBackupAt} title={new Date(state.lastBackupAt).toLocaleString()}>
            {daysAgo ? relativeDays.format(-daysAgo, "day") : "Today"}
          </time>
        ) : "Not recorded on this browser"}
      </p>
      {state.lastBackupAt && <p className="text-text-secondary">Check that the file saved.</p>}
      {remind && (
        <div role="status" className="space-y-3 rounded-surface border border-border-subtle bg-bg-elevated p-4">
          <p>Back up your workspace to keep a copy of your recent changes.</p>
          <div className="flex flex-wrap gap-2">
            <Button ref={downloadButton} type="button" onClick={() => setOpen(true)}>Download backup</Button>
            <Button type="button" variant="outline" onClick={() => {
              statusAnchor.current?.focus();
              snoozeBackupReminder(userId);
            }}>Remind me in 7 days</Button>
            <Button type="button" variant="ghost" onClick={() => {
              statusAnchor.current?.focus();
              setBackupReminderDismissed(userId, true);
            }}>Never remind me</Button>
          </div>
        </div>
      )}
      {state.dismissedForever && (
        <Button type="button" variant="ghost" onClick={() => {
          statusAnchor.current?.focus();
          setBackupReminderDismissed(userId, false);
        }}>Turn backup reminders back on</Button>
      )}
      <DataManagementDialog open={open} onClose={() => setOpen(false)} onCloseAutoFocus={(event) => {
        event.preventDefault();
        (downloadButton.current ?? statusAnchor.current)?.focus();
      }} />
    </section>
  );
}
