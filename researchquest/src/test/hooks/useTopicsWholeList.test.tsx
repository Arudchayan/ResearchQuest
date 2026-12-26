import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { resetTopicsCache, useTopics } from "../../hooks/useTopics";
import { useAppStore } from "../../store/appStore";
import { tableReads } from "../mocks/tableReads";

const db = vi.hoisted(() => ({ from: vi.fn(), channel: vi.fn(), removeChannel: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ isDemoMode: false, supabase: db }));

const topics = Array.from({ length: 2_500 }, (_, index) => ({
  id: `topic-${String(index).padStart(4, "0")}`, user_id: "u", name: `Topic ${index}`,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: new Date(Date.UTC(2026, 0, 1) + index * 1_000).toISOString(),
  topic_notes: [{ count: index }], topic_papers: [{ count: 2 }], topic_ideas: [{ count: 0 }],
}));

/** An active quest, so that the hook does not start one. */
const quest = {
  id: "quest", user_id: "u", topic_id: "topic-0000", objective: "Read", target_count: 3, progress_count: 0,
  status: "active", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", topics: null,
};

beforeEach(() => {
  resetTopicsCache();
  const channel = { on: () => channel, subscribe: () => channel, unsubscribe: vi.fn() };
  db.channel.mockReturnValue(channel);
  useAppStore.setState({ user: { id: "u" } as never, topics: [] });
});

it.each([1_000, 300])("loads every topic, newest first with its counts, past a server cap of %i rows", async (cap) => {
  db.from.mockImplementation(tableReads({ topics, topic_quests: [quest] }, cap).from);
  renderHook(() => useTopics("u", { owner: true }));
  await waitFor(() => expect(useAppStore.getState().topics).toHaveLength(topics.length));
  expect(useAppStore.getState().topics[0]).toMatchObject({ name: "Topic 2499", note_count: 2499, paper_count: 2 });
});
