import { useState, useSyncExternalStore } from "react";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { DEMO_USER_ID } from "../../lib/demoData";
import {
  dismissDemoRecoveryNotice,
  getDemoStorageStatus,
  subscribeDemoStorage,
} from "../../lib/demoSupabase";
import { disableDemoModeAndReload, isDemoMode, supabase } from "../../lib/supabase";
import { exportData, type ExportData } from "../../utils/export";

const useDemoStorage = () => useSyncExternalStore(subscribeDemoStorage, getDemoStorageStatus);

/** The same full-workspace export Settings offers, so goals and projects are kept too. */
async function saveDemoBackup(): Promise<string | null> {
  try {
    const [snapshot, profile] = await Promise.all([
      supabase.rpc("research_clear_snapshot"),
      supabase.from("user_profiles").select("*").eq("id", DEMO_USER_ID).maybeSingle(),
    ]);
    const rows = (snapshot.data as { rows?: Pick<ExportData, "notes" | "papers" | "ideas" | "tasks" | "topics"> } | null)?.rows;
    if (snapshot.error || profile.error || !rows) throw new Error("Could not read a complete backup.");
    const { notes, papers, ideas, tasks, topics } = rows;
    const { unverified } = await exportData({
      userId: DEMO_USER_ID, completeWorkspace: true, includeResearchGoals: true,
      user: profile.data, notes, papers, ideas, tasks, topics,
    });
    return unverified ? "Research goals could not be included." : null;
  } catch (error) {
    return error instanceof Error ? error.message : "Could not create the backup.";
  }
}

/** Storage-health notices for the demo workspace (in-memory only, recovered data). */
export function DemoStorageNotice() {
  const { degraded, recovered } = useDemoStorage();
  const [error, setError] = useState<string | null>(null);
  if (!isDemoMode || (!degraded && recovered.length === 0)) return null;
  return (
    <div className="shrink-0 space-y-2 border-b border-border-subtle bg-warning-bg px-4 py-2 text-small text-text-primary">
      {degraded && (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p>
            Browser storage is unavailable, so demo changes are kept in memory only and will be lost
            when this page reloads. Download a backup to keep them.
          </p>
          <Button type="button" size="sm" variant="outline" className="min-h-11" onClick={() => {
            void saveDemoBackup().then(setError);
          }}>
            Download backup
          </Button>
          {error && <span>{error}</span>}
        </div>
      )}
      {recovered.length > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p>
            {recovered.includes("workspace")
              ? "Your saved demo data could not be read, so the demo restarted with sample data."
              : `Some saved demo data could not be read (${recovered.join(", ")}). Those collections were reset to sample data and the rest was kept.`}{" "}
            The original is preserved in this browser's storage.
          </p>
          <Button type="button" size="sm" variant="outline" className="min-h-11" onClick={dismissDemoRecoveryNotice}>
            Dismiss
          </Button>
        </div>
      )}
    </div>
  );
}

/** Exit demo: leaves at once for an untouched seed, otherwise offers a backup first. */
export function DemoExitButton() {
  const { modified } = useDemoStorage();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const saveAndExit = async () => {
    setSaving(true);
    const failure = await saveDemoBackup();
    setSaving(false);
    if (failure) setError(`${failure} Nothing was discarded.`);
    else disableDemoModeAndReload("/");
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-h-11 shrink-0"
        onClick={() => {
          if (!modified) disableDemoModeAndReload("/");
          else { setError(null); setOpen(true); }
        }}
      >
        Exit demo
      </Button>
      <ConfirmDialog
        isOpen={open}
        onClose={() => setOpen(false)}
        onConfirm={() => void saveAndExit()}
        title="Save your demo changes before leaving?"
        message="You changed the demo workspace. Leaving removes it from this browser. Download a backup to keep your research records, goals and projects (feeds and focus history are not included), or exit without one."
        confirmText="Download backup and exit"
        cancelText="Stay in demo"
        variant="warning"
        isLoading={saving}
        supplementalAction={
          <div className="space-y-2">
            {error && <p role="alert" className="text-small text-destructive">{error}</p>}
            <Button type="button" variant="outline" className="w-full" disabled={saving}
              onClick={() => disableDemoModeAndReload("/")}>
              Exit without a backup
            </Button>
          </div>
        }
      />
    </>
  );
}
