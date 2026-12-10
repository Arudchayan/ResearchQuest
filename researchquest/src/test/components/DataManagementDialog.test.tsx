import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { DataManagementDialog } from "../../components/settings/DataManagementDialog";
import { useAppStore } from "../../store/appStore";

// Mock dependencies
const mockExportData = vi.fn();
vi.mock("../../utils/export", () => ({
  exportData: vi.fn(async (data: unknown) => {
    mockExportData(data);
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

// Mock Supabase
const mockUpsert = vi.fn().mockResolvedValue({ error: null });
const mockCount = vi.fn<(table: string, ids: string[]) => Promise<{
  count: number | null;
  error: Error | null;
}>>();
vi.mock("../../lib/supabase", () => ({
  get isDemoMode() { return modes.demo; },
  supabase: {
    from: (table: string) => ({
      select: () => ({ in: (_column: string, ids: string[]) => mockCount(table, ids) }),
      upsert: mockUpsert,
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
    modes.demo = false;
    modes.deletionEnabled = false;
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

  it("requires an explicit confirmation before clearing research data", async () => {
    const user = userEvent.setup();
    render(<DataManagementDialog open={true} onClose={onClose} />);

    await user.click(screen.getByRole("tab", { name: "Clear data" }));
    await user.click(screen.getByRole("button", { name: "Clear all data" }));

    expect(
      screen.getByRole("alertdialog", { name: "Clear all research data" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/notes, papers, ideas, tasks, topics, and their connections/i),
    ).toBeInTheDocument();
  });
});
