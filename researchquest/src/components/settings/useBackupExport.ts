import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "../../lib/supabase";
import { useAppStore } from "../../store/appStore";
import { DEMO_USER_ID } from "../../lib/demoData";
import { readOwnedRows } from "../../utils/backupRows";
import { exportData, UNVERIFIED_BACKUP_NOTICE } from "../../utils/export";
import type { BackupHealth } from "../../utils/backupHealth";
import type { LibraryResource } from "../../lib/libraryQueries";
import type { Idea, Note, Paper, Task } from "../../types/database";
import { countLabel, ENTITY_KEYS, type Selection } from "./backupEntities";

export type ExportSelection = Selection & { user: boolean };

const STEP_LABELS = {
  reading: "Reading your records and connections…",
  writing: "Preparing the backup file…",
} as const;

export const EVERYTHING = { user: true, ...Object.fromEntries(ENTITY_KEYS.map((key) => [key, true])) } as ExportSelection;

/**
 * Topic links the export will write: the same tables and owner filter that
 * exportData reads, whatever is selected. `null` until all three are known.
 */
export function useConnectionCount(active: boolean, ownerId?: string) {
  const [result, setResult] = useState<{ owner: string; count: number | null }>();
  useEffect(() => {
    if (!active || !ownerId) return;
    let cancelled = false;
    setResult(undefined);
    void Promise.all((["topic_notes", "topic_papers", "topic_ideas"] as const).map(async (table) => {
      const { count, error } = await supabase.from(table).select("id", { count: "exact", head: true }).eq("user_id", ownerId);
      if (error || typeof count !== "number") throw new Error("Count unavailable");
      return count;
    })).then((counts) => counts.reduce((sum, count) => sum + count, 0), () => null)
      .then((count) => { if (!cancelled) setResult({ owner: ownerId, count }); });
    return () => { cancelled = true; };
  }, [active, ownerId]);
  return result && result.owner === ownerId ? result.count : null;
}

function describeFile({ records, connections, quests, projects, milestones }: BackupHealth["totals"] & object) {
  const parts = [countLabel(records, "record", "records"), countLabel(connections, "topic connection", "topic connections")];
  if (quests) parts.push(countLabel(quests, "review quest", "review quests"));
  if (projects || milestones) parts.push(countLabel(projects, "project", "projects"), countLabel(milestones, "milestone", "milestones"));
  return `The downloaded file holds ${parts.join(", ")}.`;
}

/**
 * The export tab's state. It lives in the dialog, not the tab panel, so a
 * running export survives switching tabs and cannot be started twice.
 */
export function useBackupExport(partialTables: readonly LibraryResource[], onDownloaded: () => (owner: string, health: BackupHealth) => void) {
  const [selection, setSelection] = useState<ExportSelection>(EVERYTHING);
  const [step, setStep] = useState<keyof typeof STEP_LABELS | null>(null);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [receipt, setReceipt] = useState<{ owner: string; text: string }>();
  const inFlight = useRef(false);

  const run = async () => {
    // A ref, not state: repeat activations arrive before the next render.
    if (inFlight.current) return;
    setMessage("");
    setNotice("");
    setReceipt(undefined);
    const { user, notes, papers, ideas, tasks = [], topics } = useAppStore.getState();
    if (!user?.id) { setMessage("Sign in to export your data."); return; }
    inFlight.current = true;
    setStep("reading");
    try {
      const completeWorkspace = ENTITY_KEYS.every((key) => selection[key]);
      // With every record type selected, a signed-in export reads one coherent
      // server snapshot in exportData, with or without the profile.
      // For a selected-only export, #1614 still loads the older rows of included tables.
      const selectedRows = async <T extends { id: string; user_id: string }>(key: LibraryResource, loaded: T[]) => {
        if (!selection[key]) return [];
        return (!completeWorkspace || user.id === DEMO_USER_ID) && partialTables.includes(key) ? readOwnedRows<T>(key, user.id) : loaded;
      };
      const [fullNotes, fullPapers, fullIdeas, fullTasks] = await Promise.all([
        selectedRows<Note>("notes", notes), selectedRows<Paper>("papers", papers), selectedRows<Idea>("ideas", ideas),
        selectedRows<Task>("tasks", tasks),
      ]);
      const report = onDownloaded();
      const result = await exportData({
        userId: user.id, completeWorkspace, includeResearchGoals: selection.researchGoals,
        included: Object.fromEntries(ENTITY_KEYS.map((key) => [key, selection[key]])),
        user: selection.user ? user : null, omitProfile: !selection.user, notes: fullNotes, papers: fullPapers, ideas: fullIdeas,
        tasks: fullTasks,
        topics: selection.topics ? Object.values(topics).map(({ id, user_id, name, description, kind, created_at, updated_at }) => ({ id, user_id, name, ...(description === undefined ? {} : { description }), ...(kind ? { kind } : {}), created_at, updated_at })) : [],
        onStep: () => setStep("writing"),
      });
      report(user.id, result.health);
      if (result.health.totals) setReceipt({ owner: user.id, text: describeFile(result.health.totals) });
      if (result.unverified) setNotice(UNVERIFIED_BACKUP_NOTICE);
      else toast.success("Backup download started");
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Backup export failed");
    } finally {
      inFlight.current = false;
      setStep(null);
    }
  };

  const ownerId = useAppStore((state) => state.user?.id);
  const status = step ? STEP_LABELS[step] : [notice, receipt?.owner === ownerId ? receipt?.text : ""].filter(Boolean).join(" ");
  return { selection, setSelection, run, busy: step !== null, status, message };
}
