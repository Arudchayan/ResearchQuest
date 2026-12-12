import { beforeEach, expect, it, vi } from "vitest";
import { readFocusHistory, readFocusTopicBreakdown } from "../../components/insights/focusHistory";

type Reply = { data: object[] | null; error: Error | null };
const { replies, requests, from } = vi.hoisted(() => {
  const replies = new Map<string, Reply[]>();
  const requests: { table: string; filters: Record<string, unknown> }[] = [];
  const from = vi.fn((table: string) => {
    const filters: Record<string, unknown> = {};
    const builder = {
      select: vi.fn(() => builder),
      eq: (name: string, value: unknown) => { filters[name] = value; return builder; },
      in: (name: string, value: unknown) => { filters[name] = value; return builder; },
      gte: vi.fn(() => builder),
      lt: vi.fn(() => builder),
      gt: (_name: string, value: unknown) => { filters.cursor = value; return builder; },
      order: vi.fn(() => builder),
      limit: async () => {
        requests.push({ table, filters });
        const reply = replies.get(table)?.shift();
        if (!reply) throw new Error("Unexpected fixture query");
        return reply;
      },
    };
    return builder;
  });
  return { replies, requests, from };
});

vi.mock("../../lib/supabase", () => ({ supabase: { from } }));
const end = new Date("2026-12-13T00:00:00Z");
const start = new Date("2026-12-12T00:00:00Z");
const sessions = [
  { id: "1", target_type: "note" as const, target_id: "n", duration_seconds: 1200, completed_at: "2026-12-12T09:00:00Z" },
  { id: "2", target_type: "paper" as const, target_id: "p", duration_seconds: 900, completed_at: "2026-12-12T09:30:00Z" },
];
const ok = (data: object[] = []): Reply => ({ data, error: null });
const bad = (): Reply => ({ data: null, error: new Error("fixture failed") });

beforeEach(() => {
  replies.clear();
  requests.length = 0;
  from.mockClear();
});

it.each(["topic_notes", "topic_papers"])("does not lose paged history or rank partial topics after %s fails", async (brokenTable) => {
  replies.set("focus_sessions", [ok(sessions.slice(0, 1)), ok(sessions.slice(1)), ok()]);
  const { signal } = new AbortController();
  const rows = await readFocusHistory("owner", start, end, signal);
  expect(rows).toEqual(sessions);
  expect(requests).toEqual([
    { table: "focus_sessions", filters: { user_id: "owner" } },
    { table: "focus_sessions", filters: { user_id: "owner", cursor: "1" } },
    { table: "focus_sessions", filters: { user_id: "owner", cursor: "2" } },
  ]);

  const notePages = () => [ok([{ id: "a", note_id: "n", topic_id: "n-linked" }]), ok()];
  const paperPages = () => [ok([{ id: "b", paper_id: "p", topic_id: "p-linked" }]), ok()];
  replies.set("topic_notes", brokenTable === "topic_notes" ? [bad()] : notePages());
  replies.set("topic_papers", brokenTable === "topic_papers" ? [bad()] : paperPages());
  await expect(readFocusTopicBreakdown("owner", rows, signal)).rejects.toThrow("fixture failed");

  replies.set("topic_notes", notePages());
  replies.set("topic_papers", paperPages());
  await expect(readFocusTopicBreakdown("owner", rows, signal)).resolves.toEqual([
    { ...sessions[0], topicIds: ["n-linked"] },
    { ...sessions[1], topicIds: ["p-linked"] },
  ]);
  expect(requests.slice(3).every(({ table, filters }) =>
    table !== "focus_sessions" && filters.user_id === "owner")).toBe(true);
  expect(rows).toEqual(sessions);
});

it("rejects the whole history if a later page fails", async () => {
  replies.set("focus_sessions", [ok(sessions.slice(0, 1)), bad()]);
  await expect(readFocusHistory("owner", start, end, new AbortController().signal)).rejects.toThrow("fixture failed");
  expect(from.mock.calls).toEqual([["focus_sessions"], ["focus_sessions"]]);
});
