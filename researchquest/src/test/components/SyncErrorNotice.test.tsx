import { IDBFactory } from "fake-indexeddb";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { SyncErrorNotice } from "../../components/layout/SyncErrorNotice";
import { cacheKeyForList, closeListCacheConnection, writeListCache } from "../../lib/idbCache";
import { useAppStore } from "../../store/appStore";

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
