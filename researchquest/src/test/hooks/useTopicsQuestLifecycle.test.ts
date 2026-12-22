import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { demoSupabase, resetDemoTablesToSeed } from "../../lib/demoSupabase";
import { DEMO_USER_ID } from "../../lib/demoData";
import { questStatus, useQuestFailures } from "../../lib/topicQuests";
import { useAppStore } from "../../store/appStore";
import type { TopicQuest, TopicWithCounts } from "../../types/database";

vi.mock("../../lib/supabase", async () => {
  const { demoSupabase: client } = await import("../../lib/demoSupabase");
  return { isDemoMode: false, supabase: client };
});
vi.mock("../../utils/gamification", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../utils/gamification")>()),
  awardXP: vi.fn().mockResolvedValue(undefined),
}));

import { useTopics } from "../../hooks/useTopics";

const TOPIC = "topic-lifecycle";
const T0 = "2026-01-01T00:00:00.000Z";

async function stored(): Promise<TopicQuest[]> {
  const { data } = await demoSupabase.from("topic_quests").select("*").eq("topic_id", TOPIC);
  return (data ?? []) as TopicQuest[];
}

const questRow = (patch: Partial<TopicQuest>) => ({
  id: "lifecycle-quest",
  user_id: DEMO_USER_ID,
  topic_id: TOPIC,
  objective: 'Review and enrich "Old"',
  target_count: 3,
  progress_count: 0,
  due_date: "2999-01-01",
  status: "active",
  created_at: T0,
  updated_at: T0,
  ...patch,
});

const topic = {
  id: TOPIC,
  user_id: DEMO_USER_ID,
  name: "Old",
  created_at: T0,
  updated_at: T0,
  note_count: 0,
  paper_count: 0,
  idea_count: 0,
} as TopicWithCounts;

beforeEach(async () => {
  resetDemoTablesToSeed();
  await demoSupabase.from("topic_quests").delete().eq("user_id", DEMO_USER_ID);
  await demoSupabase.from("topics").insert({ ...topic, note_count: undefined });
  useAppStore.setState({ topics: [topic], selectedTopic: null });
  useQuestFailures.setState({ "lifecycle-quest": undefined });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each([
  // The same local late evening on either side of UTC.
  ["America/Los_Angeles", "2026-03-11T06:30:00Z"],
  ["Asia/Tokyo", "2026-03-10T14:30:00Z"],
])("quest dates in %s", (zone, instant) => {
  const previous = process.env.TZ;
  beforeEach(() => {
    process.env.TZ = zone;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(instant));
  });
  afterEach(() => {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  });

  it("is due three local calendar days ahead and expires after that day", async () => {
    renderHook(() => useTopics(DEMO_USER_ID, { owner: true }));
    await waitFor(async () => expect(await stored()).toHaveLength(1));
    const [quest] = await stored();
    expect(quest!.due_date).toBe("2026-03-13");

    vi.setSystemTime(new Date(Date.parse(instant) + 3 * 86_400_000));
    expect(questStatus(quest!)).toBe("active");
    vi.setSystemTime(new Date(Date.parse(instant) + 4 * 86_400_000));
    expect(questStatus(quest!)).toBe("expired");
  });
});

it("suggests a new quest beside a missed one, without rewriting it", async () => {
  await demoSupabase.from("topic_quests").insert(questRow({ due_date: "2020-01-01" }));
  const views = renderHook(() => ({
    owner: useTopics(DEMO_USER_ID, { owner: true }),
    detail: useTopics(DEMO_USER_ID, { owner: false }),
  }));
  await waitFor(() => expect(views.result.current.detail.quests).toHaveLength(2));
  const rows = await stored();
  expect(rows).toHaveLength(2);
  expect(rows.find((quest) => quest.id === "lifecycle-quest")).toMatchObject({ status: "active", progress_count: 0 });
  expect(rows.map(questStatus).sort()).toEqual(["active", "expired"]);
});

it("does not add a second quest when another tab already has", async () => {
  const first = renderHook(() => useTopics(DEMO_USER_ID, { owner: true }));
  await waitFor(async () => expect(await stored()).toHaveLength(1));
  first.unmount();
  renderHook(() => useTopics(DEMO_USER_ID, { owner: true }));
  await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
  expect(await stored()).toHaveLength(1);
});

/** Makes the next quest update fail, after writing it when `lost` is set. */
function failNextUpdate({ lost = false } = {}) {
  const from = demoSupabase.from.bind(demoSupabase);
  const spy = vi.spyOn(demoSupabase, "from").mockImplementation((table: string) => {
    const builder = from(table);
    if (table !== "topic_quests") return builder;
    const update = builder.update.bind(builder);
    builder.update = (patch: never) => {
      spy.mockRestore();
      const failed = update(patch);
      const run = failed.maybeSingle.bind(failed);
      const chain = new Proxy(failed, {
        get(target, key) {
          if (key === "maybeSingle") {
            return async () => {
              if (lost) await run();
              return { data: null, error: { message: "offline" } };
            };
          }
          const value = Reflect.get(target, key) as unknown;
          if (typeof value !== "function") return value;
          return (...args: unknown[]) => {
            value.apply(target, args);
            return chain;
          };
        },
      });
      return chain;
    };
    return builder;
  });
}

it.each([false, true])("advances once on retry (write reached the server: %s)", async (lost) => {
  await demoSupabase.from("topic_quests").insert(questRow({}));
  const { result } = renderHook(() => useTopics(DEMO_USER_ID, { owner: false }));
  await waitFor(() => expect(result.current.quests).toHaveLength(1));

  failNextUpdate({ lost });
  await act(() => result.current.advanceQuest(TOPIC));
  expect(useQuestFailures.getState()["lifecycle-quest"]).toBe(0);
  expect(result.current.quests[0]!.progress_count).toBe(0);

  await act(() => result.current.advanceQuest(TOPIC));
  expect(useQuestFailures.getState()["lifecycle-quest"]).toBeUndefined();
  expect(result.current.quests[0]!.progress_count).toBe(1);
  expect((await stored())[0]!.progress_count).toBe(1);
});
