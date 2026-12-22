import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useDataSync } from "../../hooks/useDataSync";
import { clearListCache } from "../../lib/idbCache";
import { useAppStore } from "../../store/appStore";
import { logger } from "../../utils/logger";
import { mockSupabaseClient } from "../mocks/supabase";

const paper = {
  id: "direct-paper", user_id: "user-1", title: "From the direct read", authors: [], tags: [],
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-02T00:00:00Z",
};

function rows(data: unknown[]) {
  const builder: any = {};
  for (const method of ["select", "eq", "gte", "lte", "range", "or", "order", "limit"]) {
    builder[method] = () => builder;
  }
  builder.maybeSingle = () => Promise.resolve({ data: null, error: null });
  builder.then = (onFulfilled: (result: unknown) => unknown) =>
    Promise.resolve({ data, error: null }).then(onFulfilled);
  return builder;
}

beforeEach(async () => {
  await clearListCache();
  useAppStore.setState({ notes: [], papers: [], ideas: [], papersLoading: false });
  vi.stubEnv("VITE_SUPABASE_URL", "https://project.example");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("shows only the direct rows after a 200 response with an invalid envelope", async () => {
  // A misrouted or truncated response: success status, rows not in an array.
  const fetchFn = vi.fn(async (input: string) => new Response(JSON.stringify(
    input.includes("/papers?") ? { data: { items: [{ ...paper, id: "gateway-paper" }] } } : { data: [] },
  )));
  vi.stubGlobal("fetch", fetchFn);
  const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
  mockSupabaseClient.from.mockImplementation((table: string) => rows(table === "papers" ? [paper] : []));

  const { unmount } = renderHook(() => useDataSync("user-1"));

  await waitFor(() => expect(useAppStore.getState().papersLoading).toBe(false));
  await waitFor(() => expect(useAppStore.getState().papers.map(({ id }) => id)).toEqual(["direct-paper"]));
  expect(fetchFn.mock.calls.filter(([url]) => String(url).includes("/papers?"))).toHaveLength(1);
  expect(useAppStore.getState().dataSyncErrors.papers).toBeNull();
  expect(warn).toHaveBeenCalledWith("API gateway list for papers recovered by direct read");
  expect(warn).not.toHaveBeenCalledWith("API gateway list for ideas recovered by direct read");
  unmount();
});
