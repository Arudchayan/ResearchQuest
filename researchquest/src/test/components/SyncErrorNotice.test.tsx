import { IDBFactory } from "fake-indexeddb";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { SyncErrorNotice } from "../../components/layout/SyncErrorNotice";
import { cacheKeyForList, closeListCacheConnection, writeListCache } from "../../lib/idbCache";
import { useAppStore, useShellStore } from "../../store/appStore";
import { supabase } from "../../lib/supabase";

const error = { resource: "notes" as const, message: "Failed to load notes." };
const owner = (id: string) => useAppStore.setState({ user: { id } as never, notes: [] });

beforeEach(() => {
  closeListCacheConnection();
  vi.stubGlobal("indexedDB", new IDBFactory());
});

it("says the data is unavailable when this device has no copy", async () => {
  owner("first-visit");
  render(<SyncErrorNotice error={error} />);
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("unavailable: there is no saved copy"));
  expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
});

it("says when a saved empty list was recorded", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 0, 2, 12));
  await writeListCache(cacheKeyForList("notes", "verified-empty"), []);
  vi.restoreAllMocks();
  owner("verified-empty");
  render(<SyncErrorNotice error={error} />);
  const when = new Date(Date.UTC(2026, 0, 2, 12)).toLocaleString();
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(`The list was empty when it was saved at ${when}.`));
});

it("never describes another account's copy", async () => {
  await writeListCache(cacheKeyForList("notes", "someone-else"), [{ id: "n1" }]);
  owner("me");
  render(<SyncErrorNotice error={error} />);
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("no saved copy"));
});

it("offers a refresh and the last check time on a list without an error", () => {
  useShellStore.getState().clearDataSyncErrors();
  render(<SyncErrorNotice error={null} resource="papers" />);
  expect(screen.getByText("Not checked yet")).toBeInTheDocument();

  const at = Date.UTC(2026, 0, 2, 12);
  vi.spyOn(Date, "now").mockReturnValue(at);
  act(() => useShellStore.getState().markDataSynced("papers"));
  vi.restoreAllMocks();
  const checked = `Last checked ${new Date(at).toLocaleTimeString()}`;
  expect(screen.getByText(checked)).toBeInTheDocument();

  const before = useShellStore.getState().dataSyncRetryCounters.papers;
  fireEvent.click(screen.getByRole("button", { name: "Refresh papers" }));
  expect(useShellStore.getState().dataSyncRetryCounters.papers).toBe(before + 1);

  act(() => useShellStore.getState().beginDataSync("papers"));
  expect(screen.getByText("Checking…")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Refresh papers" }));
  expect(useShellStore.getState().dataSyncRetryCounters.papers).toBe(before + 1);

  // A failed read keeps the last successful time.
  act(() => useShellStore.getState().setDataSyncError("papers", "down"));
  expect(screen.getByText(checked)).toBeInTheDocument();
});

it("stays hidden on screens that only report errors", () => {
  const { container } = render(<SyncErrorNotice error={null} />);
  expect(container).toBeEmptyDOMElement();
});

it("offers the account action instead of a retry when access is refused", () => {
  owner("me");
  const signOut = vi.spyOn(supabase.auth, "signOut").mockResolvedValue({ error: null });
  render(<SyncErrorNotice error={{ ...error, kind: "forbidden" }} />);
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Sign in again" }));
  expect(signOut).toHaveBeenCalledWith({ scope: "local" });
});
