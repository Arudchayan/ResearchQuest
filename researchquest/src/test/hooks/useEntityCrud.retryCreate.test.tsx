import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useNotes } from "../../hooks/useNotes";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), loading: vi.fn() },
}));

vi.mock("../../utils/gamification", () => ({
  awardXP: vi.fn().mockResolvedValue(true),
  notifyGamificationResult: vi.fn(),
  XP_REWARDS: { CREATE_NOTE: 5, UPDATE_NOTE: 2 },
}));

// #1060: the response is lost after the row commits; the UI retry must adopt that row.
describe("retrying an interrupted create reuses the client-assigned id", () => {
  const server = new Map<string, Record<string, unknown>>();
  let dropNextResponse = false;
  const inserts: Array<Record<string, unknown>> = [];

  beforeEach(() => {
    vi.clearAllMocks();
    server.clear();
    inserts.length = 0;
    dropNextResponse = true;
    useAppStore.setState({ notes: [], notesLoading: false, selectedNote: null });
    mockSupabaseClient.from.mockImplementation(
      () =>
        ({
          insert: (payload: Record<string, unknown>) => {
            inserts.push(payload);
            const row = { ...payload, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" };
            server.set(payload.id as string, row);
            const result = dropNextResponse
              ? { data: null, error: { message: "Failed to fetch" } }
              : { data: row, error: null };
            dropNextResponse = false;
            const chain: Record<string, unknown> = {};
            chain.select = () => chain;
            chain.single = () => Promise.resolve(result);
            return chain;
          },
          select: () => {
            let id = "";
            const chain: Record<string, unknown> = {};
            chain.eq = (col: string, value: string) => {
              if (col === "id") id = value;
              return chain;
            };
            chain.maybeSingle = () => Promise.resolve({ data: server.get(id) ?? null, error: null });
            return chain;
          },
        }) as never,
    );
  });

  it("opens the previously inserted note and inserts no second row", async () => {
    const { result } = renderHook(() => useNotes("user-1"));
    let first: unknown;
    await act(async () => {
      first = await result.current.createNote({ markdown_body: "Body", title: "Idea" });
    });
    expect(first).toBeNull();
    expect(server.size).toBe(1);

    let second: { id: string } | null = null;
    await act(async () => {
      second = await result.current.createNote({ markdown_body: "Body", title: "Idea" });
    });
    expect(server.size).toBe(1);
    expect(inserts).toHaveLength(1);
    expect(second).toMatchObject({ id: inserts[0]!.id });
    expect(useAppStore.getState().notes.map((n) => n.id)).toEqual([inserts[0]!.id]);
  });

  it("does not lose a concurrent create's retry ID when a different create succeeds", async () => {
    const release = new Map<string, () => void>();
    const baseline = mockSupabaseClient.from.getMockImplementation()!;
    mockSupabaseClient.from.mockImplementation((...args) => {
      const table = baseline(...args) as unknown as { insert: (payload: Record<string, unknown>) => { select: () => { single: () => Promise<unknown> } } };
      const insert = table.insert;
      table.insert = (payload) => {
        const chain = insert(payload);
        const single = chain.single;
        chain.single = async () => {
          const response = await single();
          await new Promise<void>(resolve => { release.set(payload.title as string, resolve); });
          return payload.title === "B" ? { data: null, error: { message: "Lost response" } } :
            { data: server.get(payload.id as string), error: null };
        };
        return chain;
      };
      return table as never;
    });
    const { result } = renderHook(() => useNotes("user-1"));
    let a!: ReturnType<typeof result.current.createNote>, b!: ReturnType<typeof result.current.createNote>;
    await act(async () => {
      a = result.current.createNote({ markdown_body: "Body A", title: "A" });
      b = result.current.createNote({ markdown_body: "Body B", title: "B" });
      await Promise.resolve();
    });
    await act(async () => { release.get("A")!(); await a; });
    await act(async () => { release.get("B")!(); expect(await b).toBeNull(); });
    mockSupabaseClient.from.mockImplementation(baseline);

    await act(async () => {
      const retried = await result.current.createNote({ markdown_body: "Body B", title: "B" });
      expect(retried?.id).toBe(inserts[1]!.id);
    });
    expect(inserts).toHaveLength(2);
    expect([...server.values()].filter(row => row.title === "B")).toHaveLength(1);
  });

  it("assigns a fresh id for different content or after a definite rejection", async () => {
    const { result } = renderHook(() => useNotes("user-1"));
    await act(async () => { await result.current.createNote({ markdown_body: "One" }); });
    await act(async () => { await result.current.createNote({ markdown_body: "Two" }); });
    expect(inserts).toHaveLength(2);
    expect(inserts[0]!.id).not.toBe(inserts[1]!.id);
  });
});
