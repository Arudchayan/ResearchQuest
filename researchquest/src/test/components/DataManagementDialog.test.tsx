import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { DataManagementDialog } from "../../components/settings/DataManagementDialog";
import { useAppStore } from "../../store/appStore";
import { useLibraryPagingStore } from "../../store/libraryPagingStore";
import { inspectBackupContents, type BackupInspectionMessage } from "../../utils/backupInspection";
import { backupDigest } from "../../utils/backupIntegrity";

// Mock dependencies
const mockExportData = vi.fn();
const mockDownloadFile = vi.fn();
const totals = vi.hoisted(() => ({ records: 1, connections: 0, quests: 0, projects: 0, milestones: 0 }));
vi.mock("../../utils/export", () => ({
  downloadFile: (...args: unknown[]) => mockDownloadFile(...args),
  exportData: vi.fn(async (data: unknown) => {
    mockExportData(data);
    return { unverified: false, health: { verified: true, counts: [0, 1, 0, 0], totals } };
  }),
}));

const mockDeleteOwnAccount = vi.fn();
const mockResetDemoWorkspace = vi.fn();
const modes = vi.hoisted(() => ({ demo: false, deletionEnabled: false }));
vi.mock("../../lib/accountDeletion", () => ({
  get accountDeletionEnabled() { return modes.deletionEnabled; },
  deleteOwnAccount: (...args: unknown[]) => mockDeleteOwnAccount(...args),
  resetDemoWorkspace: () => mockResetDemoWorkspace(),
}));
const mockClearBackup = vi.fn();
const mockClearRpc = vi.fn();
const receipt = {
  ownerId: "test-user", attemptId: "attempt", fingerprint: "a".repeat(64),
  counts: { notes: 4, papers: 3, ideas: 2, tasks: 2, topics: 1, connections: 3, quests: 0 },
};
vi.mock("../../utils/clearBackup", () => ({
  downloadClearBackup: (id: string) => mockClearBackup(id),
  clearBackedUpResearchData: (value: unknown) => mockClearRpc(value),
}));
const mockDelete = vi.fn();
const mockReadOwnedRows = vi.fn();
vi.mock("../../utils/backupRows", () => ({
  readOwnedRows: (table: string, userId: string) => mockReadOwnedRows(table, userId),
}));
const missingEndpoints = new Set<string>();
const mockDiffRows = vi.fn((): unknown[] => []);
const mockHeadCount = vi.fn<(table: string) => Promise<{ count: number | null; error: Error | null }>>();

// Mock Supabase
const mockUpsert = vi.fn().mockResolvedValue({ error: null });
const mockCount = vi.fn<(table: string, ids: string[]) => Promise<{
  count: number | null;
  error: Error | null;
}>>();
vi.mock("../../lib/supabase", () => ({
  get isDemoMode() { return modes.demo; },
  supabase: {
    // No restore RPC on this mock, so imports take the per-table writer.
    rpc: async () => ({ data: null, error: { code: "PGRST202" } }),
    from: (table: string) => ({
      select: (columns: string) => ({
        in: (_column: string, ids: string[]) => mockCount(table, ids),
        // Head-count reads end at eq(); endpoint lookups continue with in().
        eq: () => Object.assign(mockHeadCount(table), {
          in: (_column: string, ids: string[]) => Promise.resolve({ data: columns === "*" ? mockDiffRows() : ids.filter((id) => !missingEndpoints.has(id)).map((id) => ({ id })), error: null }),
        }),
      }),
      upsert: mockUpsert,
      delete: mockDelete,
    }),
  },
}));

// Mock Sonner
vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(),
    warning: vi.fn(),
  },
}));

// JSDOM has no native Web Worker. Use the exact worker's pure validator
// in the existing component harness, with asynchronous message delivery.
class BackupWorkerShim {
  onmessage: ((event: MessageEvent<BackupInspectionMessage>) => void) | null = null;
  onerror = null;
  onmessageerror = null;
  postMessage(file: File) {
    const send = (data: BackupInspectionMessage) => this.onmessage?.({ data } as MessageEvent<BackupInspectionMessage>);
    void inspectBackupContents(file)
      .then(result => send(result))
      .catch((error: unknown) => send({ error: error instanceof SyntaxError ? "This file is not valid JSON." : error instanceof Error ? error.message : "Could not inspect backup" }));
  }
  terminate() { this.onmessage = null; }
}

describe("DataManagementDialog", () => {
  const onClose = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("Worker", BackupWorkerShim);
    vi.clearAllMocks();
    missingEndpoints.clear();
    modes.demo = false;
    modes.deletionEnabled = false;
    mockClearBackup.mockReset();
    mockClearRpc.mockReset();
    mockCount.mockReset().mockImplementation(async (_table, ids) => ({
      count: ids.filter((id) => id.startsWith("existing-")).length,
      error: null,
    }));
    useAppStore.setState({
      user: {
        id: "test-user", total_xp: 0, current_level: 1, current_streak: 0, longest_streak: 0,
        streak_freeze_tokens: 0, rest_days: 0, theme_preference: "auto", created_at: "", updated_at: "",
      },
      notes: [{ id: "n1" }],
      papers: [],
      ideas: [],
      topics: {},
      tasks: [],
    });
    useLibraryPagingStore.getState().resetPages();
    mockHeadCount.mockReset().mockResolvedValue({ count: null, error: null });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("renders correctly when open", () => {
    render(<DataManagementDialog open={true} onClose={onClose} />);
    expect(screen.getByText("Data Management")).toBeInTheDocument();
    expect(screen.getByText("Export Data")).toBeInTheDocument();
    expect(screen.getByText("Import Data")).toBeInTheDocument();
    expect(screen.getByText("Clear data")).toBeInTheDocument();
  });

  it("calls exportData when Download is clicked", async () => {
    const user = userEvent.setup();
    render(<DataManagementDialog open={true} onClose={onClose} />);

    // Checkboxes are checked by default
    const downloadBtn = screen.getByRole("button", { name: /Download Backup/ });
    await user.click(downloadBtn);

    await waitFor(() => {
      expect(mockExportData).toHaveBeenCalled();
    });
    const payload = mockExportData.mock.calls[0][0] as { userId: string; notes: unknown[] };
    expect(payload.userId).toBe("test-user");
    expect(payload.notes).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("offers backup before deletion and requires the labelled password and confirmation", async () => {
    modes.deletionEnabled = true;
    mockDeleteOwnAccount.mockRejectedValueOnce(new Error("Could not verify your current password."));
    const user = userEvent.setup();
    render(<DataManagementDialog open onClose={onClose} />);

    await user.click(screen.getByRole("tab", { name: "Clear data" }));
    await user.click(screen.getByRole("button", { name: "Download a backup first" }));
    expect(screen.getByRole("button", { name: /Download Backup/ })).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "Clear data" }));
    await user.click(screen.getByRole("button", { name: "Delete my account" }));

    expect(screen.getByRole("alertdialog", { name: "Permanently delete your account?" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus());
    const submit = screen.getByRole("button", { name: "Permanently delete account" });
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText("Type DELETE to confirm"), "DELETE");
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText("Current password"), "synthetic-password");
    await user.click(submit);
    expect(mockDeleteOwnAccount).toHaveBeenCalledExactlyOnceWith(
      "test-user", "DELETE", "synthetic-password",
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not verify");
    expect(screen.getByLabelText("Current password")).toHaveValue("");
    expect(submit).toBeDisabled();
  });

  it("uses local demo reset rather than making an account deletion request", async () => {
    modes.demo = true;
    modes.deletionEnabled = true;
    const user = userEvent.setup();
    render(<DataManagementDialog open onClose={onClose} />);
    await user.click(screen.getByRole("tab", { name: "Clear data" }));
    expect(screen.queryByRole("button", { name: "Delete my account" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reset demo" }));
    const dialog = screen.getByRole("alertdialog", { name: "Reset demo workspace" });
    await user.click(within(dialog).getByRole("button", { name: "Reset demo" }));
    expect(mockResetDemoWorkspace).toHaveBeenCalledTimes(1);
    expect(mockDeleteOwnAccount).not.toHaveBeenCalled();
  });

  it("loads older included rows for a selected-only export and preserves the server count", async () => {
    const user = userEvent.setup();
    const allNotes = [{ id: "n1", user_id: "test-user" }, { id: "n0", user_id: "test-user" }];
    useLibraryPagingStore.getState().setPage("notes", {
      loadOlder: vi.fn(), loading: false, done: false, error: null,
    });
    mockHeadCount.mockImplementation(async (table) => ({ count: table === "notes" ? 2 : table === "research_goals" ? 1 : 0, error: null }));
    mockReadOwnedRows.mockResolvedValue(allNotes);

    render(<DataManagementDialog open={true} onClose={onClose} />);
    const download = screen.getByRole("button", { name: /Download Backup/ });
    await waitFor(() => expect(download).toHaveTextContent("(3 records)"));
    await user.click(screen.getByRole("checkbox", { name: /Research goals/ }));
    await user.click(download);

    await waitFor(() => expect(mockExportData).toHaveBeenCalled());
    expect(mockReadOwnedRows).toHaveBeenCalledWith("notes", "test-user");
    expect(mockReadOwnedRows).not.toHaveBeenCalledWith("papers", expect.anything());
    expect(mockExportData.mock.calls[0][0]).toMatchObject({ notes: allNotes, completeWorkspace: false });
  });

  it("delegates an all-selected export to the complete reader without fetching a table twice", async () => {
    const user = userEvent.setup();
    useLibraryPagingStore.getState().setPage("notes", {
      loadOlder: vi.fn(), loading: false, done: false, error: null,
    });
    mockHeadCount.mockImplementation(async (table) => ({ count: table === "notes" ? 2 : 0, error: null }));
    render(<DataManagementDialog open={true} onClose={onClose} />);
    const download = screen.getByRole("button", { name: /Download Backup/ });
    await waitFor(() => expect(download).toHaveTextContent("(2 records)"));
    await user.click(download);
    await waitFor(() => expect(mockExportData).toHaveBeenCalled());
    expect(mockReadOwnedRows).not.toHaveBeenCalled();
    expect(mockExportData.mock.calls[0][0]).toMatchObject({ completeWorkspace: true, notes: [{ id: "n1" }] });
  });

  it("switches to Import tab", async () => {
    const user = userEvent.setup();
    render(<DataManagementDialog open={true} onClose={onClose} />);

    const importTab = screen.getByText("Import Data");
    await user.click(importTab);

    await waitFor(() => {
      expect(screen.getByText("Upload Backup File")).toBeInTheDocument();
    });
  });

  it("announces invalid files and accepts a replacement without restoring", async () => {
    const user = userEvent.setup();
    render(<DataManagementDialog open onClose={onClose} />);
    await user.click(screen.getByRole("tab", { name: "Import Data" }));

    async function choose(contents: string) {
      const file = new File([contents], "backup.json", { type: "application/json" });
      Object.defineProperty(file, "text", { value: async () => contents });
      await user.upload(screen.getByLabelText("Select a ResearchQuest JSON backup"), file);
    }

    for (const [contents, message] of [
      ['{"metadata":', "This file is not valid JSON."],
      ['{"kind":"ordinary-non-backup"}', "This is not a valid ResearchQuest backup."],
    ]) {
      await choose(contents);
      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      expect(screen.getByRole("button", { name: "Select backup file" })).toBeEnabled();
      expect(mockCount).not.toHaveBeenCalled();
      expect(mockUpsert).not.toHaveBeenCalled();
    }
    await choose(JSON.stringify({
      metadata: { appName: "ResearchQuest", version: "1.0" }, notes: [], papers: [], ideas: [], tasks: [], topics: [],
    }));
    expect(await screen.findByText("Import preview")).toBeVisible();
    expect(screen.queryByText("This is not a valid ResearchQuest backup.")).toBeNull();
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  async function uploadBackup(fields: Record<string, unknown>) {
    const user = userEvent.setup();
    render(<DataManagementDialog open onClose={onClose} />);
    await user.click(screen.getByRole("tab", { name: "Import Data" }));
    const backup = { metadata: { appName: "ResearchQuest", version: "1.0" }, notes: [], papers: [], ideas: [], tasks: [], topics: [], ...fields };
    const json = JSON.stringify(backup);
    const file = new File([json], "backup.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => json });
    await user.upload(screen.getByLabelText("Select a ResearchQuest JSON backup"), file);
    return user;
  }

  it.each([true, false])("keeps backups importable with or without the advisory marker (%s)", async (marked) => {
    await uploadBackup({
      metadata: { appName: "ResearchQuest", version: "1.0", ...(marked ? { consistency: "unverified" } : {}) },
      notes: [{ id: "new-note" }],
    });
    expect(await screen.findByRole("button", { name: "Import 1 new record" })).toBeEnabled();
    expect(screen.getByText("backup.json")).toBeVisible();
    const notice = screen.queryByText("This backup may be incomplete. You can restore the records it contains.");
    expect(notice !== null && document.body.contains(notice) && !notice.hidden).toBe(marked);
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it("shows an excluded collection differently from a selected empty one", async () => {
    await uploadBackup({
      metadata: { appName: "ResearchQuest", version: "1.0", manifest: {
        notes: { included: true, count: 0 }, papers: { included: true, count: 0 }, ideas: { included: false, count: 0 },
        tasks: { included: true, count: 0 }, topics: { included: true, count: 0 }, researchGoals: { included: false, count: 0 },
      } },
    });
    const manifest = await screen.findByRole("region", { name: "Backup manifest" });
    expect(manifest).toHaveTextContent("Ideas: excluded when this backup was made");
    expect(manifest).toHaveTextContent("Tasks: included, no records");
  });

  it("says a backup without a manifest did not record its contents", async () => {
    await uploadBackup({});
    expect(await screen.findByRole("region", { name: "Backup manifest" })).toHaveTextContent("Ideas: not recorded by this backup");
  });

  it("offers only cancellation when every selected record already exists", async () => {
    const user = await uploadBackup({ notes: [{ id: "existing-note" }], papers: [{ id: "existing-paper", title: "x" }] });
    expect(await screen.findByText("Nothing new to import.")).toBeInTheDocument();
    expect(screen.getByText(/2 matching-ID records will be skipped/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Import/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /Notes/ }));
    expect(screen.getByText(/1 matching-ID record will be skipped/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel without importing" }));
    expect(screen.getByText("Upload Backup File")).toBeInTheDocument();
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it("uses the new-record count and recalculates it when the selection changes", async () => {
    const user = await uploadBackup({ notes: [{ id: "existing-note" }, { id: "new-note" }], papers: [{ id: "new-paper", title: "x" }] });
    expect(await screen.findByRole("button", { name: "Import 2 new records" })).toBeEnabled();
    await user.click(screen.getByRole("checkbox", { name: /Papers/ }));
    expect(screen.getByRole("button", { name: "Import 1 new record" })).toBeEnabled();
    await user.click(screen.getByRole("checkbox", { name: /Notes/ }));
    expect(screen.getByText("Select at least one record type to import.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Import/ })).not.toBeInTheDocument();
  });

  it("allows a new topic connection when the selected topic already exists", async () => {
    const user = await uploadBackup({
      topics: [{ id: "existing-topic", name: "x" }],
      topicNotes: [{ id: "existing-link", topic_id: "existing-topic", note_id: "kept-note" }, { id: "new-link", topic_id: "existing-topic", note_id: "kept-note" }],
    });
    expect(await screen.findByRole("button", { name: "Import 1 new topic connection" })).toBeEnabled();
    expect(screen.getByText(/1 matching topic connection will also be skipped/)).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /Topics/ }));
    expect(screen.queryByRole("button", { name: /^Import/ })).not.toBeInTheDocument();
  });

  it("does not offer a topic connection whose related note is excluded and not already saved", async () => {
    missingEndpoints.add("left-out-note");
    const user = await uploadBackup({
      topics: [{ id: "topic", name: "x" }],
      notes: [{ id: "other-note", title: "n", markdown_body: "" }],
      topicNotes: [{ id: "orphan", topic_id: "topic", note_id: "left-out-note" }],
    });
    expect(await screen.findByRole("button", { name: "Import 2 new records" })).toBeEnabled();
    await user.click(screen.getByRole("checkbox", { name: /Notes/ }));
    expect(await screen.findByRole("button", { name: "Import 1 new record" })).toBeEnabled();
    expect(screen.getByText(/1 topic connection will be skipped because a related note, paper, or idea/)).toBeVisible();
    expect(screen.queryByText(/topic connections? will be added with Topics/)).not.toBeInTheDocument();
  });

  it("blocks a selected topic group until its failed connection count is verified", async () => {
    mockCount.mockImplementation(async (table) => ({
      count: table === "topic_notes" ? null : 0, error: null,
    }));
    const user = await uploadBackup({
      topics: [{ id: "topic", name: "x" }],
      topicNotes: [{ id: "note-link", topic_id: "topic", note_id: "kept-note" }],
      topicPapers: [{ id: "paper-link", topic_id: "topic", paper_id: "kept-paper" }],
    });
    const retry = await screen.findByRole("button", { name: "Retry Topics check" });
    expect(screen.queryByRole("button", { name: /^Import/ })).not.toBeInTheDocument();
    mockCount.mockClear().mockResolvedValue({ count: 0, error: null });

    await user.click(retry);

    expect(await screen.findByRole("button", { name: "Import 1 new record" })).toBeEnabled();
    expect(screen.getByText("2 new topic connections will be added with Topics.")).toBeVisible();
    expect(mockCount.mock.calls).toEqual([["topic_notes", ["note-link"]]]);
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it("does not offer import before the conflict check completes", async () => {
    let finishCheck!: (result: { count: number; error: null }) => void;
    mockCount.mockReturnValueOnce(new Promise((resolve) => { finishCheck = resolve; }));
    await uploadBackup({ notes: [{ id: "existing-note" }] });
    expect(await screen.findByRole("status")).toHaveTextContent("Checking the backup");
    expect(screen.queryByRole("button", { name: /^Import/ })).not.toBeInTheDocument();
    finishCheck({ count: 1, error: null });
    expect(await screen.findByText("Nothing new to import.")).toBeInTheDocument();
  });

  it("blocks Clear All for a signed-in account while ordinary backup remains available", async () => {
    const user = userEvent.setup();
    render(<DataManagementDialog open onClose={onClose} />);
    await user.click(screen.getByRole("tab", { name: "Clear data" }));
    expect(screen.getByText("Clear all data is temporarily unavailable")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Clear all data" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Export Data" }));
    await user.click(screen.getByRole("button", { name: /Download Backup/ }));
    await waitFor(() => expect(mockExportData).toHaveBeenCalledTimes(1));
    expect(mockClearBackup).not.toHaveBeenCalled();
    expect(mockClearRpc).not.toHaveBeenCalled();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("requires an explicit confirmation before clearing demo data", async () => {
    modes.demo = true;
    const user = userEvent.setup();
    render(<DataManagementDialog open={true} onClose={onClose} />);

    await user.click(screen.getByRole("tab", { name: "Clear data" }));
    await user.click(screen.getByRole("button", { name: "Clear all data" }));

    expect(
      screen.getByRole("alertdialog", { name: "Clear all research data" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/notes, papers, ideas, tasks, topics, connections/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete everything" })).toBeDisabled();
  });
  it("leaves the same demo delete confirmation open after a failed backup and successful retry", async () => {
    modes.demo = true;
    const user = userEvent.setup();
    mockClearBackup.mockRejectedValueOnce(new Error("Quest read failed")).mockResolvedValueOnce(receipt);
    render(<DataManagementDialog open onClose={onClose} />);
    await user.click(screen.getByRole("tab", { name: "Clear data" }));
    await user.click(screen.getByRole("button", { name: "Clear all data" }));
    const confirmation = screen.getByRole("alertdialog");
    await user.click(screen.getByRole("button", { name: "Download a backup first" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Quest read failed No data was deleted.");
    expect(screen.getByRole("button", { name: "Delete everything" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Retry backup" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Backup download started");
    expect(screen.getByRole("alertdialog")).toBe(confirmation);
    expect(screen.getByRole("button", { name: "Delete everything" })).toBeEnabled();
    expect(screen.getByText("Deleting 12 records:")).toBeInTheDocument();
    expect(screen.getByText("4 notes, 3 papers, 2 ideas, 2 tasks, 1 topic")).toBeInTheDocument();
    expect(screen.getByText("Also 3 topic connections and 0 review quests.")).toBeInTheDocument();
    expect(screen.getByText(/profile and progress, goals, Projects and feeds stay/)).toBeInTheDocument();
    expect(mockClearBackup).toHaveBeenCalledTimes(2);
    expect(mockClearBackup).toHaveBeenCalledWith("test-user");
    expect(mockDelete).not.toHaveBeenCalled();
  });


  it("requires a new backup if the database changed and does not clear the view", async () => {
    modes.demo = true;
    const user = userEvent.setup();
    mockClearBackup.mockResolvedValue(receipt);
    mockClearRpc.mockResolvedValue("stale");
    render(<DataManagementDialog open onClose={onClose} />);
    await user.click(screen.getByRole("tab", { name: "Clear data" }));
    await user.click(screen.getByRole("button", { name: "Clear all data" }));
    await user.click(screen.getByRole("button", { name: "Download a backup first" }));
    await user.click(await screen.findByRole("button", { name: "Delete everything" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Download a fresh backup. No data was deleted.");
    expect(screen.getByRole("button", { name: "Delete everything" })).toBeDisabled();
    expect(mockClearRpc).toHaveBeenCalledExactlyOnceWith(receipt);
    expect(useAppStore.getState().notes.map((note) => note.id)).toEqual(["n1"]);
  });

  it("retries an unknown result with the same receipt without wiping surviving records", async () => {
    modes.demo = true;
    const user = userEvent.setup();
    mockClearBackup.mockResolvedValue(receipt);
    mockClearRpc.mockRejectedValueOnce(new Error("Response lost")).mockResolvedValueOnce("replayed");
    render(<DataManagementDialog open onClose={onClose} />);
    await user.click(screen.getByRole("tab", { name: "Clear data" }));
    await user.click(screen.getByRole("button", { name: "Clear all data" }));
    await user.click(screen.getByRole("button", { name: "Download a backup first" }));
    await user.click(await screen.findByRole("button", { name: "Delete everything" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Response lost");
    await user.click(screen.getByRole("button", { name: "Delete everything" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(mockClearRpc.mock.calls).toEqual([[receipt], [receipt]]);
    expect(useAppStore.getState().notes.map((note) => note.id)).toEqual(["n1"]);
  });

  it("runs one export for rapid activations and recovers after a failure", async () => {
    const user = userEvent.setup();
    useLibraryPagingStore.getState().setPage("notes", { loadOlder: vi.fn(), loading: false, done: false, error: null });
    let failRead!: (error: Error) => void;
    mockReadOwnedRows.mockReturnValueOnce(new Promise((_resolve, reject) => { failRead = reject; })).mockResolvedValue([]);
    render(<DataManagementDialog open onClose={onClose} />);
    // A partial selection reads the older notes first.
    await user.click(screen.getByRole("checkbox", { name: /Research goals/ }));
    const download = screen.getByRole("button", { name: /Download Backup/ });
    await user.click(download);
    await user.click(download);
    await user.click(download);
    expect(mockReadOwnedRows).toHaveBeenCalledTimes(1);
    expect(download).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("Reading your records and connections…")).toBeInTheDocument();

    // Switching tabs must not forget the running export.
    await user.click(screen.getByRole("tab", { name: "Import Data" }));
    await user.click(screen.getByRole("tab", { name: "Export Data" }));
    await user.click(screen.getByRole("button", { name: /Download Backup/ }));
    expect(mockReadOwnedRows).toHaveBeenCalledTimes(1);

    failRead(new Error("Read failed"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Read failed");
    expect(mockExportData).not.toHaveBeenCalled();
    const retry = screen.getByRole("button", { name: /Download Backup/ });
    expect(retry).toHaveAttribute("aria-disabled", "false");
    expect(screen.queryByText("Reading your records and connections…")).not.toBeInTheDocument();
    await user.click(retry);
    await waitFor(() => expect(mockExportData).toHaveBeenCalledTimes(1));
  });

  const linkCounts = (perTable: Record<string, number | null>) => mockHeadCount.mockImplementation(async (table) => ({
    count: perTable[table] ?? 0, error: perTable[table] === null ? new Error("offline") : null,
  }));

  it("shows record and connection totals separately", async () => {
    linkCounts({ topic_notes: 4, topic_papers: 2, topic_ideas: 1 });
    useAppStore.setState({ notes: [{ id: "n1" }, { id: "n2" }] });
    render(<DataManagementDialog open onClose={onClose} />);
    expect(await screen.findByText("2 selected research records · 7 topic connections")).toBeInTheDocument();
  });

  it("says when a count is unknown instead of showing zero", async () => {
    linkCounts({ topic_notes: 4, topic_papers: null, research_goals: null });
    render(<DataManagementDialog open onClose={onClose} />);
    expect(await screen.findByText("1 selected research records · topic connection count unavailable")).toBeInTheDocument();
    expect(screen.getByText("Count unavailable, so not in the total: Research goals.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Download Backup/ })).toHaveTextContent("(at least 1 records)");
  });

  it.each([
    [0, "true"],
    [3, "false"],
  ])("with nothing selected and %i connections the download is disabled: %s", async (links, disabled) => {
    linkCounts({ topic_notes: links });
    const user = userEvent.setup();
    render(<DataManagementDialog open onClose={onClose} />);
    await user.click(screen.getByRole("checkbox", { name: /Profile and progress/ }));
    await user.click(screen.getByRole("checkbox", { name: /Notes/ }));
    const download = screen.getByRole("button", { name: /Download Backup/ });
    await waitFor(() => expect(download).toHaveAttribute("aria-disabled", disabled));
    await user.click(download);
    expect(mockExportData.mock.calls.length).toBe(disabled === "true" ? 0 : 1);
    expect(screen.queryByText(/^Nothing to back up/) !== null).toBe(disabled === "true");
    expect(screen.queryByText(/^Connections only:/) !== null).toBe(disabled === "false");
  });

  it("offers a research-only preset that states what it leaves out", async () => {
    const user = userEvent.setup();
    render(<DataManagementDialog open onClose={onClose} />);
    const preset = screen.getByRole("button", { name: "Research data only" });
    expect(screen.getByRole("button", { name: "Everything" })).toHaveAttribute("aria-pressed", "true");
    await user.click(preset);
    expect(preset).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("checkbox", { name: /Profile and progress/ })).not.toBeChecked();
    expect(screen.getByText("Left out: your profile and progress; Projects and Milestones; feeds, focus history and API keys (never in a backup).")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Download Backup/ }));
    await waitFor(() => expect(mockExportData).toHaveBeenCalled());
    expect(mockExportData.mock.calls[0][0]).toMatchObject({ user: null, omitProfile: true, completeWorkspace: true, includeResearchGoals: true });
  });

  it("shows a file's contents while the workspace cannot be reached, and keeps import blocked", async () => {
    mockCount.mockResolvedValue({ count: null, error: new Error("offline") });
    await uploadBackup({ notes: [{ id: "new-note" }, { id: "other-note" }] });
    expect(await screen.findByRole("button", { name: "Retry Notes check" })).toBeEnabled();
    expect(screen.getByText("backup.json")).toBeVisible();
    expect(screen.getByText(/format 1\.0/)).toBeVisible();
    expect(screen.getByRole("checkbox", { name: /Notes/ })).toHaveAccessibleName(/2 found/);
    expect(screen.getByText(/Import is blocked: matching record counts are unavailable/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Import/ })).not.toBeInTheDocument();
  });

  it("can drop a preview whose workspace check never answers, and ignores the late answer", async () => {
    let finishCheck!: (result: { count: number; error: null }) => void;
    mockCount.mockReturnValueOnce(new Promise((resolve) => { finishCheck = resolve; }));
    const user = await uploadBackup({ notes: [{ id: "new-note" }] });
    expect(await screen.findByText("backup.json")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Retry/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel without importing" }));
    expect(screen.getByText("Upload Backup File")).toBeVisible();
    finishCheck({ count: 0, error: null });
    await Promise.resolve();
    expect(screen.getByText("Upload Backup File")).toBeVisible();
    expect(screen.queryByText(/Checking the backup/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select backup file" })).not.toHaveAttribute("aria-disabled", "true");
  });

  it("keeps the completed restore receipt bound to the confirmed file during a pending write", async () => {
    let finishWrite!: (result: { error: null; count: number }) => void;
    mockUpsert.mockImplementationOnce(() => new Promise((resolve) => { finishWrite = resolve; }));
    const timestamp = "2026-12-01T00:00:00Z";
    const user = await uploadBackup({
      metadata: { appName: "ResearchQuest", version: "1.0", timestamp },
      notes: [{ id: "new-note" }],
    });
    await user.click(await screen.findByRole("button", { name: "Import 1 new record" }));
    await waitFor(() => expect(mockUpsert).toHaveBeenCalledTimes(1));

    const remove = screen.getByRole("button", { name: "Remove" });
    const picker = screen.getByLabelText("Select a ResearchQuest JSON backup");
    expect(remove).toBeDisabled();
    expect(picker).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /Notes/ })).toBeDisabled();
    await user.click(remove);

    // Even a file-change event already queued before disabling the picker
    // must not replace the confirmed file.
    const replacement = JSON.stringify({
      metadata: { appName: "ResearchQuest", version: "1.0", timestamp: "2026-12-02T00:00:00Z" },
      notes: [{ id: "replacement-a" }, { id: "replacement-b" }], papers: [], ideas: [], tasks: [], topics: [],
    });
    const file = new File([replacement], "replacement.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => replacement });
    fireEvent.change(picker, { target: { files: [file] } });
    expect(screen.getByText("backup.json")).toBeVisible();
    expect(screen.queryByText("replacement.json")).toBeNull();

    finishWrite({ error: null, count: 1 });
    expect(await screen.findByText("Import complete")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Download receipt" }));
    expect(JSON.parse(mockDownloadFile.mock.calls[0][0])).toMatchObject({
      backupCreatedAt: timestamp,
      inBackup: { notes: 1 },
      restored: { notes: { added: 1, alreadyPresent: 0 } },
    });
    expect(mockUpsert.mock.calls.map(([rows]) => rows.map(({ id }: { id: string }) => id))).toEqual([["new-note"]]);

    // Removing a preview is available again once the write settles.
    expect(remove).toBeEnabled();
    await user.click(remove);
    expect(screen.getByText("Upload Backup File")).toBeVisible();
  });

  it("parses the chosen file once and writes the selected rows without building a second file", async () => {
    const parse = vi.spyOn(JSON, "parse");
    mockUpsert.mockImplementation(async (rows: unknown[]) => ({ error: null, count: rows.length }));
    const user = await uploadBackup({ notes: [{ id: "new-note" }, { id: "other-note" }], papers: [{ id: "left-out", title: "x" }] });
    const importButton = await screen.findByRole("button", { name: "Import 3 new records" });
    await user.click(screen.getByRole("checkbox", { name: /Papers/ }));
    const OriginalFile = globalThis.File;
    const built = vi.fn();
    vi.stubGlobal("File", class extends OriginalFile { constructor(...args: ConstructorParameters<typeof OriginalFile>) { super(...args); built(); } });
    await user.click(importButton);
    expect(await screen.findByText("Import complete")).toBeVisible();
    vi.unstubAllGlobals();
    expect(parse.mock.calls.filter(([text]) => String(text).includes('"appName"'))).toHaveLength(1);
    expect(built).not.toHaveBeenCalled();
    expect(mockUpsert.mock.calls.map(([rows]) => rows.map(({ id }: { id: string }) => id))).toEqual([["new-note", "other-note"]]);
    parse.mockRestore();
  });

  it("says that another account's backup is added as copies, and looks for matches under their new IDs", async () => {
    mockUpsert.mockImplementation(async (rows: unknown[]) => ({ error: null, count: rows.length }));
    const user = await uploadBackup({ notes: [{ id: "existing-note", user_id: "someone-else", markdown_body: "Body" }] });
    expect(await screen.findByText(/This backup is from another account/)).toBeVisible();
    await user.click(await screen.findByRole("button", { name: "Import 1 new record" }));
    expect(await screen.findByText("Import complete")).toBeVisible();
    const [checked, written] = [mockCount.mock.calls[0]![1], mockUpsert.mock.calls[0]![0].map(({ id }: { id: string }) => id)];
    expect(checked).toEqual(written);
    expect(checked).not.toContain("existing-note");
  });

  it("shows current and backup values of a differing record and writes nothing for it", async () => {
    mockUpsert.mockImplementation(async (rows: unknown[]) => ({ error: null, count: rows.length }));
    const user = await uploadBackup({ notes: [{ id: "existing-note", title: "Backup title", markdown_body: "same" }, { id: "new-note" }] });
    mockDiffRows.mockReturnValue([{ id: "existing-note", user_id: "test-user", title: "Current title", markdown_body: "same" }]);
    await user.click(await screen.findByRole("button", { name: "Compare matching records" }));
    expect(await screen.findByText("Current: Current title")).toBeVisible();
    expect(screen.getByText("Backup: Backup title")).toBeVisible();
    expect(screen.queryByText("markdown_body")).not.toBeInTheDocument();
    expect(screen.getByText(/1 record differs, 0 identical\. Current values are kept\./)).toBeVisible();
    expect(mockUpsert).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Hide comparison" }));
    expect(screen.queryByText("Current: Current title")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Import 1 new record" }));
    expect(await screen.findByText("Import complete")).toBeVisible();
    expect(mockUpsert.mock.calls.map(([, options]) => options)).toEqual([expect.objectContaining({ ignoreDuplicates: true })]);
  });

  it("keeps a parsed restore preview when a fresh export completes during conflict lookup", async () => {
    let release!: (value: { count: number; error: null }) => void;
    mockCount.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const user = userEvent.setup();
    render(<DataManagementDialog open onClose={onClose} />);
    await user.click(screen.getByRole("tab", { name: "Import Data" }));
    await user.upload(screen.getByLabelText("Select a ResearchQuest JSON backup"), new File([JSON.stringify({
      metadata: { appName: "ResearchQuest", version: "1.0" },
      notes: [{ id: "new-note" }], papers: [], ideas: [], tasks: [], topics: [],
    })], "held-preview.json", { type: "application/json" }));
    expect(await screen.findByText("held-preview.json")).toBeVisible();
    await waitFor(() => expect(mockCount).toHaveBeenCalled());
    await user.click(screen.getByRole("tab", { name: "Export Data" }));
    await user.click(screen.getByRole("button", { name: /Download Backup/ }));
    await waitFor(() => expect(mockExportData).toHaveBeenCalled());
    act(() => release({ count: 0, error: null }));
    await user.click(screen.getByRole("tab", { name: "Import Data" }));
    expect(screen.getByText("held-preview.json")).toBeVisible();
    await waitFor(() => expect(screen.getByRole("button", { name: "Import 1 new record" })).toBeEnabled());
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it("checks a copied file on the health tab without asking the workspace anything", async () => {
    const backup = { metadata: { appName: "ResearchQuest", version: "1.0" }, notes: [{ id: "existing-n", markdown_body: "kept" }], papers: [], ideas: [], tasks: [], topics: [] };
    const digest = await backupDigest(backup);
    const user = userEvent.setup();
    render(<DataManagementDialog open onClose={onClose} />);
    await user.click(screen.getByRole("tab", { name: "Backup health" }));
    const check = (notes: unknown[], integrity: object | undefined) => user.upload(
      screen.getByLabelText("Backup file to check"),
      new File([JSON.stringify({ ...backup, notes, metadata: { ...backup.metadata, integrity } })], "copy.json", { type: "application/json" }),
    );
    const saved = { algorithm: "SHA-256", digest };
    await check(backup.notes, saved);
    expect(await screen.findByText(/^Integrity check passed/)).toBeInTheDocument();
    await check([{ id: "existing-n", markdown_body: "altered" }], saved);
    expect(await screen.findByRole("alert")).toHaveTextContent("Integrity check failed");
    await check(backup.notes, undefined);
    expect(await screen.findByText(/^Integrity cannot be checked/)).toBeInTheDocument();
    expect(mockCount).not.toHaveBeenCalled();
    expect(mockUpsert).not.toHaveBeenCalled();
  });
});

describe("large backup cancellation", () => {
  it("cancels a held worker with keyboard, restores file control, and ignores late results after a new file", async () => {
    const workers: HeldBackupWorker[] = [];
    class HeldBackupWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror = null;
      onmessageerror = null;
      postMessage = vi.fn((file: File) => {
        if (file.name !== "fresh.json") return;
        void inspectBackupContents(file)
          .then(result => this.onmessage?.({ data: result } as MessageEvent));
      });
      terminate = vi.fn();
      constructor() { workers.push(this); }
    }
    vi.stubGlobal("Worker", HeldBackupWorker);
    try {
      const account = { id: "test-user", total_xp: 0, current_level: 1, current_streak: 0, longest_streak: 0,
        streak_freeze_tokens: 0, rest_days: 0, theme_preference: "auto" as const, created_at: "", updated_at: "" };
      modes.demo = false;
      modes.deletionEnabled = false;
      mockHeadCount.mockReset().mockResolvedValue({ count: null, error: null });
      useLibraryPagingStore.getState().resetPages();
      useAppStore.setState({ user: account, notes: [], papers: [], ideas: [], topics: {}, tasks: [] });
      mockCount.mockClear().mockResolvedValue({ count: 0, error: null });
      mockUpsert.mockClear();
      const user = userEvent.setup();
      const view = render(<DataManagementDialog open onClose={vi.fn()} />);
      await user.click(screen.getByRole("tab", { name: "Import Data" }));
      const file = (name: string, body: string) => new File([JSON.stringify({
        metadata: { appName: "ResearchQuest", version: "1.0" },
        notes: [{ id: name, markdown_body: body }], papers: [], ideas: [], tasks: [], topics: [],
      })], name + ".json", { type: "application/json" });
      await user.upload(screen.getByLabelText("Select a ResearchQuest JSON backup"), file("held", "x".repeat(600_000)));
      const cancel = await screen.findByRole("button", { name: "Cancel backup check" });
      expect(screen.getByText("Reading and validating backup…")).toBeVisible();
      expect(mockCount).not.toHaveBeenCalled();
      const old = workers[0], late = old.onmessage!;
      cancel.focus();
      await user.keyboard("{Enter}");
      expect(old.terminate).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("button", { name: "Select backup file" })).toHaveFocus();
      expect(screen.queryByRole("button", { name: "Cancel backup check" })).not.toBeInTheDocument();
      await user.upload(screen.getByLabelText("Select a ResearchQuest JSON backup"), file("fresh", "new note"));
      expect(await screen.findByText("fresh.json")).toBeVisible();
      act(() => late({ data: { parsed: {
        metadata: { appName: "ResearchQuest", version: "1.0" }, notes: [{ id: "held" }],
        papers: [], ideas: [], tasks: [], topics: [],
      }, integrity: "missing" } } as MessageEvent));
      expect(screen.queryByText("held.json")).not.toBeInTheDocument();
      expect(screen.getByText("fresh.json")).toBeVisible();
      expect(mockUpsert).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Cancel without importing" }));
      await user.upload(screen.getByLabelText("Select a ResearchQuest JSON backup"), file("owner-held", "x".repeat(600_000)));
      const retiredWorker = workers[2], retired = retiredWorker.onmessage!;
      const calls = mockCount.mock.calls.length;
      act(() => useAppStore.setState({ user: { ...account, id: "other-owner" } }));
      await waitFor(() => expect(retiredWorker.terminate).toHaveBeenCalledTimes(1));
      act(() => useAppStore.setState({ user: account }));
      act(() => retired({ data: { parsed: {
        metadata: { appName: "ResearchQuest", version: "1.0" }, notes: [{ id: "retired" }],
        papers: [], ideas: [], tasks: [], topics: [],
      }, integrity: "missing" } } as MessageEvent));
      expect(screen.queryByText("owner-held.json")).not.toBeInTheDocument();
      expect(mockCount).toHaveBeenCalledTimes(calls);
      await user.upload(screen.getByLabelText("Select a ResearchQuest JSON backup"), file("close-held", "x".repeat(600_000)));
      const closeWorker = workers[3];
      await screen.findByRole("button", { name: "Cancel backup check" });
      view.unmount();
      expect(closeWorker.terminate).toHaveBeenCalledTimes(1);
      expect(mockUpsert).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
