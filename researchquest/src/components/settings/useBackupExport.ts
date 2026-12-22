import { useRef, useState } from "react";
import { toast } from "sonner";
import { useAppStore } from "../../store/appStore";
import { DEMO_USER_ID } from "../../lib/demoData";
import { readOwnedRows } from "../../utils/backupRows";
import { exportData, UNVERIFIED_BACKUP_NOTICE } from "../../utils/export";
import type { BackupHealth } from "../../utils/backupHealth";
import type { Idea, Note, Paper } from "../../types/database";
import { ENTITY_KEYS, type Selection } from "./backupEntities";

export type ExportSelection = Selection & { user: boolean };
type PagedKey = "notes" | "papers" | "ideas";

const STEP_LABELS = {
  reading: "Reading your records and connections…",
  writing: "Preparing the backup file…",
} as const;

export const EVERYTHING = { user: true, ...Object.fromEntries(ENTITY_KEYS.map((key) => [key, true])) } as ExportSelection;

/**
 * The export tab's state. It lives in the dialog, not the tab panel, so a
 * running export survives switching tabs and cannot be started twice.
 */
export function useBackupExport(partialTables: readonly PagedKey[], onDownloaded: () => (owner: string, health: BackupHealth) => void) {
  const [selection, setSelection] = useState<ExportSelection>(EVERYTHING);
  const [step, setStep] = useState<keyof typeof STEP_LABELS | null>(null);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);

  const run = async () => {
    // A ref, not state: repeat activations arrive before the next render.
    if (inFlight.current) return;
    setMessage("");
    setNotice("");
    const { user, notes, papers, ideas, tasks = [], topics } = useAppStore.getState();
    if (!user?.id) { setMessage("Sign in to export your data."); return; }
    inFlight.current = true;
    setStep("reading");
    try {
      const completeWorkspace = Object.values(selection).every(Boolean);
      // Full signed-in export reads one coherent server snapshot in exportData.
      // For a selected-only export, #1614 still loads the older rows of included tables.
      const selectedRows = async <T extends { id: string; user_id: string }>(key: PagedKey, loaded: T[]) => {
        if (!selection[key]) return [];
        return (!completeWorkspace || user.id === DEMO_USER_ID) && partialTables.includes(key) ? readOwnedRows<T>(key, user.id) : loaded;
      };
      const [fullNotes, fullPapers, fullIdeas] = await Promise.all([
        selectedRows<Note>("notes", notes), selectedRows<Paper>("papers", papers), selectedRows<Idea>("ideas", ideas),
      ]);
      const report = onDownloaded();
      const result = await exportData({
        userId: user.id, completeWorkspace, includeResearchGoals: selection.researchGoals,
        included: Object.fromEntries(ENTITY_KEYS.map((key) => [key, selection[key]])),
        user: selection.user ? user : null, notes: fullNotes, papers: fullPapers, ideas: fullIdeas,
        tasks: selection.tasks ? tasks : [],
        topics: selection.topics ? Object.values(topics).map(({ id, user_id, name, description, created_at, updated_at }) => ({ id, user_id, name, ...(description === undefined ? {} : { description }), created_at, updated_at })) : [],
        onStep: () => setStep("writing"),
      });
      report(user.id, result.health);
      if (result.unverified) setNotice(UNVERIFIED_BACKUP_NOTICE);
      else toast.success("Backup download started");
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Backup export failed");
    } finally {
      inFlight.current = false;
      setStep(null);
    }
  };

  return { selection, setSelection, run, busy: step !== null, progress: step ? STEP_LABELS[step] : "", message, notice };
}
