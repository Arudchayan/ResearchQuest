import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { DataManagementDialog } from "../../components/settings/DataManagementDialog";
import { useAppStore } from "../../store/appStore";
import { useLibraryPagingStore } from "../../store/libraryPagingStore";

// Mock dependencies
const mockExportData = vi.fn();
vi.mock("../../utils/export", () => ({
  exportData: vi.fn(async (data: unknown) => {
    mockExportData(data);
  }),
}));

const mockClearBackup = vi.fn();
const mockClearRpc = vi.fn();
const receipt = { ownerId: "test-user", attemptId: "attempt", fingerprint: "a".repeat(64) };
vi.mock("../../utils/clearBackup", () => ({
  downloadClearBackup: (id: string) => mockClearBackup(id),
  clearBackedUpResearchData: (value: unknown) => mockClearRpc(value),
}));
const mockDelete = vi.fn();
const mockReadOwnedRows = vi.fn();
vi.mock("../../utils/backupRows", () => ({
  readOwnedRows: (table: string, userId: string) => mockReadOwnedRows(table, userId),
}));
const mockHeadCount = vi.fn<(table: string) => Promise<{ count: number | null; error: Error | null }>>();
const mode = vi.hoisted(() => ({ demo: false }));

// Mock Supabase
const mockUpsert = vi.fn().mockResolvedValue({ error: null });
const mockCount = vi.fn<(table: string, ids: string[]) => Promise<{
  count: number | null;
  error: Error | null;
}>>();
vi.mock("../../lib/supabase", () => ({
  get isDemoMode() { return mode.demo; },
  supabase: {
    from: (table: string) => ({
      select: () => ({
        in: (_column: string, ids: string[]) => mockCount(table, ids),
        eq: () => mockHeadCount(table),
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

describe("DataManagementDialog", () => {
  const onClose = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mode.demo = false;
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
    const downloadBtn = screen.getByText("Download Backup");
    await user.click(downloadBtn);

    await waitFor(() => {
      expect(mockExportData).toHaveBeenCalled();
    });
    const payload = mockExportData.mock.calls[0][0] as { userId: string; notes: unknown[] };
    expect(payload.userId).toBe("test-user");
    expect(payload.notes).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("exports every row and counts from the server when only a page of notes is loaded", async () => {
    const user = userEvent.setup();
    const allNotes = [{ id: "n1", user_id: "test-user" }, { id: "n0", user_id: "test-user" }];
    useLibraryPagingStore.getState().setPage("notes", {
      loadOlder: vi.fn(), loading: false, done: false, error: null,
    });
    mockHeadCount.mockImplementation(async (table) => ({ count: table === "notes" ? 2 : null, error: null }));
    mockReadOwnedRows.mockResolvedValue(allNotes);

    render(<DataManagementDialog open={true} onClose={onClose} />);
    const download = screen.getByRole("button", { name: /Download Backup/ });
    await waitFor(() => expect(download).toHaveTextContent("(2 records)"));
    await user.click(download);

    await waitFor(() => expect(mockExportData).toHaveBeenCalled());
    expect(mockReadOwnedRows).toHaveBeenCalledWith("notes", "test-user");
    expect(mockReadOwnedRows).not.toHaveBeenCalledWith("papers", expect.anything());
    expect(mockExportData.mock.calls[0][0]).toMatchObject({ notes: allNotes });
  });

  it("exports the loaded rows without a server read when the library is fully loaded", async () => {
    const user = userEvent.setup();
    render(<DataManagementDialog open={true} onClose={onClose} />);
    await user.click(screen.getByRole("button", { name: /Download Backup/ }));
    await waitFor(() => expect(mockExportData).toHaveBeenCalled());
    expect(mockReadOwnedRows).not.toHaveBeenCalled();
    expect(mockHeadCount).not.toHaveBeenCalled();
    expect(mockExportData.mock.calls[0][0]).toMatchObject({ notes: [{ id: "n1" }] });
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
      metadata: { appName: "ResearchQuest" }, notes: [], papers: [], ideas: [], tasks: [], topics: [],
    }));
    expect(await screen.findByText("Import preview")).toBeVisible();
    expect(screen.queryByText("This is not a valid ResearchQuest backup.")).toBeNull();
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  async function uploadBackup(fields: Record<string, unknown>) {
    const user = userEvent.setup();
    render(<DataManagementDialog open onClose={onClose} />);
    await user.click(screen.getByRole("tab", { name: "Import Data" }));
    const backup = { metadata: { appName: "ResearchQuest" }, notes: [], papers: [], ideas: [], tasks: [], topics: [], ...fields };
    const json = JSON.stringify(backup);
    const file = new File([json], "backup.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => json });
    await user.upload(screen.getByLabelText("Select a ResearchQuest JSON backup"), file);
    return user;
  }

  it("offers only cancellation when every selected record already exists", async () => {
    const user = await uploadBackup({ notes: [{ id: "existing-note" }], papers: [{ id: "existing-paper" }] });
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
    const user = await uploadBackup({ notes: [{ id: "existing-note" }, { id: "new-note" }], papers: [{ id: "new-paper" }] });
    expect(await screen.findByRole("button", { name: "Import 2 new records" })).toBeEnabled();
    await user.click(screen.getByRole("checkbox", { name: /Papers/ }));
    expect(screen.getByRole("button", { name: "Import 1 new record" })).toBeEnabled();
    await user.click(screen.getByRole("checkbox", { name: /Notes/ }));
    expect(screen.getByText("Select at least one record type to import.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Import/ })).not.toBeInTheDocument();
  });

  it("allows a new topic connection when the selected topic already exists", async () => {
    const user = await uploadBackup({
      topics: [{ id: "existing-topic" }],
      topicNotes: [{ id: "existing-link" }, { id: "new-link" }],
    });
    expect(await screen.findByRole("button", { name: "Import 1 new topic connection" })).toBeEnabled();
    expect(screen.getByText(/1 matching topic connection will also be skipped/)).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /Topics/ }));
    expect(screen.queryByRole("button", { name: /^Import/ })).not.toBeInTheDocument();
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
    mode.demo = true;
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
    mode.demo = true;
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
    expect(mockClearBackup).toHaveBeenCalledTimes(2);
    expect(mockClearBackup).toHaveBeenCalledWith("test-user");
    expect(mockDelete).not.toHaveBeenCalled();
  });


  it("requires a new backup if the database changed and does not clear the view", async () => {
    mode.demo = true;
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
    mode.demo = true;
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
});
