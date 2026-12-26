import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { toast } from "sonner";
import { useQuestFailures } from "../../lib/topicQuests";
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
import { awardXP } from "../../utils/gamification";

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

  it("keeps the completed quest visible when the earlier advance responds last", async () => {
    await demoSupabase.from("topic_quests").insert({
      id: "late-q", user_id: DEMO_USER_ID, topic_id: TOPIC, objective: "Read",
      target_count: 2, progress_count: 0, due_date: null, status: "active",
      created_at: T0, updated_at: T0,
    });
    vi.mocked(awardXP).mockClear();
    const { result } = renderHook(() => useTopics(DEMO_USER_ID, { owner: true }));
    await vi.waitFor(() => {
      expect(result.current.quests.find(q => q.id === "late-q")?.progress_count).toBe(0);
    });
    let release = () => {};
    let committed = () => {};
    const firstCommitted = new Promise<void>(resolve => { committed = resolve; });
    const reply = new Promise<void>(resolve => { release = resolve; });
    const from = demoSupabase.from.bind(demoSupabase);
    let held = false;
    const spy = vi.spyOn(demoSupabase, "from").mockImplementation(table => {
      const query = from(table);
      if (table !== "topic_quests") return query;
      const update = query.update.bind(query);
      query.update = (patch) => {
        if (held || patch.progress_count !== 1) return update(patch);
        held = true;
        const single = query.maybeSingle.bind(query);
        query.maybeSingle = (() => {
          const execution = single();
          return Promise.resolve(execution).then(async snapshot => {
            committed();
            await reply;
            return snapshot;
          });
        }) as unknown as typeof query.maybeSingle;
        return update(patch);
      };
      return query;
    });
    try {
      let first!: Promise<void>;
      act(() => { first = result.current.advanceQuest(TOPIC); });
      await firstCommitted;
      await act(async () => { await result.current.advanceQuest(TOPIC); });
      expect(result.current.quests.find(q => q.id === "late-q")).toMatchObject({ progress_count: 2, status: "completed" });
      await act(async () => { release(); await first; });
      expect(result.current.quests.find(q => q.id === "late-q")).toMatchObject({ progress_count: 2, status: "completed" });
      const stored = await demoSupabase.from("topic_quests").select("*").eq("id", "late-q").single();
      expect(stored.data).toMatchObject({ progress_count: 2, status: "completed" });
      expect(awardXP).toHaveBeenCalledTimes(1);
    } finally {
      release();
      spy.mockRestore();
    }
  });

  it("a retired matrix-link receipt cannot start a junction or apply a held result's client side effects", async () => {
    vi.mocked(awardXP).mockClear();
    const { result } = renderHook(() => useTopics(DEMO_USER_ID, { owner: false }));
    let allowed = false;
    const guard = () => allowed;
    await act(async () => {
      expect(await result.current.attachTopicToEntity(TOPIC, "n-retired", "note", guard)).toBe(false);
    });
    expect(await rows("topic_notes")).toHaveLength(0);

    let release = () => {};
    let committed = () => {};
    const firstCommitted = new Promise<void>(resolve => { committed = resolve; });
    const reply = new Promise<void>(resolve => { release = resolve; });
    const from = demoSupabase.from.bind(demoSupabase);
    let held = false;
    const spy = vi.spyOn(demoSupabase, "from").mockImplementation(table => {
      const query = from(table);
      if (table !== "topic_notes" || held) return query;
      const upsert = query.upsert.bind(query);
      query.upsert = (payload, options) => {
        held = true;
        const select = query.select.bind(query);
        query.select = ((...selectArgs: Parameters<typeof query.select>) => {
          const execution = select(...selectArgs);
          return Promise.resolve(execution).then(async snapshot => {
            committed();
            await reply;
            return snapshot;
          });
        }) as unknown as typeof query.select;
        return upsert(payload, options);
      };
      return query;
    });
    try {
      allowed = true;
      let pending!: Promise<boolean>;
      act(() => { pending = result.current.attachTopicToEntity(TOPIC, "n-held", "note", guard); });
      await firstCommitted;
      allowed = false;
      await act(async () => { release(); await pending; });
      expect(await rows("topic_notes")).toHaveLength(1);
      expect(useAppStore.getState().topics[0]?.note_count).toBe(0);
      expect(awardXP).not.toHaveBeenCalled();

      allowed = true;
      await act(async () => {
        expect(await result.current.attachTopicToEntity(TOPIC, "n-held", "note", guard)).toBe(true);
      });
      expect(await rows("topic_notes")).toHaveLength(1);
      expect(awardXP).not.toHaveBeenCalled();
    } finally {
      release();
      spy.mockRestore();
    }
  });

  it("does not settle or reward a completing matrix-link quest after an owner round trip", async () => {
    await demoSupabase.from("topic_quests").insert({
      id: "matrix-completing-q", user_id: DEMO_USER_ID, topic_id: TOPIC, objective: "Read",
      target_count: 2, progress_count: 1, due_date: null, status: "active",
      created_at: T0, updated_at: T0,
    });
    vi.mocked(awardXP).mockClear();
    const { result } = renderHook(() => useTopics(DEMO_USER_ID, { owner: true }));
    await vi.waitFor(() => {
      expect(result.current.quests.find(q => q.id === "matrix-completing-q")?.progress_count).toBe(1);
    });
    let epoch = 0;
    const startedEpoch = epoch;
    const guard = () => epoch === startedEpoch;
    let release = () => {};
    let committed = () => {};
    const firstCommitted = new Promise<void>(resolve => { committed = resolve; });
    const reply = new Promise<void>(resolve => { release = resolve; });
    const from = demoSupabase.from.bind(demoSupabase);
    let held = false;
    const spy = vi.spyOn(demoSupabase, "from").mockImplementation(table => {
      const query = from(table);
      if (table !== "topic_quests") return query;
      const update = query.update.bind(query);
      query.update = (patch) => {
        if (held || patch.status !== "completed") return update(patch);
        held = true;
        const single = query.maybeSingle.bind(query);
        query.maybeSingle = (() => {
          const execution = single();
          return Promise.resolve(execution).then(async snapshot => {
            committed();
            await reply;
            return snapshot;
          });
        }) as unknown as typeof query.maybeSingle;
        return update(patch);
      };
      return query;
    });
    const success = vi.spyOn(toast, "success");
    const settle = vi.spyOn(useQuestFailures, "setState");
    try {
      let pending!: Promise<boolean>;
      act(() => { pending = result.current.attachTopicToEntity(TOPIC, "n-quest", "note", guard); });
      await firstCommitted;
      // A → B → A: same owner again, but not the initiating visit.
      epoch += 2;
      await act(async () => { release(); await pending; });
      expect(await rows("topic_notes")).toHaveLength(1);
      const stored = await demoSupabase.from("topic_quests").select("*").eq("id", "matrix-completing-q").single();
      expect(stored.data).toMatchObject({ progress_count: 2, status: "completed" });
      expect(result.current.quests.find(q => q.id === "matrix-completing-q")).toMatchObject({ progress_count: 1, status: "active" });
      expect(settle).not.toHaveBeenCalled();
      expect(awardXP).not.toHaveBeenCalled();
      expect(success).not.toHaveBeenCalledWith("Topic quest completed!");
    } finally {
      release();
      settle.mockRestore();
      success.mockRestore();
      spy.mockRestore();
    }
  });


});
