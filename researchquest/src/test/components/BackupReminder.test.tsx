import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BackupReminder } from "../../components/dashboard/BackupReminder";
import {
  backupReminderKey, beginBackup, recordBackupDownload, useBackupStore,
} from "../../store/backupStore";

vi.mock("../../components/settings/DataManagementDialog", () => ({
  DataManagementDialog: ({ open, onClose }: { open: boolean; onClose: () => void }) =>
    open ? <div role="dialog" aria-label="Backup"><button onClick={onClose}>Cancel</button></div> : null,
}));

beforeEach(() => {
  localStorage.clear();
  useBackupStore.setState({ byUser: {} });
});

const seed = (id: string, changesSinceBackup: number) => localStorage.setItem(
  backupReminderKey(id), JSON.stringify({ changesSinceBackup, firstSeenAt: new Date().toISOString() }),
);

describe("Dashboard Backup reminder", () => {
  it("shows at 50, keeps a cancelled export pending, and clears the banner after a download", () => {
    seed("alpha", 50);
    render(<BackupReminder userId="alpha" demo={false} />);
    expect(screen.getByRole("status")).toHaveTextContent("Back up your workspace");
    fireEvent.click(screen.getByRole("button", { name: "Download backup" }));
    expect(screen.getByRole("dialog")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeVisible();
    expect(beginBackup("alpha").changesSinceBackup).toBe(50);
    act(() => recordBackupDownload("alpha", beginBackup("alpha")));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByText("Today")).toHaveAttribute("title", expect.any(String));
    expect(beginBackup("alpha").changesSinceBackup).toBe(0);
  });

  it("can snooze, dismiss and restore without applying another account's reminder or showing demo UI", () => {
    seed("a", 50);
    seed("b", 49);
    const { rerender } = render(<BackupReminder userId="a" demo={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Remind me in 7 days" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByText("Last full backup download started:", { exact: false })).toHaveFocus();
    rerender(<BackupReminder userId="b" demo={false} />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    seed("b", 50);
    rerender(<BackupReminder userId="b" demo />);
    expect(screen.queryByRole("region", { name: "Backup reminders" })).not.toBeInTheDocument();
    rerender(<BackupReminder userId="b" demo={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Never remind me" }));
    expect(beginBackup("b").dismissedForever).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Turn backup reminders back on" }));
    expect(screen.getByRole("status")).toBeVisible();
    expect(beginBackup("a").snoozedUntil).not.toBeNull();
  });
});
