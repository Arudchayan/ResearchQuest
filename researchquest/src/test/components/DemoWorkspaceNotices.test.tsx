import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DemoExitDialog, DemoStorageNotice } from "../../components/demo/DemoWorkspaceNotices";

const { status, listeners, exit, backup } = vi.hoisted(() => ({
  status: { current: { degraded: false, modified: false, recovered: [] as string[] } },
  listeners: new Set<() => void>(),
  exit: vi.fn(),
  backup: vi.fn(),
}));
vi.mock("../../lib/demo", () => {
  const demo = {
    getDemoStorageStatus: () => status.current,
    subscribeDemoStorage: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
    dismissDemoRecoveryNotice: () => update({ recovered: [] }),
  };
  return { DEMO_USER_ID: "demo-user-0001", demo: () => demo };
});
vi.mock("../../lib/supabase", () => ({
  isDemoMode: true,
  disableDemoModeAndReload: exit,
  supabase: {
    rpc: async () => ({ data: { rows: { notes: [], papers: [], ideas: [], tasks: [], topics: [] } }, error: null }),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "demo" }, error: null }) }) }) }),
  },
}));
vi.mock("../../utils/export", () => ({ exportData: backup }));

function update(patch: Partial<typeof status.current>) {
  act(() => {
    status.current = { ...status.current, ...patch };
    listeners.forEach((listener) => listener());
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  status.current = { degraded: false, modified: false, recovered: [] };
  listeners.clear();
});

function Exit() {
  const [open, setOpen] = useState(false);
  return <><button onClick={() => setOpen(true)}>Exit demo</button><DemoExitDialog open={open} onClose={() => setOpen(false)} /></>;
}

describe("demo exit", () => {
  it("leaves immediately for an untouched seed", () => {
    render(<Exit />);
    fireEvent.click(screen.getByRole("button", { name: "Exit demo" }));
    expect(exit).toHaveBeenCalledWith("/");
  });

  it("offers a backup for a changed workspace and cancel keeps it", () => {
    status.current = { degraded: false, modified: true, recovered: [] };
    render(<Exit />);
    fireEvent.click(screen.getByRole("button", { name: "Exit demo" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Save your demo changes");
    fireEvent.click(screen.getByRole("button", { name: "Stay in demo" }));
    expect(exit).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("downloads a backup before exiting, and stays if the backup fails", async () => {
    status.current = { degraded: false, modified: true, recovered: [] };
    backup.mockRejectedValueOnce(new Error("Could not read a complete backup."));
    render(<Exit />);
    fireEvent.click(screen.getByRole("button", { name: "Exit demo" }));
    fireEvent.click(screen.getByRole("button", { name: "Download backup and exit" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was discarded");
    expect(exit).not.toHaveBeenCalled();

    backup.mockResolvedValueOnce({ unverified: false });
    fireEvent.click(screen.getByRole("button", { name: "Download backup and exit" }));
    await waitFor(() => expect(exit).toHaveBeenCalledWith("/"));
    expect(backup).toHaveBeenLastCalledWith(expect.objectContaining({ completeWorkspace: true, includeResearchGoals: true }));
  });

  it("can discard explicitly", () => {
    status.current = { degraded: false, modified: true, recovered: [] };
    render(<Exit />);
    fireEvent.click(screen.getByRole("button", { name: "Exit demo" }));
    fireEvent.click(screen.getByRole("button", { name: "Exit without a backup" }));
    expect(exit).toHaveBeenCalledWith("/");
    expect(backup).not.toHaveBeenCalled();
  });
});

describe("demo storage notice", () => {
  it("warns while storage is degraded and clears when it recovers", () => {
    render(<DemoStorageNotice />);
    expect(screen.queryByRole("alert")).toBeNull();
    update({ degraded: true });
    expect(screen.getByRole("alert")).toHaveTextContent("kept in memory only");
    update({ degraded: false });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("explains recovered collections and can be dismissed", () => {
    status.current = { degraded: false, modified: true, recovered: ["tasks"] };
    render(<DemoStorageNotice />);
    expect(screen.getByRole("status")).toHaveTextContent("(tasks)");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
