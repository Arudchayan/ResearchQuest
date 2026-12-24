import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StaleBanner } from "../../components/layout/StaleBanner";
import { cacheKeyForList, clearStaleKeys, markStaleKeys } from "../../lib/idbCache";
import { useShellStore } from "../../store/shellStore";

const key = cacheKeyForList("notes", "user-1");
const shell = () => useShellStore.getState();
const connect = (online: boolean) => act(() => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  window.dispatchEvent(new Event(online ? "online" : "offline"));
});

beforeEach(() => shell().clearDataSyncErrors());
afterEach(() => {
  act(() => clearStaleKeys(key));
  vi.restoreAllMocks();
});

it("tells refreshing, offline and failed apart, and clears after a successful retry", () => {
  render(<StaleBanner currentView="notes" />);
  act(() => {
    markStaleKeys(key);
    shell().beginDataSync("notes");
  });
  const banner = () => screen.getByRole("status");
  expect(banner()).toHaveTextContent("Refreshing. Showing cached data that may be out of date: notes.");

  connect(false);
  act(() => shell().setDataSyncError("notes", "Failed to fetch"));
  expect(banner()).toHaveTextContent("You're offline. Showing cached data");

  connect(true);
  expect(banner()).toHaveTextContent("Refresh failed. Showing cached data");

  act(() => {
    shell().retryDataSync("notes");
    shell().beginDataSync("notes");
  });
  expect(banner()).toHaveTextContent("Refreshing.");

  act(() => {
    shell().markDataSynced("notes");
    clearStaleKeys(key);
  });
  expect(screen.queryByRole("status")).toBeNull();
});

it("is silent on screens that do not read the stale list", () => {
  act(() => markStaleKeys(key));
  const { rerender } = render(<StaleBanner currentView="ideas" />);
  expect(screen.queryByRole("status")).toBeNull();
  rerender(<StaleBanner currentView="notes" />);
  expect(screen.getByRole("status")).toHaveTextContent("out of date: notes.");
});
