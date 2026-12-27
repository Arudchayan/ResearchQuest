import { useEffect, useLayoutEffect, useRef, useState, type Ref } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Tabs from "@radix-ui/react-tabs";
import { AlertTriangle, Check, Database, FileJson, Loader2, Trash2, Upload, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { toast } from "sonner";
import { isDemoMode, supabase } from "../../lib/supabase";
import { accountDeletionEnabled, deleteOwnAccount, resetDemoWorkspace } from "../../lib/accountDeletion";
import { useAppStore } from "../../store/appStore";
import { useLibraryPagingStore } from "../../store/libraryPagingStore";
import { resetTopicsCache } from "../../hooks/useTopics";
import { invalidateWorkspaceListCache } from "../../lib/idbCache";
import { clearBackedUpResearchData, downloadClearBackup, type ClearBackupReceipt } from "../../utils/clearBackup";
import type { BackupIntegrity } from "../../utils/backupIntegrity";
import { inspectBackupFile } from "../../utils/inspectBackupFile";
import { countBackupConflicts } from "../../utils/backupConflictCount";
import { findEligibleTopicLinks } from "../../utils/backupTopicLinks";
import { importBackup, type ImportDataResult } from "../../utils/import";
import { toOwnBackup } from "../../utils/backupOwner";
import { RESTORE_CALL_BYTES } from "../../utils/restoreWorkspace";
import { downloadFile } from "../../utils/export";
import { buildRestoreReceipt } from "../../utils/restoreReceipt";
import { summarizeBackup, type BackupData, type BackupHealth } from "../../utils/backupHealth";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { ErrorFallback } from "../ui/ErrorFallback";
import { DeviceCopies } from "./DeviceCopies";
import { BackupExportPanel } from "./BackupExportPanel";
import { ClearCounts } from "./ClearCounts";
import { IntegrityNote } from "./IntegrityNote";
import { EntityCheckboxes } from "./EntityCheckboxes";
import { BackupDiff } from "./BackupDiff";
import { useBackupExport, useConnectionCount } from "./useBackupExport";
import { countLabel, ENTITY_KEYS, labels, type Counts, type EntityKey, type Selection } from "./backupEntities";

const tableForEntity = (key: (typeof ENTITY_KEYS)[number]) => key === "researchGoals" ? "research_goals" as const : key;
/** Library tables the app loads a page at a time (older rows on demand). */
const PAGED_KEYS = ["notes", "papers", "ideas", "tasks"] as const;
type PagedKey = (typeof PAGED_KEYS)[number];
type ImportCounts = Record<EntityKey, number>;

const EMPTY_COUNTS: ImportCounts = { notes: 0, papers: 0, ideas: 0, tasks: 0, topics: 0, researchGoals: 0 };
const TOPIC_LINK_TABLES = [
  ["topicNotes", "topic_notes"],
  ["topicPapers", "topic_papers"],
  ["topicIdeas", "topic_ideas"],
] as const;

type ConflictTable = Exclude<EntityKey, "researchGoals"> | "research_goals" | (typeof TOPIC_LINK_TABLES)[number][1] | "topic_quests";
type ConflictCounts = Partial<Record<ConflictTable, number | null>>;
type ConflictCheck = { category: EntityKey; table: ConflictTable; rows: unknown[] };

function getConflictChecks(backup: BackupData): ConflictCheck[] {
  return [
    ...ENTITY_KEYS.map(key => ({ category: key, table: tableForEntity(key), rows: backup[key] ?? [] })),
    ...TOPIC_LINK_TABLES.map(([key, table]) => ({
      category: "topics" as const, table, rows: Array.isArray(backup[key]) ? backup[key] : [],
    })),
    { category: "topics", table: "topic_quests", rows: backup.topicQuests ?? [] },
  ];
}

/** Distinguishes a collection left out by choice from one that was selected but empty. */
function manifestState(backup: BackupData, key: EntityKey): string {
  const entry = backup.metadata.manifest?.[key];
  if (!entry || typeof entry.included !== "boolean" || !Number.isSafeInteger(entry.count)) return "not recorded by this backup";
  if (!entry.included) return "excluded when this backup was made";
  return entry.count === 0 ? "included, no records" : countLabel(entry.count, "record", "records");
}

function hasStringId(value: unknown): value is { readonly id: string } {
  return typeof value === "object" && value !== null && "id" in value && typeof value.id === "string";
}

async function readConflictCounts(checks: ConflictCheck[], ownerId?: string): Promise<ConflictCounts> {
  return Object.fromEntries(await Promise.all(checks.map(async ({ table, rows }) => {
    const ids = rows.filter(hasStringId).map(({ id }) => id);
    if (ids.length === 0) return [table, 0] as const;
    try {
      return [table, await countBackupConflicts(table, ids, table === "research_goals" ? ownerId : undefined)] as const;
    } catch {
      return [table, null] as const;
    }
  })));
}

interface ImportPreviewActionsProps {
  newRecords: number;
  newTopicLinks: number;
  selectedRecords: number;
  newQuests: number;
  projectRecords: number;
  isImporting: boolean;
  verified: boolean;
  cancelRef: Ref<HTMLButtonElement>;
  importRef: Ref<HTMLButtonElement>;
  onCancel: () => void;
  onImport: () => void;
}

function ImportPreviewActions({ newRecords, newTopicLinks, newQuests, projectRecords, selectedRecords, isImporting, verified, cancelRef, importRef, onCancel, onImport }: ImportPreviewActionsProps) {
  const hasNewData = newRecords + newTopicLinks + newQuests + projectRecords > 0;
  const importLabel = projectRecords > 0 ? "Import selected backup" : newRecords > 0
    ? `Import ${countLabel(newRecords, "new record", "new records")}`
    : newTopicLinks > 0
      ? `Import ${countLabel(newTopicLinks, "new topic connection", "new topic connections")}`
      : `Import ${countLabel(newQuests, "review quest", "review quests")}`;
  return (
    <>
      {verified && <div role="status" className="text-small text-text-secondary">
        {!hasNewData && <p>{selectedRecords === 0 ? "Select at least one record type to import." : "Nothing new to import."}</p>}
        {newRecords > 0 && <p>{countLabel(newRecords, "new record", "new records")} will be added.</p>}
        {newTopicLinks > 0 && <p>{countLabel(newTopicLinks, "new topic connection", "new topic connections")} will be added with Topics.</p>}
        {newQuests > 0 && <p>{countLabel(newQuests, "review quest", "review quests")} will be added with Topics.</p>}
        {projectRecords > 0 && <p>Projects and Milestones are restored together. Existing records are checked when you import.</p>}
      </div>}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button ref={cancelRef} onClick={onCancel} disabled={isImporting} className="min-h-10 rounded-control border border-border-moderate px-4 py-2 text-small font-medium text-text-primary hover:bg-bg-elevated focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50">Cancel without importing</button>
        {verified && hasNewData && <button ref={importRef} onClick={onImport} disabled={isImporting} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-control bg-primary-500 px-4 py-2 text-small font-medium text-bg-surface hover:bg-primary-600 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50">
          {isImporting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
          {isImporting ? "Importing" : importLabel}
        </button>}
      </div>
    </>
  );
}

interface DataManagementDialogProps { open: boolean; onClose: () => void; onCloseAutoFocus?: (event: Event) => void; }

export function DataManagementDialog({ open, onClose, onCloseAutoFocus }: DataManagementDialogProps) {
  const { user, notes, papers, ideas, topics, tasks } = useAppStore(useShallow((state) => ({
    user: state.user, notes: state.notes, papers: state.papers, ideas: state.ideas, topics: state.topics, tasks: state.tasks || [],
  })));
  // Tables with older rows not yet loaded: the store holds only a page, so
  // counts and exports must come from the server, not the store.
  const partialTables = useLibraryPagingStore(useShallow((state) =>
    PAGED_KEYS.filter((key) => state.pages[key] && !state.pages[key]!.done)));
  const [serverCounts, setServerCounts] = useState<Partial<Record<PagedKey, number>>>({});
  const partialKey = partialTables.join(",");
  useEffect(() => {
    if (!open || !user?.id || !partialKey) { setServerCounts({}); return; }
    let cancelled = false;
    void Promise.all(partialKey.split(",").map(async (key) => {
      const { count, error } = await supabase.from(key).select("id", { count: "exact", head: true }).eq("user_id", user.id);
      return [key, error ? null : count] as const;
    })).then((entries) => {
      if (cancelled) return;
      setServerCounts(Object.fromEntries(entries.filter(([, count]) => typeof count === "number")));
    });
    return () => { cancelled = true; };
  }, [open, user?.id, partialKey]);
  const dialogContentRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inspection = useRef<AbortController | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);
  const chooseImportRef = useRef<HTMLButtonElement>(null);
  const chooseHealthRef = useRef<HTMLButtonElement>(null);
  const healthSequence = useRef(0);
  const ownerGeneration = useRef(0);
  // Bumped when the preview is replaced or dropped, so a late check is ignored.
  const preflightSequence = useRef(0);
  const [health, setHealth] = useState<{ owner: string; summary?: BackupHealth; integrity?: BackupIntegrity; finding?: string; error?: string }>();
  useLayoutEffect(() => { ++healthSequence.current; ++ownerGeneration.current; resetImportRef.current(); }, [user?.id]);
  const currentHealth = health?.owner === user?.id ? health : undefined;
  const [activeTab, setActiveTab] = useState("export");
  const backupExport = useBackupExport(partialTables, () => {
    const sequence = ++healthSequence.current;
    return (owner, summary) => { if (healthSequence.current === sequence) setHealth({ owner, summary }); };
  });
  const [backup, setBackup] = useState<BackupData | null>(null);
  /** The file was made by another account, so its records are restored under new IDs. */
  const [isCopy, setIsCopy] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importIntegrity, setImportIntegrity] = useState<BackupIntegrity>();
  const [includeProjectRestore, setIncludeProjectRestore] = useState(true);
  const [importSelection, setImportSelection] = useState<Selection>({ ...EMPTY_COUNTS, notes: true, papers: true, ideas: true, tasks: true, topics: true, researchGoals: true });
  const [conflictPreview, setConflictPreview] = useState<{ ownerId?: string; counts: ConflictCounts } | null>(null);
  const [isCheckingBackup, setIsCheckingBackup] = useState(false);
  const checkingBackup = useRef(false);
  const [retryingCategory, setRetryingCategory] = useState<EntityKey | null>(null);
  const retryToRestore = useRef<HTMLButtonElement | null>(null);
  const cancelImportRef = useRef<HTMLButtonElement>(null);
  const importActionRef = useRef<HTMLButtonElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const importInFlight = useRef(false);
  const [isClearing, setIsClearing] = useState(false);
  const clearButtonRef = useRef<HTMLButtonElement>(null);
  const clearBackupInFlight = useRef(false);
  const [clearBackupStatus, setClearBackupStatus] = useState<"idle" | "running" | "downloaded" | "failed">("idle");
  const [clearBackupError, setClearBackupError] = useState("");
  const clearReceipt = useRef<ClearBackupReceipt | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showAccountConfirm, setShowAccountConfirm] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [password, setPassword] = useState("");
  const [deletionMessage, setDeletionMessage] = useState("");
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const deletingAccount = useRef(false);
  const deletionConfirmed = useRef(false);
  const [importResult, setImportResult] = useState<(Extract<ImportDataResult, { success: true }> & { restoredAt: string; receipt: ReturnType<typeof buildRestoreReceipt> }) | null>(null);
  const [validationMessage, setValidationMessage] = useState("");
  const [error, setError] = useState<Error | null>(null);

  const [goalCount, setGoalCount] = useState<{ owner: string; count: number } | null>(null);
  useEffect(() => {
    if (!open || !user?.id) return;
    let canceled = false;
    const owner = user.id;
    setGoalCount(null);
    void (async () => {
      try {
        const { count, error } = await supabase.from("research_goals").select("id", { count: "exact", head: true }).eq("user_id", owner);
        if (!canceled && !error && count !== null) setGoalCount({ owner, count });
      } catch { /* The export can still read the selected goals directly. */ }
    })();
    return () => { canceled = true; };
  }, [open, user?.id, importResult]);

  const connectionCount = useConnectionCount(open && activeTab === "export", user?.id);
  const knownGoalCount = goalCount?.owner === user?.id ? goalCount?.count : undefined;
  const pagedCount = (key: PagedKey, loaded: number) => serverCounts[key] ?? (partialTables.includes(key) ? null : loaded);
  const exportCounts: Counts = { notes: pagedCount("notes", notes.length), papers: pagedCount("papers", papers.length), ideas: pagedCount("ideas", ideas.length), tasks: pagedCount("tasks", tasks.length), topics: Object.keys(topics).length, researchGoals: knownGoalCount ?? null };
  const importCounts: ImportCounts = backup ? Object.fromEntries(ENTITY_KEYS.map((key) => [key, (backup[key] ?? []).length])) as ImportCounts : EMPTY_COUNTS;
  const selectedRecords = ENTITY_KEYS.reduce((total, key) => total + (importSelection[key] ? importCounts[key] : 0), 0);
  const counts = conflictPreview?.ownerId === user?.id ? conflictPreview?.counts ?? {} : {};
  const selectedChecks = backup ? getConflictChecks(backup).filter(check => importSelection[check.category]) : [];
  const unavailable = selectedChecks.filter(({ table, rows }) => rows.length > 0 && counts[table] == null);
  const verified = !isCheckingBackup && unavailable.length === 0 && (!backup || conflictPreview?.ownerId === user?.id);
  const retryCategories = conflictPreview ? ENTITY_KEYS.filter(key => key === retryingCategory || unavailable.some(check => check.category === key)) : [];
  useLayoutEffect(() => {
    if (isCheckingBackup) return;
    const previous = retryToRestore.current;
    retryToRestore.current = null;
    // A failed retry keeps its button. Only move focus when that button was
    // still focused as the response arrived and disappeared after the render.
    if (!previous || previous.isConnected || !open || activeTab !== "import") return;
    const active = document.activeElement;
    if (active !== document.body && active !== dialogContentRef.current) return;
    const nextRetry = dialogContentRef.current?.querySelector<HTMLButtonElement>("[data-conflict-retry]");
    (importActionRef.current ?? nextRetry ?? cancelImportRef.current)?.focus();
  }, [isCheckingBackup, open, activeTab]);
  const skippedRecords = ENTITY_KEYS.reduce((sum, key) => sum + (importSelection[key] ? counts[tableForEntity(key)] ?? 0 : 0), 0);
  const newRecords = selectedRecords - skippedRecords;
  // Connections whose related record is neither imported nor already stored are skipped.
  const [linkCheck, setLinkCheck] = useState<{ backup: BackupData; topics: boolean; skipped: number; eligible: Record<(typeof TOPIC_LINK_TABLES)[number][0], number> } | null>(null);
  const importOwner = user?.id;
  useEffect(() => {
    if (!backup || !importOwner || !importSelection.topics) { setLinkCheck(null); return; }
    let cancelled = false;
    void findEligibleTopicLinks({
      topics: backup.topics ?? [],
      notes: importSelection.notes ? backup.notes ?? [] : [],
      papers: importSelection.papers ? backup.papers ?? [] : [],
      ideas: importSelection.ideas ? backup.ideas ?? [] : [],
      topicNotes: backup.topicNotes ?? [], topicPapers: backup.topicPapers ?? [], topicIdeas: backup.topicIdeas ?? [],
    }, importOwner).then((result) => {
      if (!cancelled) setLinkCheck({ backup, topics: true, skipped: result.skipped, eligible: { topicNotes: result.topicNotes.length, topicPapers: result.topicPapers.length, topicIdeas: result.topicIdeas.length } });
    }).catch(() => { if (!cancelled) setLinkCheck(null); });
    return () => { cancelled = true; };
  }, [backup, importOwner, importSelection.topics, importSelection.notes, importSelection.papers, importSelection.ideas]);
  const currentLinkCheck = linkCheck?.backup === backup && importSelection.topics ? linkCheck : null;
  const skippedUnlinkable = currentLinkCheck?.skipped ?? 0;
  const topicLinkCounts = TOPIC_LINK_TABLES.map(([key, table]) => ({
    total: importSelection.topics && Array.isArray(backup?.[key]) ? currentLinkCheck?.eligible[key] ?? backup[key].length : 0,
    conflicts: importSelection.topics ? counts[table] ?? 0 : 0,
  }));
  const skippedTopicLinks = topicLinkCounts.reduce((sum, entry) => sum + entry.conflicts, 0);
  const newTopicLinks = topicLinkCounts.reduce((sum, entry) => sum + entry.total - entry.conflicts, 0);
  const newQuests = importSelection.topics ? (backup?.topicQuests?.length ?? 0) - (counts.topic_quests ?? 0) : 0;
  const pairCount = (backup?.researchProjects?.length ?? 0) + (backup?.researchMilestones?.length ?? 0);
  const projectRecords = includeProjectRestore ? pairCount : 0;
  const hasNewData = newRecords + newTopicLinks + newQuests + projectRecords > 0;
  const cancelInspection = () => {
    if (!inspection.current) return;
    inspection.current.abort();
    inspection.current = null;
    ++healthSequence.current;
    ++preflightSequence.current;
    setIsInspecting(false);
    checkingBackup.current = false;
    setIsCheckingBackup(false);
    setHealth(undefined);
  };
  useLayoutEffect(() => { if (!open && inspection.current) resetImportRef.current(); }, [open]);
  useEffect(() => () => {
    inspection.current?.abort();
    inspection.current = null;
    ++healthSequence.current;
    ++preflightSequence.current;
  }, []);
  const resetImport = () => { cancelInspection(); ++preflightSequence.current; checkingBackup.current = false; setIsCheckingBackup(false); setRetryingCategory(null); setIncludeProjectRestore(true); setBackup(null); setImportFile(null); setConflictPreview(null); setImportResult(null); if (fileInputRef.current) fileInputRef.current.value = ""; };
  const resetImportRef = useRef(resetImport);
  resetImportRef.current = resetImport;

  const retryConflictChecks = async (category: EntityKey, trigger: HTMLButtonElement) => {
    if (checkingBackup.current || importInFlight.current) return;
    const checks = unavailable.filter(check => check.category === category);
    if (checks.length === 0) return;
    checkingBackup.current = true;
    const preflight = preflightSequence.current;
    setRetryingCategory(category);
    setIsCheckingBackup(true);
    try {
      const result = await readConflictCounts(checks, user?.id);
      if (preflight === preflightSequence.current) setConflictPreview({ ownerId: user?.id, counts: { ...counts, ...result } });
    } finally {
      if (preflight === preflightSequence.current) {
        retryToRestore.current = document.activeElement === trigger ? trigger : null;
        checkingBackup.current = false;
        setRetryingCategory(null);
        setIsCheckingBackup(false);
      }
    }
  };

  const chooseBackupFile = () => {
    if (!checkingBackup.current && !importInFlight.current) fileInputRef.current?.click();
  };

  const inspectBackup = async (file: File, restorePreview: boolean) => {
    const owner = user?.id;
    if (!owner || checkingBackup.current || importInFlight.current) return;
    cancelInspection();
    if (restorePreview) {
      setValidationMessage("");
      resetImport();
      checkingBackup.current = true;
      setIsCheckingBackup(true);
    }
    const sequence = ++healthSequence.current;
    const generation = ownerGeneration.current;
    const preflight = preflightSequence.current;
    const controller = new AbortController();
    inspection.current = controller;
    setHealth({ owner });
    setIsInspecting(true);
    const stale = () => controller.signal.aborted || generation !== ownerGeneration.current ||
      (restorePreview ? preflight !== preflightSequence.current : sequence !== healthSequence.current);
    const finishInspection = () => {
      if (inspection.current === controller) {
        inspection.current = null;
        setIsInspecting(false);
      }
    };
    try {
      const { parsed: contents, integrity } = await inspectBackupFile(file, controller.signal);
      if (stale()) return;
      finishInspection();
      // The health check stops here: it reads the file on this device and
      // sends nothing to the workspace.
      if (!restorePreview) {
        if (sequence === healthSequence.current) setHealth({ owner, summary: summarizeBackup(contents), integrity, finding: "Checked on this device only. Use Import Data to compare it with your workspace." });
        return;
      }
      // Compared with the workspace under the IDs the restore will use.
      const parsed = toOwnBackup(contents, owner);
      const selection = Object.fromEntries(ENTITY_KEYS.map(key => [key, (parsed[key] ?? []).length > 0])) as Selection;
      const report = (finding?: string) => {
        if (sequence === healthSequence.current) setHealth({ owner, summary: summarizeBackup(parsed), integrity, finding });
      };
      // The file is read on this device: show it before asking the workspace.
      report();
      setImportIntegrity(integrity);
      setImportFile(file);
      setBackup(parsed);
      setIsCopy(parsed !== contents);
      setImportSelection(selection);
      const result = await readConflictCounts(getConflictChecks(parsed).filter(check => selection[check.category]), owner);
      if (stale()) return;
      const unavailable = Object.values(result).includes(null);
      const duplicates = Object.values(result).reduce<number>((sum, count) => sum + (count ?? 0), 0);
      report(unavailable ? "Some preview checks failed." : `Restore Preview: ${duplicates} matching records.`);
      setConflictPreview({ ownerId: owner, counts: result });
    } catch (caught) {
      if (stale()) return;
      const message = caught instanceof SyntaxError ? "This file is not valid JSON." : (caught as Error).message;
      if (sequence === healthSequence.current) setHealth({ owner, error: message });
      if (restorePreview) setValidationMessage(message);
    } finally {
      finishInspection();
      if (restorePreview && preflight === preflightSequence.current) {
        checkingBackup.current = false;
        setIsCheckingBackup(false);
      }
    }
  };

  const handleImport = async () => {
    if (!backup || !user?.id || !verified || checkingBackup.current || !hasNewData || importInFlight.current || isClearing || clearBackupInFlight.current) return;
    const generation = ownerGeneration.current;
    importInFlight.current = true;
    setValidationMessage("");
    setIsImporting(true);
    try {
      const payload = { ...backup, ...Object.fromEntries(ENTITY_KEYS.filter((key) => key !== "researchGoals" || backup.researchGoals !== undefined).map((key) => [key, importSelection[key] ? backup[key] ?? [] : []])), topicNotes: importSelection.topics ? backup.topicNotes ?? [] : [], topicPapers: importSelection.topics ? backup.topicPapers ?? [] : [], topicIdeas: importSelection.topics ? backup.topicIdeas ?? [] : [], ...(backup.topicQuests === undefined ? {} : { topicQuests: importSelection.topics ? backup.topicQuests : [] }) };
      if (!includeProjectRestore && backup.researchProjects && backup.researchMilestones) {
        payload.researchProjects = [];
        payload.researchMilestones = [];
      }
      const result = await importBackup(payload, user.id);
      if (generation !== ownerGeneration.current) return;
      if (!result.success) {
        setValidationMessage(result.error ?? "Backup import failed.");
        return;
      }
      resetTopicsCache();
      const restoredAt = new Date().toISOString();
      setImportResult({ ...result, restoredAt, receipt: buildRestoreReceipt(backup, result, restoredAt) });
    } catch (caught) { setError(caught instanceof Error ? caught : new Error("Backup import failed.")); } finally { importInFlight.current = false; setIsImporting(false); }
  };

  const backupBeforeClear = async () => {
    if (!isDemoMode || !user?.id || clearBackupInFlight.current || isClearing || isImporting) return;
    clearBackupInFlight.current = true;
    clearReceipt.current = null;
    setClearBackupStatus("running");
    setClearBackupError("");
    try {
      const receipt = await downloadClearBackup(user.id);
      if (useAppStore.getState().user?.id !== receipt.ownerId) throw new Error("Account changed. Back up again.");
      clearReceipt.current = receipt;
      setClearBackupStatus("downloaded");
    } catch (caught) {
      setClearBackupStatus("failed");
      setClearBackupError(caught instanceof Error ? caught.message : "Could not download the backup.");
    } finally {
      clearBackupInFlight.current = false;
    }
  };

  const clearAllData = async () => {
    const receipt = clearReceipt.current;
    if (!isDemoMode || !receipt || receipt.ownerId !== user?.id || clearBackupInFlight.current || isImporting) return;
    clearBackupInFlight.current = true;
    setIsClearing(true);
    setClearBackupError("");
    try {
      const result = await clearBackedUpResearchData(receipt);
      if (useAppStore.getState().user?.id !== receipt.ownerId) return;
      if (result === "stale" || result === "ownership_conflict") {
        clearReceipt.current = null;
        setClearBackupStatus("failed");
        setClearBackupError(result === "stale"
          ? "Data changed. Download a fresh backup."
          : "Cannot clear related data. Contact support.");
        return;
      }
      if (result === "busy") {
        setClearBackupError("Workspace busy. No data deleted. Retry.");
        return;
      }

      // Reconcile from the server instead of blanking the store. A replay can
      // arrive after another tab has already created new, unrelated records.
      const { retryDataSync } = useAppStore.getState();
      resetTopicsCache();
      // Offline reloads must not resurrect cleared titles from list snapshots.
      await invalidateWorkspaceListCache(receipt.ownerId);
      for (const resource of ["notes", "papers", "ideas", "tasks", "topics"] as const) {
        retryDataSync(resource);
      }
      clearReceipt.current = null;
      setShowClearConfirm(false);
      toast.success(result === "replayed" ? "Your earlier clear completed" : "Research data cleared");
    } catch (caught) {
      setClearBackupError(caught instanceof Error ? caught.message : "Clear not confirmed. Retry.");
    } finally {
      clearBackupInFlight.current = false;
      setIsClearing(false);
    }
  };

  const closeAccountConfirm = () => {
    setShowAccountConfirm(false);
    setConfirmation("");
    setPassword("");
    setDeletionMessage("");
  };

  const handleDeleteAccount = async () => {
    if (!user?.id || !accountDeletionEnabled || isDemoMode || confirmation !== "DELETE" ||
        !password || deletingAccount.current || deletionConfirmed.current) return;
    deletingAccount.current = true;
    setIsDeletingAccount(true);
    setDeletionMessage("");
    try {
      const result = await deleteOwnAccount(user.id, confirmation, password);
      deletionConfirmed.current = true;
      closeAccountConfirm();
      if (result.localCleanupFailed) {
        toast.error("Account deleted. Clear this site's browser data to finish removing local copies.");
      } else {
        toast.success("Account deleted");
        onClose();
        window.location.replace("/");
      }
    } catch (caught) {
      setPassword("");
      setDeletionMessage(caught instanceof Error ? caught.message : "Could not confirm account deletion.");
    } finally {
      deletingAccount.current = false;
      setIsDeletingAccount(false);
    }
  };

  const panelError = error ? <ErrorFallback error={error} resetError={() => setError(null)} title="Data management needs attention" showHomeButton={false} /> : null;
  return <><Dialog.Root open={open} modal={!showClearConfirm && !showAccountConfirm} onOpenChange={(isOpen) => { if (!isOpen && !showClearConfirm && !showAccountConfirm) { cancelInspection(); onClose(); } }}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-tooltip bg-overlay backdrop-blur-xs animate-in fade-in duration-fast" />
    <Dialog.Content ref={dialogContentRef} onInteractOutside={(event) => { if (showClearConfirm || showAccountConfirm) event.preventDefault(); }} onCloseAutoFocus={(event) => { if (!dialogContentRef.current) onCloseAutoFocus?.(event); }} className="fixed left-1/2 top-1/2 z-tooltip flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-surface border border-border-subtle bg-bg-surface shadow-lg outline-hidden animate-in zoom-in-95 duration-fast">
      <header className="flex items-start justify-between gap-4 border-b border-border-subtle bg-bg-elevated px-4 py-4 sm:px-6"><div className="flex min-w-0 items-center gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-info-bg text-info"><Database className="h-5 w-5" aria-hidden="true" /></div><div><Dialog.Title className="font-serif text-subtitle text-text-primary">Data Management</Dialog.Title><Dialog.Description className="text-small text-text-secondary">{isDemoMode ? "Create a backup, preview a restore, or clear this demo workspace." : "Create a backup or preview a restore."}</Dialog.Description></div></div><Dialog.Close asChild><button className="rounded-control p-2 text-text-secondary transition-colors hover:bg-bg-base hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus" aria-label="Close data management"><X className="h-5 w-5" aria-hidden="true" /></button></Dialog.Close></header>
      <input ref={fileInputRef} type="file" tabIndex={-1} accept=".json,application/json" disabled={isImporting} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void inspectBackup(file, activeTab === "import");
      }} className="sr-only" aria-label={activeTab === "health" ? "Backup file to check" : "Select a ResearchQuest JSON backup"} />
      <Tabs.Root value={activeTab} onValueChange={value => { cancelInspection(); setActiveTab(value); }} className="flex min-h-0 flex-1 flex-col"><Tabs.List aria-label="Data management actions" className="flex shrink-0 gap-4 overflow-x-auto border-b border-border-subtle px-4 pt-3 sm:px-6">{([["export", "Export Data"], ["import", "Import Data"], ["health", "Backup health"], ["clear", "Clear data"], ["device", "This device"]] as const).map(([value, label]) => <Tabs.Trigger key={value} value={value} className="border-b-2 border-transparent px-1 pb-3 text-small font-medium text-text-secondary outline-hidden transition-colors data-[state=active]:border-primary-500 data-[state=active]:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">{label}</Tabs.Trigger>)}</Tabs.List>
        <div className={activeTab === "export" && !panelError ? "flex min-h-0 flex-1 flex-col" : "min-h-0 overflow-y-auto p-4 sm:p-6"}>{panelError || <>
          {isInspecting && <div className="mb-3 flex flex-wrap items-center gap-2">
            <p role="status" className="text-small text-text-secondary">Reading and validating backup…</p>
            <button type="button" className="min-h-10 underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus" onClick={() => {
              cancelInspection();
              (activeTab === "import" ? chooseImportRef : chooseHealthRef).current?.focus();
            }}>Cancel backup check</button>
          </div>}
          <Tabs.Content value="export" className="min-h-0 flex-1 outline-hidden data-[state=active]:flex data-[state=active]:flex-col">
            <BackupExportPanel backup={backupExport} counts={exportCounts} connections={connectionCount} />
          </Tabs.Content>
          <Tabs.Content value="import" className="space-y-5 outline-hidden">
            <p role="alert" className="empty:sr-only text-small text-destructive">{validationMessage}</p>
            {!isInspecting && isCheckingBackup && <p role="status" className="text-small text-text-secondary">Checking the backup for matching records… Import stays blocked until this finishes.</p>}
            {!backup ? <div role="button" tabIndex={0} aria-disabled={isCheckingBackup} onClick={(event) => { if (event.target === event.currentTarget) chooseBackupFile(); }} onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); chooseBackupFile(); } }} onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }} onDragLeave={() => setIsDragging(false)} onDrop={(event) => { event.preventDefault(); setIsDragging(false); const [file] = event.dataTransfer.files; if (file) void inspectBackup(file, true); }} aria-describedby="backup-upload-help" className={`flex min-h-72 flex-col items-center justify-center rounded-surface border-2 border-dashed p-6 text-center transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus ${isDragging ? "border-border-strong bg-bg-elevated" : "border-border-moderate bg-bg-base"}`}><Upload className="mb-4 h-8 w-8 text-text-secondary" aria-hidden="true" /><h3 className="font-serif text-subtitle text-text-primary">Upload Backup File</h3><p id="backup-upload-help" className="mt-2 max-w-md text-small text-text-secondary">Drag a ResearchQuest JSON backup here, or use the button below. Press Enter or Space when this area is focused to select a file.</p><button ref={chooseImportRef} type="button" aria-disabled={isCheckingBackup} onClick={chooseBackupFile} className="mt-5 min-h-10 rounded-control border border-border-moderate bg-bg-surface px-4 py-2 text-small font-medium text-text-primary transition-colors hover:bg-bg-elevated focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">Select backup file</button></div> : <div className="space-y-5"><section className="rounded-surface border border-border-subtle bg-bg-elevated p-4"><div className="flex items-start justify-between gap-3"><div className="flex gap-3"><FileJson className="mt-0.5 h-5 w-5 shrink-0 text-info" aria-hidden="true" /><div><h3 className="text-small font-medium text-text-primary">{importFile?.name}</h3><p className="mt-1 text-caption text-text-secondary">Backup from {backup.metadata.timestamp ? new Date(backup.metadata.timestamp).toLocaleDateString() : "an unknown date"} · format {String(backup.metadata.version)}</p></div></div><button disabled={isImporting} onClick={() => { if (!importInFlight.current) resetImport(); }} className="text-caption disabled:opacity-50 font-medium text-text-secondary underline hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">Remove</button></div></section>
            {!importResult && importIntegrity === "mismatch" && <IntegrityNote result="mismatch" />}
            {!importResult && backup.metadata.consistency === "unverified" && (
              <p role="status" className="rounded-surface border border-warning bg-warning-bg p-4 text-small text-warning">
                This backup may be incomplete. You can restore the records it contains.
              </p>
            )}
            {!importResult && isCopy && <p role="status" className="text-small text-text-secondary">This backup is from another account. Its records are added to yours as copies, and the links between them are kept.</p>}
            {!importResult && importFile && importFile.size > RESTORE_CALL_BYTES && <p role="status" className="text-small text-text-secondary">This backup is too large to restore in one step. If a step fails, the records already restored stay, and importing the file again adds the rest.</p>}
            {!importResult && <section aria-label="Backup manifest" className="rounded-surface border border-border-subtle bg-bg-elevated p-4 text-small">
              <p className="font-medium text-text-primary">What this backup contains</p>
              <ul className="mt-2 space-y-1 text-text-secondary">{ENTITY_KEYS.map((key) => <li key={key}>{labels[key]}: {manifestState(backup, key)}</li>)}</ul>
            </section>}
            {importResult ? <section className="rounded-surface border border-success bg-success-bg p-4"><p className="text-small font-medium text-success">Import complete</p><p className="mt-1 text-small text-text-secondary">Added {countLabel(importResult.imported - (importResult.connections ?? 0), "record", "records")}{(importResult.connections ?? 0) > 0 && <> and {countLabel(importResult.connections ?? 0, "topic connection", "topic connections")}</>}. Skipped {countLabel(importResult.skipped, "record", "records")} with IDs already in use.</p>{(importResult.skippedConnections ?? 0) > 0 && <p role="status" className="mt-1 text-small text-text-primary">{countLabel(importResult.skippedConnections ?? 0, "topic connection was", "topic connections were")} skipped because a related record was not imported.</p>}{(importResult.notRestored ?? 0) > 0 && <p role="status" className="mt-1 text-small text-text-primary">{countLabel(importResult.notRestored ?? 0, "research goal was", "research goals were")} not restored.</p>}<div className="mt-4 flex flex-wrap justify-end gap-3">{backup && <button type="button" onClick={() => downloadFile(JSON.stringify(importResult.receipt, null, 2), `researchquest_restore_receipt_${importResult.restoredAt.slice(0, 10)}.json`, "application/json")} className="min-h-10 rounded-control border border-border-moderate px-4 py-2 text-small font-medium text-text-primary hover:bg-bg-elevated focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">Download receipt</button>}<button onClick={onClose} className="min-h-10 rounded-control bg-primary-500 px-4 py-2 text-small font-medium text-bg-surface hover:bg-primary-600 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">Done</button></div></section> : <><section><h3 className="text-small font-medium text-text-primary">Import preview</h3><p className="mt-1 text-small text-text-secondary">Choose exactly what to add. {countLabel(selectedRecords + projectRecords, "record", "records")} selected.</p><fieldset disabled={isImporting} className="mt-3"><EntityCheckboxes counts={importCounts} selection={importSelection} suffix="found" onChange={(key, checked) => { if (!importInFlight.current) setImportSelection((current) => ({ ...current, [key]: checked })); }} /></fieldset>{pairCount > 0 && <label className="mt-3 flex items-center gap-3 text-small">
              <input type="checkbox" checked={includeProjectRestore} disabled={isImporting} onChange={(event) => { if (!importInFlight.current) setIncludeProjectRestore(event.target.checked); }} />
              Projects and Milestones ({countLabel(backup.researchProjects?.length ?? 0, "project", "projects")}, {countLabel(backup.researchMilestones?.length ?? 0, "milestone", "milestones")})
            </label>}</section><section className="rounded-surface border border-warning bg-warning-bg p-4"><div className="flex gap-3"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" /><div><p className="text-small font-medium text-warning">Conflict policy: preserve existing on conflict</p><p className="mt-1 text-small text-text-secondary">{verified && `${countLabel(skippedRecords, "matching-ID record", "matching-ID records")} will be skipped. `}Existing data is never replaced.</p>
              {verified && skippedRecords > 0 && user && <BackupDiff key={`${preflightSequence.current}${JSON.stringify(importSelection)}`} ownerId={user.id} checks={selectedChecks.filter(({ table }) => ENTITY_KEYS.some((key) => tableForEntity(key) === table))} />}
              {verified && skippedUnlinkable > 0 && <p role="status" className="mt-1 text-small text-text-secondary">{countLabel(skippedUnlinkable, "topic connection", "topic connections")} will be skipped because a related note, paper, or idea is not being imported and is not already saved.</p>}
              {verified && skippedTopicLinks > 0 && <p className="mt-1 text-small text-text-secondary">{countLabel(skippedTopicLinks, "matching topic connection", "matching topic connections")} will also be skipped.</p>}
            </div></div></section>
            {retryCategories.length > 0 && (
              <section className="space-y-2 text-small text-text-secondary">
                {!isCheckingBackup && <p role="alert">Import is blocked: matching record counts are unavailable for some selected categories. Reconnect and retry the checks, or deselect those categories.</p>}
                <ul className="space-y-2">
                  {retryCategories.map(key => (
                    <li key={key}>
                      <button type="button" data-conflict-retry="" aria-disabled={isCheckingBackup} onClick={(event) => { void retryConflictChecks(key, event.currentTarget); }} className="min-h-10 rounded-control border border-border-moderate px-4 font-medium text-text-primary hover:bg-bg-elevated focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">
                        Retry {labels[key]} check
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <ImportPreviewActions newRecords={newRecords} newTopicLinks={newTopicLinks} newQuests={newQuests} projectRecords={projectRecords} selectedRecords={selectedRecords + projectRecords} isImporting={isImporting} verified={verified} cancelRef={cancelImportRef} importRef={importActionRef} onCancel={() => { if (!importInFlight.current) resetImport(); }} onImport={handleImport} />
            </>}</div>}</Tabs.Content>
          <Tabs.Content value="health" className="space-y-3">
            <button ref={chooseHealthRef} type="button" onClick={chooseBackupFile} className="min-h-10 underline">Check a backup file</button>
            {currentHealth?.error ? <p role="alert">{currentHealth.error}</p> : currentHealth?.summary ? <div role="status" className="space-y-2">
              {currentHealth.integrity !== "mismatch" && <p><strong>{currentHealth.summary.verified ? "Verified" : "Unverified"}</strong>{currentHealth.summary.verified ? " · Full snapshot" : " · Completeness unknown"}</p>}
              {currentHealth.integrity && <IntegrityNote result={currentHealth.integrity} />}
              <dl className="text-small">{(["tasks", "notes", "papers", "researchGoals"] as const).map((key, i) => <div key={key}><dt>{labels[key]}</dt><dd>{currentHealth.summary?.counts[i]}</dd></div>)}</dl>
              {currentHealth.summary?.projectCounts && <p>{currentHealth.summary.projectCounts.projects} projects · {currentHealth.summary.projectCounts.milestones} milestones</p>}
              <p>{currentHealth.finding ?? "Check the saved file for preview findings."}</p>
            </div> : !isInspecting && <p role="status" className="text-small text-text-secondary">{currentHealth ? "Checking backup…" : "No backup checked yet."}</p>}
          </Tabs.Content>
          <Tabs.Content value="device"><DeviceCopies userId={user?.id} /></Tabs.Content>
          <Tabs.Content value="clear" className="space-y-5 outline-hidden">{isDemoMode ? <><section className="rounded-surface border border-destructive bg-destructive-bg p-4"><div className="flex gap-3"><Trash2 className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden="true" /><div><h3 className="text-small font-medium text-destructive">Permanently clear research data</h3><p className="mt-1 text-small text-text-secondary">This deletes your notes, papers, ideas, tasks, topics, topic connections and review quests. Exact counts are listed once the next step has backed them up. Your profile and progress, research goals, Projects and Milestones, and feeds stay. This cannot be undone.</p></div></div></section><div className="flex justify-end"><button ref={clearButtonRef} onClick={() => { if (!isDemoMode) return; clearReceipt.current = null; setClearBackupStatus("idle"); setClearBackupError(""); setShowClearConfirm(true); }} disabled={!user?.id} className="inline-flex min-h-10 items-center gap-2 rounded-control bg-destructive px-4 py-2 text-small font-medium text-destructive-foreground hover:bg-destructive-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50"><Trash2 className="h-4 w-4" aria-hidden="true" />Clear all data</button></div></> : <section className="rounded-surface border border-border-subtle bg-bg-elevated p-4"><h3 className="text-small font-medium text-text-primary">Clear all data is temporarily unavailable</h3><p className="mt-1 text-small text-text-secondary">Your data can still be downloaded. Open Export Data and choose Download Backup.</p></section>}
            {(isDemoMode || accountDeletionEnabled) && (
              <section className="space-y-3 rounded-surface border border-destructive p-4">
                <h3 className="text-small font-medium text-destructive">{isDemoMode ? "Reset demo workspace" : "Delete account"}</h3>
                <p className="text-small text-text-secondary">
                  {isDemoMode ? "Restore the sample workspace on this device." : "Permanently remove your sign-in and all account data, including research records, API keys, and feed sources. This cannot be undone."}
                </p>
                {!isDemoMode && (
                  <button type="button" onClick={() => setActiveTab("export")} className="min-h-10 text-small text-text-primary underline">
                    Download a backup first
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowAccountConfirm(true)}
                  disabled={!isDemoMode && (!user?.id || deletionConfirmed.current)}
                  className="min-h-10 rounded-control bg-destructive px-4 text-small font-medium text-destructive-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50"
                >
                  {isDemoMode ? "Reset demo" : "Delete my account"}
                </button>
              </section>
            )}
          </Tabs.Content>

        </>}</div></Tabs.Root>
    </Dialog.Content></Dialog.Portal></Dialog.Root>
    <ConfirmDialog isOpen={isDemoMode && showClearConfirm} onClose={() => { if (!clearBackupInFlight.current) setShowClearConfirm(false); }} onCloseAutoFocus={(event) => { event.preventDefault(); clearButtonRef.current?.focus({ preventScroll: true }); }} onConfirm={clearAllData} title="Clear all research data" message="Back up first. This deletes notes, papers, ideas, tasks, topics, connections and review quests. Your profile and progress, goals, Projects and feeds stay." confirmText="Delete everything" cancelText="Keep my data" variant="danger" isLoading={isClearing} disableConfirm={clearBackupStatus !== "downloaded" || clearReceipt.current?.ownerId !== user?.id}
      supplementalAction={<section aria-label="Back up before deleting" className="space-y-2">
        <button type="button" disabled={clearBackupStatus === "running" || isClearing} onClick={() => void backupBeforeClear()} className="rounded-control border border-border-moderate px-3 py-2 text-small font-medium disabled:opacity-50">
          {clearBackupStatus === "running" ? "Preparing backup…" : clearBackupStatus === "failed" ? "Retry backup" : "Download a backup first"}
        </button>
        {clearBackupStatus === "downloaded" && <p role="status">Backup download started. Check that the file saved before confirming deletion.</p>}
        {clearBackupStatus === "downloaded" && clearReceipt.current && <ClearCounts counts={clearReceipt.current.counts} />}
        {clearBackupError && <p role="alert">{clearBackupError}{clearBackupStatus === "failed" ? " No data was deleted." : ""}</p>}
      </section>} />
    <ConfirmDialog
      isOpen={(isDemoMode || accountDeletionEnabled) && showAccountConfirm}
      onClose={closeAccountConfirm}
      onConfirm={isDemoMode ? resetDemoWorkspace : handleDeleteAccount}
      title={isDemoMode ? "Reset demo workspace" : "Permanently delete your account?"}
      message={isDemoMode ? "Your changes to this demo will be replaced with the original sample data." :
        "This deletes your sign-in and all account data, including API keys and feed sources. It cannot be undone."}
      confirmText={isDemoMode ? "Reset demo" : "Permanently delete account"}
      disableConfirm={!isDemoMode && (confirmation !== "DELETE" || !password)}
      isLoading={isDeletingAccount}
      supplementalAction={!isDemoMode && (
        <div className="space-y-3">
          <label className="block text-small text-text-primary">
            Type DELETE to confirm
            <input value={confirmation} autoComplete="off" spellCheck={false} disabled={isDeletingAccount}
              onChange={(event) => setConfirmation(event.target.value)}
              className="mt-1 block w-full rounded-control border border-border-moderate bg-bg-base p-2" />
          </label>
          <label className="block text-small text-text-primary">
            Current password
            <input value={password} type="password" autoComplete="current-password" disabled={isDeletingAccount}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-1 block w-full rounded-control border border-border-moderate bg-bg-base p-2" />
          </label>
          {deletionMessage && <p role="alert" className="text-small text-destructive">{deletionMessage}</p>}
        </div>
      )}
    />
  </>;
}
