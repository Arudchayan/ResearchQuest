import { renderHook, act } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { usePapers } from "../../hooks/usePapers";
import { useAppStore } from "../../store/appStore";

const inserted: Record<string, unknown>[] = [];

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("../../utils/gamification", () => ({
  awardXP: vi.fn().mockResolvedValue(null),
  notifyGamificationResult: vi.fn(),
  XP_REWARDS: {},
}));
// A database that has none of the later paper columns.
vi.mock("../../lib/supabase", () => {
  const builder = (error: { code: string } | null, data: unknown) => {
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "eq", "in", "neq"]) chain[method] = () => chain;
    chain.single = () => Promise.resolve({ data: error ? null : data, error });
    chain.then = (done: (value: unknown) => unknown) =>
      Promise.resolve({ data: error ? null : [], error }).then(done);
    return chain;
  };
  return {
    supabase: {
      from: (table: string) => ({
        ...builder(null, null),
        insert: (row: Record<string, unknown>) => {
          if (table === "papers") inserted.push(row);
          return "volume" in row || "captured_from" in row
            ? builder({ code: "PGRST204" }, null)
            : builder(null, { ...row, id: "p1", authors: [] });
        },
      }),
      auth: { getUser: vi.fn() },
    },
  };
});

beforeEach(() => {
  inserted.length = 0;
  vi.clearAllMocks();
  useAppStore.setState({ papers: [] });
});

it.each([
  [{ captured_from: "manual" }, 0],
  [{ captured_from: "manual", volume: "4" }, 1],
])("saves a paper without columns the database lacks (%j)", async (extra, warnings) => {
  const { result } = renderHook(() => usePapers("u1"));
  let created: unknown;
  await act(async () => {
    created = await result.current.createPaper({ title: "T", authors: [], ...extra });
  });
  expect(created).toMatchObject({ title: "T" });
  expect(inserted).toHaveLength(2);
  expect(Object.keys(inserted[1]!)).not.toEqual(expect.arrayContaining(["captured_from"]));
  expect(inserted[1]).not.toHaveProperty("volume");
  expect(toast.warning).toHaveBeenCalledTimes(warnings);
});
