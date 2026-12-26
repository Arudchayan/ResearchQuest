import { useEffect, useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { IconButton } from "../ui/IconButton";
import { DEMO_USER_ID } from "../../lib/demoData";
import {
  dismissDemoRecoveryNotice,
  getDemoStorageStatus,
  subscribeDemoStorage,
} from "../../lib/demoSupabase";
import { disableDemoModeAndReload, isDemoMode, supabase } from "../../lib/supabase";
import { openShellDialog } from "../../lib/shellDialogs";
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
    <div className="shrink-0 space-y-2 border-b border-border-subtle bg-warning-bg px-4 py-2 text-small">
      {degraded && (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p>
            Browser storage is unavailable, so demo changes are kept in memory only and will be lost
            when this page reloads. Download a backup to keep them.
          </p>
          <Button type="button" variant="outline" onClick={() => {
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
          <Button type="button" variant="outline" onClick={dismissDemoRecoveryNotice}>
            Dismiss
          </Button>
        </div>
      )}
    </div>
  );
}

const BAR_KEY = "rq_demo_bar_hidden";

/** Says what the demo is, once. Leaving stays in the account menu after it is hidden. */
export function DemoBar() {
  const [hidden, setHidden] = useState(() => readFlag(BAR_KEY));
  if (!isDemoMode || hidden) return null;
  return (
    <section aria-label="Demo workspace" className="gutter flex shrink-0 items-center gap-2 border-b border-border-subtle bg-bg-base text-caption">
      <p className="min-w-0 flex-1 py-1">
        Demo workspace: sample data on this device<span className="max-md:hidden">. Change anything; nothing here reaches an account.</span>
      </p>
      <Button type="button" variant="link" onClick={() => openShellDialog("demo-exit")}>Exit demo</Button>
      <IconButton
        label="Hide this message"
        className="-mr-2"
        onClick={() => {
          setHidden(true);
          try { localStorage.setItem(BAR_KEY, "1"); } catch { /* It comes back next time, which is harmless. */ }
          document.getElementById("main-content")?.focus({ preventScroll: true });
        }}
      >
        <X aria-hidden="true" />
      </IconButton>
    </section>
  );
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

/** Leaves at once when nothing was changed, otherwise offers a backup first. */
export function DemoExitDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { modified } = useDemoStorage();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (!modified) disableDemoModeAndReload("/");
  }, [open, modified]);

  const saveAndExit = async () => {
    setSaving(true);
    const failure = await saveDemoBackup();
    setSaving(false);
    if (failure) setError(`${failure} Nothing was discarded.`);
    else disableDemoModeAndReload("/");
  };

  return (
    <ConfirmDialog
      isOpen={open && modified}
      onClose={onClose}
      onConfirm={() => void saveAndExit()}
      title="Save your demo changes before leaving?"
      message="You changed the demo workspace. Leaving removes it from this browser. Download a backup to keep your research records, goals and projects (feeds and focus history are not included), or exit without one."
      confirmText="Download backup and exit"
      cancelText="Stay in demo"
      variant="warning"
      isLoading={saving}
      supplementalAction={
        <>
          {error && <p role="alert" className="mb-2 text-small text-destructive">{error}</p>}
          <Button type="button" variant="link" disabled={saving} onClick={() => disableDemoModeAndReload("/")}>
            Exit without a backup
          </Button>
        </>
      }
    />
  );
}
