import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Tabs from "@radix-ui/react-tabs";
import { AlertTriangle, Check, Database, Download, FileJson, Loader2, Trash2, Upload, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { toast } from "sonner";
import { isDemoMode, supabase } from "../../lib/supabase";
import { useAppStore } from "../../store/appStore";
import { useLibraryPagingStore } from "../../store/libraryPagingStore";
import { resetTopicsCache } from "../../hooks/useTopics";
import { downloadClearBackup } from "../../utils/clearBackup";
import { validBackupGoals } from "../../utils/backupGoal";
import { isBackupQuest } from "../../utils/backupQuest";
import { readOwnedRows } from "../../utils/backupRows";
import { exportData } from "../../utils/export";
import { importData } from "../../utils/import";
import { validateFileSize } from "../../utils/security";
import type { Idea, Note, Paper } from "../../types/database";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { ErrorFallback } from "../ui/ErrorFallback";

const LEGACY_ENTITY_KEYS = ["notes", "papers", "ideas", "tasks", "topics"] as const;
const ENTITY_KEYS = [...LEGACY_ENTITY_KEYS, "researchGoals"] as const;
const tableForEntity = (key: (typeof ENTITY_KEYS)[number]) => key === "researchGoals" ? "research_goals" : key;
/** Library tables the app loads a page at a time (older rows on demand). */
const PAGED_KEYS = ["notes", "papers", "ideas"] as const;
type PagedKey = (typeof PAGED_KEYS)[number];
type EntityKey = (typeof ENTITY_KEYS)[number];
type Selection = Record<EntityKey, boolean>;
type Counts = Record<EntityKey, number>;

type BackupData = {
  metadata: { appName: "ResearchQuest"; timestamp?: string };
  notes: unknown[];
  papers: unknown[];
  ideas: unknown[];
  tasks: unknown[];
  topics: unknown[];
  topicNotes?: unknown[];
  topicPapers?: unknown[];
  topicIdeas?: unknown[];
  topicQuests?: unknown[];
  researchGoals?: unknown[];
  [key: string]: unknown;
};

function isBackupData(value: unknown): value is BackupData {
  if (typeof value !== "object" || value === null) return false;
  const obj = value as Record<string, unknown>;
  if (
    typeof obj.metadata !== "object" ||
    obj.metadata === null ||
    (obj.metadata as Record<string, unknown>).appName !== "ResearchQuest"
  ) {
    return false;
  }
  for (const key of LEGACY_ENTITY_KEYS) {
    if (!Array.isArray(obj[key])) return false;
  }
  if (!validBackupGoals(obj.researchGoals)) return false;
  const quests = obj["topicQuests"];
  return quests === undefined || (Array.isArray(quests) && quests.every(isBackupQuest)
    && new Set(quests.map(({ id }) => id)).size === quests.length);
}

const EMPTY_COUNTS: Counts = { notes: 0, papers: 0, ideas: 0, tasks: 0, topics: 0, researchGoals: 0 };
const labels: Record<EntityKey, string> = { notes: "Notes", papers: "Papers", ideas: "Ideas", tasks: "Tasks", topics: "Topics", researchGoals: "Research goals" };
const TOPIC_LINK_TABLES = [
  ["topicNotes", "topic_notes"],
  ["topicPapers", "topic_papers"],
  ["topicIdeas", "topic_ideas"],
] as const;

const countLabel = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

function hasStringId(value: unknown): value is { readonly id: string } {
  return typeof value === "object" && value !== null && "id" in value && typeof value.id === "string";
}

function selectedCount(counts: Counts, selection: Selection): number {
  return ENTITY_KEYS.reduce((total, key) => total + (selection[key] ? counts[key] : 0), 0);
}

interface ImportPreviewActionsProps {
  newRecords: number;
  newTopicLinks: number;
  selectedRecords: number;
  newQuests: number;
  isImporting: boolean;
  onCancel: () => void;
  onImport: () => void;
}

function ImportPreviewActions({ newRecords, newTopicLinks, newQuests, selectedRecords, isImporting, onCancel, onImport }: ImportPreviewActionsProps) {
  const hasNewData = newRecords + newTopicLinks + newQuests > 0;
  const importLabel = newRecords > 0
    ? `Import ${countLabel(newRecords, "new record", "new records")}`
    : newTopicLinks > 0
      ? `Import ${countLabel(newTopicLinks, "new topic connection", "new topic connections")}`
      : `Import ${countLabel(newQuests, "review quest", "review quests")}`;
  return (
    <>
      <div role="status" className="text-small text-text-secondary">
        {!hasNewData && <p>{selectedRecords === 0 ? "Select at least one record type to import." : "Nothing new to import."}</p>}
        {newRecords > 0 && <p>{countLabel(newRecords, "new record", "new records")} will be added.</p>}
        {newTopicLinks > 0 && <p>{countLabel(newTopicLinks, "new topic connection", "new topic connections")} will be added with Topics.</p>}
        {newQuests > 0 && <p>{countLabel(newQuests, "review quest", "review quests")} will be added with Topics.</p>}
      </div>
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button onClick={onCancel} disabled={isImporting} className="min-h-10 rounded-control border border-border-moderate px-4 py-2 text-small font-medium text-text-primary hover:bg-bg-elevated focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-50">Cancel without importing</button>
        {hasNewData && <button onClick={onImport} disabled={isImporting} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-control bg-primary-500 px-4 py-2 text-small font-medium text-bg-surface hover:bg-primary-600 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50">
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
  const [activeTab, setActiveTab] = useState("export");
  const [exportSelection, setExportSelection] = useState({ user: true, ...Object.fromEntries(ENTITY_KEYS.map((key) => [key, true])) } as Selection & { user: boolean });
  const [backup, setBackup] = useState<BackupData | null>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importSelection, setImportSelection] = useState<Selection>({ ...EMPTY_COUNTS, notes: true, papers: true, ideas: true, tasks: true, topics: true, researchGoals: true });
  const [conflicts, setConflicts] = useState<Counts>(EMPTY_COUNTS);
  const [topicLinks, setTopicLinks] = useState({ total: 0, conflicts: 0 });
  const [questConflicts, setQuestConflicts] = useState(0);
  const [isCheckingBackup, setIsCheckingBackup] = useState(false);
  const checkingBackup = useRef(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const clearButtonRef = useRef<HTMLButtonElement>(null);
  const clearBackupInFlight = useRef(false);
  const [clearBackupStatus, setClearBackupStatus] = useState<"idle" | "running" | "downloaded" | "failed">("idle");
  const [clearBackupError, setClearBackupError] = useState("");
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [importResult, setImportResult] = useState<{ readonly imported: number; readonly skipped: number; readonly notRestored?: number } | null>(null);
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

  const knownGoalCount = goalCount?.owner === user?.id ? goalCount?.count : undefined;
  const exportCounts: Counts = { notes: serverCounts.notes ?? notes.length, papers: serverCounts.papers ?? papers.length, ideas: serverCounts.ideas ?? ideas.length, tasks: tasks.length, topics: Object.keys(topics).length, researchGoals: knownGoalCount ?? 0 };
  const importCounts: Counts = backup ? Object.fromEntries(ENTITY_KEYS.map((key) => [key, (backup[key] ?? []).length])) as Counts : EMPTY_COUNTS;
  const selectedRecords = selectedCount(importCounts, importSelection);
  const skippedRecords = selectedCount(conflicts, importSelection);
  const newRecords = selectedRecords - skippedRecords;
  const selectedTopicLinks = importSelection.topics ? topicLinks : { total: 0, conflicts: 0 };
  const newTopicLinks = selectedTopicLinks.total - selectedTopicLinks.conflicts;
  const skippedTopicLinks = selectedTopicLinks.conflicts;
  const newQuests = importSelection.topics ? (backup?.topicQuests?.length ?? 0) - questConflicts : 0;
  const hasNewData = newRecords + newTopicLinks + newQuests > 0;
  const resetImport = () => { setBackup(null); setImportFile(null); setConflicts(EMPTY_COUNTS); setTopicLinks({ total: 0, conflicts: 0 }); setImportResult(null); if (fileInputRef.current) fileInputRef.current.value = ""; };

  const [exportMessage, setExportMessage] = useState("");
  const handleExport = async () => {
    setExportMessage("");
    if (!user?.id) { setError(new Error("Unauthorized export attempt")); return; }
    try {
      // A partly loaded library would silently drop its older rows from the backup.
      const complete = async <T extends { id: string; user_id: string }>(key: PagedKey, loaded: T[]) =>
        !exportSelection[key] ? [] : partialTables.includes(key) ? readOwnedRows<T>(key, user.id) : loaded;
      const [fullNotes, fullPapers, fullIdeas] = await Promise.all([
        complete<Note>("notes", notes), complete<Paper>("papers", papers), complete<Idea>("ideas", ideas),
      ]);
      await exportData({ userId: user.id, includeResearchGoals: exportSelection.researchGoals, user: exportSelection.user ? user : null, notes: fullNotes, papers: fullPapers, ideas: fullIdeas, tasks: exportSelection.tasks ? tasks : [], topics: exportSelection.topics ? Object.values(topics).map(({ id, user_id, name, description, created_at, updated_at }) => ({ id, user_id, name, ...(description === undefined ? {} : { description }), created_at, updated_at })) : [] });
      toast.success("Backup download started");
    } catch (caught) { setExportMessage(caught instanceof Error ? caught.message : "Backup export failed"); }
  };

  const countConflicts = async (table: string, rows: unknown[]) => {
    const ids = rows.filter(hasStringId).map(({ id }) => id);
    if (ids.length === 0) return 0;
    const query = supabase.from(table).select("id", { count: "exact", head: true });
    const { count, error: queryError } = await (table === "research_goals"
      ? query.eq("user_id", user?.id ?? "").in("id", ids)
      : query.in("id", ids));
    if (queryError) throw queryError;
    return count ?? 0;
  };

  const chooseBackupFile = () => {
    if (!checkingBackup.current) fileInputRef.current?.click();
  };

  const processFile = async (file: File) => {
    if (checkingBackup.current) return;
    setValidationMessage("");
    if (fileInputRef.current) fileInputRef.current.value = "";
    const size = validateFileSize(file);
    if (!size.valid) { setValidationMessage(size.message || "Backup file is too large"); return; }
    checkingBackup.current = true;
    setIsCheckingBackup(true);
    try {
      const contents = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(contents);
      } catch (caught) {
        if (!(caught instanceof SyntaxError)) throw caught;
        setValidationMessage("This file is not valid JSON.");
        return;
      }
      if (!isBackupData(parsed)) {
        setValidationMessage("This is not a valid ResearchQuest backup.");
        return;
      }
      const selection = Object.fromEntries(ENTITY_KEYS.map((key) => [key, (parsed[key] ?? []).length > 0])) as Selection;
      const [recordConflicts, linkCounts, matchingQuests] = await Promise.all([
        Promise.all(ENTITY_KEYS.map(async (key) => [key, await countConflicts(tableForEntity(key), parsed[key] ?? [])] as const)),
        Promise.all(TOPIC_LINK_TABLES.map(async ([key, table]) => {
          const rows = selection.topics && Array.isArray(parsed[key]) ? parsed[key] : [];
          return { total: rows.length, conflicts: await countConflicts(table, rows) };
        })),
        countConflicts("topic_quests", selection.topics ? parsed.topicQuests ?? [] : []),
      ]);
      setQuestConflicts(matchingQuests);
      setConflicts(Object.fromEntries(recordConflicts) as Counts);
      setTopicLinks(linkCounts.reduce((sum, entry) => ({
        total: sum.total + entry.total, conflicts: sum.conflicts + entry.conflicts,
      }), { total: 0, conflicts: 0 }));
      setImportFile(file);
      setBackup(parsed);
      setImportSelection(selection);
      setImportResult(null);
    } catch (caught) {
      resetImport();
      setError(caught instanceof Error ? caught : new Error("Could not read the backup file."));
    } finally {
      checkingBackup.current = false;
      setIsCheckingBackup(false);
    }
  };

  const handleImport = async () => {
    if (!backup || !user?.id || !hasNewData || isImporting) return;
    setIsImporting(true);
    try {
      const payload = { ...backup, ...Object.fromEntries(ENTITY_KEYS.filter((key) => key !== "researchGoals" || backup.researchGoals !== undefined).map((key) => [key, importSelection[key] ? backup[key] ?? [] : []])), topicNotes: importSelection.topics ? backup.topicNotes ?? [] : [], topicPapers: importSelection.topics ? backup.topicPapers ?? [] : [], topicIdeas: importSelection.topics ? backup.topicIdeas ?? [] : [], ...(backup.topicQuests === undefined ? {} : { topicQuests: importSelection.topics ? backup.topicQuests : [] }) };
      const result = await importData(new File([JSON.stringify(payload)], "import.json", { type: "application/json" }), user.id);
      if (!result.success) throw new Error(result.error);
      resetTopicsCache();
      setImportResult(result);
    } catch (caught) { setError(caught instanceof Error ? caught : new Error("Backup import failed.")); } finally { setIsImporting(false); }
  };

  const backupBeforeClear = async () => {
    if (!isDemoMode || !user?.id || clearBackupInFlight.current || isClearing) return;
    clearBackupInFlight.current = true;
    setClearBackupStatus("running");
    setClearBackupError("");
    try {
      await downloadClearBackup(user.id);
      setClearBackupStatus("downloaded");
    } catch (caught) {
      setClearBackupStatus("failed");
      setClearBackupError(caught instanceof Error ? caught.message : "Could not download the backup.");
    } finally {
      clearBackupInFlight.current = false;
    }
  };

  const clearAllData = async () => {
    if (!isDemoMode || !user?.id || clearBackupInFlight.current || clearBackupStatus === "failed") return;
    setIsClearing(true);
    try {
      for (const table of ["topic_notes", "topic_papers", "topic_ideas", "topic_quests", "notes", "papers", "ideas", "tasks", "topics"]) {
        const { error: deleteError } = await supabase.from(table).delete().eq("user_id", user.id);
        if (deleteError) throw deleteError;
      }
      useAppStore.setState({ notes: [], papers: [], ideas: [], tasks: [], topics: {} }); resetTopicsCache(); setShowClearConfirm(false); toast.success("Research data cleared");
    } catch (caught) { setError(caught instanceof Error ? caught : new Error("Could not clear research data.")); } finally { setIsClearing(false); }
  };

  const panelError = error ? <ErrorFallback error={error} resetError={() => setError(null)} title="Data management needs attention" showHomeButton={false} /> : null;
  const checkboxes = (counts: Counts, selection: Selection, onChange: (key: EntityKey, checked: boolean) => void, suffix: string) => <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{ENTITY_KEYS.map((key) => <label key={key} className="flex min-h-12 items-center gap-3 rounded-control border border-border-subtle bg-bg-base p-3 text-small has-checked:border-border-strong has-checked:bg-bg-elevated"><input type="checkbox" checked={selection[key]} disabled={counts[key] === 0 && !(key === "researchGoals" && suffix === "included" && knownGoalCount === undefined)} onChange={(event) => onChange(key, event.target.checked)}
    className="h-4 w-4 accent-primary-500 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
  /><span className="min-w-0 flex-1 text-text-primary">{labels[key]}<span className="ml-2 text-caption text-text-tertiary">{key === "researchGoals" && suffix === "included" && knownGoalCount === undefined ? "count unavailable" : `${counts[key]} ${suffix}`}</span></span></label>)}</div>;

  return <><Dialog.Root open={open} modal={!showClearConfirm} onOpenChange={(isOpen) => { if (!isOpen && !showClearConfirm) onClose(); }}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-tooltip bg-overlay backdrop-blur-xs animate-in fade-in duration-fast" />
    <Dialog.Content ref={dialogContentRef} onInteractOutside={(event) => { if (showClearConfirm) event.preventDefault(); }} onCloseAutoFocus={(event) => { if (!dialogContentRef.current) onCloseAutoFocus?.(event); }} className="fixed left-1/2 top-1/2 z-tooltip flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-surface border border-border-subtle bg-bg-surface shadow-lg outline-hidden animate-in zoom-in-95 duration-fast">
      <header className="flex items-start justify-between gap-4 border-b border-border-subtle bg-bg-elevated px-4 py-4 sm:px-6"><div className="flex min-w-0 items-center gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-info-bg text-info"><Database className="h-5 w-5" aria-hidden="true" /></div><div><Dialog.Title className="font-serif text-subtitle text-text-primary">Data Management</Dialog.Title><Dialog.Description className="text-small text-text-secondary">{isDemoMode ? "Create a backup, preview a restore, or clear this demo workspace." : "Create a backup or preview a restore."}</Dialog.Description></div></div><Dialog.Close asChild><button className="rounded-control p-2 text-text-secondary transition-colors hover:bg-bg-base hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus" aria-label="Close data management"><X className="h-5 w-5" aria-hidden="true" /></button></Dialog.Close></header>
      <Tabs.Root value={activeTab} onValueChange={setActiveTab} className="flex min-h-0 flex-1 flex-col"><Tabs.List aria-label="Data management actions" className="flex shrink-0 gap-4 overflow-x-auto border-b border-border-subtle px-4 pt-3 sm:px-6">{([["export", "Export Data"], ["import", "Import Data"], ["clear", "Clear data"]] as const).map(([value, label]) => <Tabs.Trigger key={value} value={value} className="border-b-2 border-transparent px-1 pb-3 text-small font-medium text-text-secondary outline-hidden transition-colors data-[state=active]:border-primary-500 data-[state=active]:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">{label}</Tabs.Trigger>)}</Tabs.List>
        <div className={activeTab === "export" && !panelError ? "flex min-h-0 flex-1 flex-col" : "min-h-0 overflow-y-auto p-4 sm:p-6"}>{panelError || <>
          <Tabs.Content value="export" className="min-h-0 flex-1 outline-hidden data-[state=active]:flex data-[state=active]:flex-col">
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
              <section className="rounded-surface border border-border-subtle bg-bg-elevated p-4">
                <p className="text-small font-medium text-text-primary">Backup contents</p>
                <p className="mt-1 text-small text-text-secondary">
                  Your download contains the selected records below{exportSelection.user ? ", your profile and progress" : ""}, plus all topic connections stored for this account.
                </p>
                <p className="mt-3 font-mono text-small tabular-nums text-text-primary">
                  {selectedCount(exportCounts, exportSelection)} selected research records
                </p>
              </section>
              {checkboxes(exportCounts, exportSelection, (key, checked) => setExportSelection((current) => ({ ...current, [key]: checked })), "included")}
              <label className="flex min-h-12 items-center gap-3 rounded-control border border-border-subtle bg-bg-base p-3 text-small has-checked:border-border-strong has-checked:bg-bg-elevated">
                <input
                  type="checkbox"
                  checked={exportSelection.user}
                  onChange={(event) => setExportSelection((current) => ({ ...current, user: event.target.checked }))}
                  className="h-4 w-4 accent-primary-500 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"
                />
                <span className="text-text-primary">Profile and progress <span className="ml-2 text-caption text-text-tertiary">included</span></span>
              </label>
            </div>
            <div className="flex shrink-0 flex-col items-end justify-end gap-3 border-t border-border-subtle px-4 py-3 sm:flex-row sm:items-center sm:px-6">
              <p role="alert" className="w-full text-small text-destructive empty:sr-only sm:flex-1">{exportMessage}</p>
              <button type="button" onClick={handleExport} className="inline-flex min-h-10 items-center gap-2 rounded-control bg-primary-500 px-4 py-2 text-small font-medium text-bg-surface transition-colors hover:bg-primary-600 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus"><Download className="h-4 w-4" aria-hidden="true" />Download Backup <span className="font-mono tabular-nums">({selectedCount(exportCounts, exportSelection)} records)</span></button>
            </div>
          </Tabs.Content>
          <Tabs.Content value="import" className="space-y-5 outline-hidden">
            <p role="alert" className="empty:sr-only text-small text-destructive">{validationMessage}</p>
            {isCheckingBackup && <p role="status" className="text-small text-text-secondary">Checking the backup for matching records…</p>}
            {!backup ? <div role="button" tabIndex={0} aria-disabled={isCheckingBackup} onClick={(event) => { if (event.target === event.currentTarget) chooseBackupFile(); }} onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); chooseBackupFile(); } }} onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }} onDragLeave={() => setIsDragging(false)} onDrop={(event) => { event.preventDefault(); setIsDragging(false); const [file] = event.dataTransfer.files; if (file) void processFile(file); }} aria-describedby="backup-upload-help" className={`flex min-h-72 flex-col items-center justify-center rounded-surface border-2 border-dashed p-6 text-center transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus ${isDragging ? "border-border-strong bg-bg-elevated" : "border-border-moderate bg-bg-base"}`}><Upload className="mb-4 h-8 w-8 text-text-secondary" aria-hidden="true" /><h3 className="font-serif text-subtitle text-text-primary">Upload Backup File</h3><p id="backup-upload-help" className="mt-2 max-w-md text-small text-text-secondary">Drag a ResearchQuest JSON backup here, or use the button below. Press Enter or Space when this area is focused to select a file.</p><button type="button" aria-disabled={isCheckingBackup} onClick={chooseBackupFile} className="mt-5 min-h-10 rounded-control border border-border-moderate bg-bg-surface px-4 py-2 text-small font-medium text-text-primary transition-colors hover:bg-bg-elevated focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">Select backup file</button><input ref={fileInputRef} type="file" accept="application/json,.json" onChange={(event) => { const [file] = Array.from(event.target.files ?? []); if (file) void processFile(file); }} className="sr-only" aria-label="Select a ResearchQuest JSON backup" /></div> : <div className="space-y-5"><section className="rounded-surface border border-border-subtle bg-bg-elevated p-4"><div className="flex items-start justify-between gap-3"><div className="flex gap-3"><FileJson className="mt-0.5 h-5 w-5 shrink-0 text-info" aria-hidden="true" /><div><h3 className="text-small font-medium text-text-primary">{importFile?.name}</h3><p className="mt-1 text-caption text-text-secondary">Backup from {backup.metadata.timestamp ? new Date(backup.metadata.timestamp).toLocaleDateString() : "an unknown date"}</p></div></div><button onClick={resetImport} className="text-caption font-medium text-text-secondary underline hover:text-text-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">Remove</button></div></section>{importResult ? <section className="rounded-surface border border-success bg-success-bg p-4"><p className="text-small font-medium text-success">Import complete</p><p className="mt-1 text-small text-text-secondary">Added {countLabel(importResult.imported, "record", "records")}. Preserved {countLabel(importResult.skipped, "matching existing record", "matching existing records")}.</p>{(importResult.notRestored ?? 0) > 0 && <p role="status" className="mt-1 text-small text-text-primary">{countLabel(importResult.notRestored ?? 0, "research goal was", "research goals were")} not restored.</p>}<div className="mt-4 flex justify-end"><button onClick={onClose} className="min-h-10 rounded-control bg-primary-500 px-4 py-2 text-small font-medium text-bg-surface hover:bg-primary-600 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus">Done</button></div></section> : <><section><h3 className="text-small font-medium text-text-primary">Import preview</h3><p className="mt-1 text-small text-text-secondary">Choose exactly what to add. {countLabel(selectedRecords, "record", "records")} selected.</p><div className="mt-3">{checkboxes(importCounts, importSelection, (key, checked) => setImportSelection((current) => ({ ...current, [key]: checked })), "found")}</div></section><section className="rounded-surface border border-warning bg-warning-bg p-4"><div className="flex gap-3"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" /><div><p className="text-small font-medium text-warning">Conflict policy: preserve existing on conflict</p><p className="mt-1 text-small text-text-secondary">{countLabel(skippedRecords, "matching-ID record", "matching-ID records")} will be skipped. Existing data is never replaced.</p>
              {skippedTopicLinks > 0 && <p className="mt-1 text-small text-text-secondary">{countLabel(skippedTopicLinks, "matching topic connection", "matching topic connections")} will also be skipped.</p>}
            </div></div></section>
            <ImportPreviewActions newRecords={newRecords} newTopicLinks={newTopicLinks} newQuests={newQuests} selectedRecords={selectedRecords} isImporting={isImporting} onCancel={resetImport} onImport={handleImport} />
            </>}</div>}</Tabs.Content>
          <Tabs.Content value="clear" className="space-y-5 outline-hidden">{isDemoMode ? <><section className="rounded-surface border border-destructive bg-destructive-bg p-4"><div className="flex gap-3"><Trash2 className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden="true" /><div><h3 className="text-small font-medium text-destructive">Permanently clear research data</h3><p className="mt-1 text-small text-text-secondary">This deletes {exportCounts.notes} notes, {exportCounts.papers} papers, {exportCounts.ideas} ideas, {tasks.length} tasks, {Object.keys(topics).length} topics, and all topic connections and review quests from this account. This cannot be undone.</p></div></div></section><div className="flex justify-end"><button ref={clearButtonRef} onClick={() => { if (!isDemoMode) return; setClearBackupStatus("idle"); setClearBackupError(""); setShowClearConfirm(true); }} disabled={!user?.id} className="inline-flex min-h-10 items-center gap-2 rounded-control bg-destructive px-4 py-2 text-small font-medium text-destructive-foreground hover:bg-destructive-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50"><Trash2 className="h-4 w-4" aria-hidden="true" />Clear all data</button></div></> : <section className="rounded-surface border border-border-subtle bg-bg-elevated p-4"><h3 className="text-small font-medium text-text-primary">Clear all data is temporarily unavailable</h3><p className="mt-1 text-small text-text-secondary">Your data can still be downloaded. Open Export Data and choose Download Backup.</p></section>}</Tabs.Content>
        </>}</div></Tabs.Root>
    </Dialog.Content></Dialog.Portal></Dialog.Root>
    <ConfirmDialog isOpen={isDemoMode && showClearConfirm} onClose={() => { if (!clearBackupInFlight.current) setShowClearConfirm(false); }} onCloseAutoFocus={(event) => { event.preventDefault(); clearButtonRef.current?.focus({ preventScroll: true }); }} onConfirm={clearAllData} title="Clear all research data" message="This will permanently delete all your notes, papers, ideas, tasks, topics, and their connections, plus all review quests. This cannot be undone." confirmText="Delete everything" cancelText="Keep my data" variant="danger" isLoading={isClearing} disableConfirm={clearBackupStatus === "running" || clearBackupStatus === "failed"}
      supplementalAction={<section aria-label="Back up before deleting" className="space-y-2">
        <button type="button" disabled={clearBackupStatus === "running" || isClearing} onClick={() => void backupBeforeClear()} className="rounded-control border border-border-moderate px-3 py-2 text-small font-medium disabled:opacity-50">
          {clearBackupStatus === "running" ? "Preparing backup…" : clearBackupStatus === "failed" ? "Retry backup" : "Download a backup first"}
        </button>
        {clearBackupStatus === "downloaded" && <p role="status">Backup download started. Check that the file saved before confirming deletion.</p>}
        {clearBackupStatus === "failed" && <p role="alert">{clearBackupError} No data was deleted.</p>}
      </section>} />
  </>;
}
