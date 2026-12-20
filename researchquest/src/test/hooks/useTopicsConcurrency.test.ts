import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { demoSupabase, resetDemoTablesToSeed } from "../../lib/demoSupabase";
import { DEMO_USER_ID } from "../../lib/demoData";
import { useAppStore } from "../../store/appStore";
import type { TopicWithCounts } from "../../types/database";

vi.mock("../../lib/supabase", async () => {
  const { demoSupabase: client } = await import("../../lib/demoSupabase");
  return { isDemoMode: false, supabase: client };
});
vi.mock("../../utils/gamification", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/gamification")>()),
  awardXP: vi.fn().mockResolvedValue(undefined),
}));

import { useTopics } from "../../hooks/useTopics";

const T0 = "2026-01-01T00:00:00.000Z";
const TOPIC = "topic-race";

const topicRow = (): TopicWithCounts =>
  ({
    id: TOPIC,
    user_id: DEMO_USER_ID,
    name: "Race",
    description: null,
    created_at: T0,
    updated_at: T0,
    note_count: 0,
    paper_count: 0,
    idea_count: 0,
  }) as TopicWithCounts;

async function rows(table: string) {
  const { data } = await demoSupabase.from(table).select("*").eq("topic_id", TOPIC);
  return data ?? [];
}

describe("useTopics concurrent link and quest writes", () => {
  beforeEach(async () => {
    resetDemoTablesToSeed();
    const topic = topicRow();
    await demoSupabase.from("topics").insert({ ...topic, note_count: undefined });
    useAppStore.setState({ topics: [topic], selectedTopic: null });
  });

  it("counts a link once when another tab already created it", async () => {
    const { result } = renderHook(() => useTopics(DEMO_USER_ID, { owner: false }));
    await demoSupabase
      .from("topic_notes")
      .insert({ topic_id: TOPIC, note_id: "n1", user_id: DEMO_USER_ID, created_at: T0 });

    let ok = false;
    await act(async () => {
      ok = await result.current.attachTopicToEntity(TOPIC, "n1", "note");
    });
    expect(ok).toBe(true);
    expect(await rows("topic_notes")).toHaveLength(1);
    expect(useAppStore.getState().topics[0]?.note_count).toBe(0);

    await act(async () => {
      await result.current.attachTopicToEntity(TOPIC, "n2", "note");
    });
    expect(useAppStore.getState().topics[0]?.note_count).toBe(1);
  });

  it("does not underflow when the link was already removed elsewhere", async () => {
    const { result } = renderHook(() => useTopics(DEMO_USER_ID, { owner: false }));
    await demoSupabase.from("topic_notes").insert([
      { topic_id: TOPIC, note_id: "n1", user_id: DEMO_USER_ID, created_at: T0 },
      { topic_id: TOPIC, note_id: "n2", user_id: DEMO_USER_ID, created_at: T0 },
    ]);
    useAppStore.setState({ topics: [{ ...topicRow(), note_count: 2 }] });

    await act(async () => {
      await result.current.detachTopicFromEntity(TOPIC, "n1", "note");
    });
    expect(useAppStore.getState().topics[0]?.note_count).toBe(1);
    await act(async () => {
      await result.current.detachTopicFromEntity(TOPIC, "n1", "note");
    });
    expect(useAppStore.getState().topics[0]?.note_count).toBe(1);
    expect(await rows("topic_notes")).toHaveLength(1);
  });

  it("keeps both increments when two tabs advance the same quest", async () => {
    await demoSupabase.from("topic_quests").insert({
      id: "q1",
      user_id: DEMO_USER_ID,
      topic_id: TOPIC,
      objective: "Read",
      target_count: 3,
      progress_count: 0,
      due_date: null,
      status: "active",
      created_at: T0,
      updated_at: T0,
    });
    const tabA = renderHook(() => useTopics(DEMO_USER_ID, { owner: true }));
    const tabB = renderHook(() => useTopics(DEMO_USER_ID, { owner: true }));
    await vi.waitFor(() => {
      expect(tabA.result.current.quests.some((q) => q.id === "q1")).toBe(true);
      expect(tabB.result.current.quests.some((q) => q.id === "q1")).toBe(true);
    });

    await act(async () => {
      await Promise.all([
        tabA.result.current.advanceQuest(TOPIC),
        tabB.result.current.advanceQuest(TOPIC),
      ]);
    });
    const { data } = await demoSupabase.from("topic_quests").select("*").eq("id", "q1").single();
    expect((data as { progress_count: number }).progress_count).toBe(2);

    await act(async () => {
      await Promise.all([
        tabA.result.current.advanceQuest(TOPIC),
        tabB.result.current.advanceQuest(TOPIC),
      ]);
    });
    const { data: capped } = await demoSupabase.from("topic_quests").select("*").eq("id", "q1").single();
    expect((capped as { progress_count: number; status: string }).progress_count).toBe(3);
    expect((capped as { status: string }).status).toBe("completed");
  });
});
