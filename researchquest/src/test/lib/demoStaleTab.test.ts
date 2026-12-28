import { beforeEach, describe, expect, it, vi } from "vitest";

type Demo = typeof import("../../lib/demoSupabase");

/** Load an independent copy of the demo store, as a second browser tab would. */
async function openTab(): Promise<Demo> {
  vi.resetModules();
  return import("../../lib/demoSupabase");
}

async function names(tab: Demo): Promise<string[]> {
  const { data } = await tab.demoSupabase.from("topics").select("name");
  return (data as { name: string }[]).map((row) => row.name);
}

describe("demo workspace across same-profile tabs", () => {
  beforeEach(() => localStorage.clear());

  it("keeps work saved by another tab when a stale tab saves something unrelated", async () => {
    const tabA = await openTab();
    const tabB = await openTab(); // loaded before A saves, so it is stale

    const { data: quests } = await tabA.demoSupabase.from("topic_quests").select("*");
    const quest = (quests as { id: string; progress?: number }[])[0];
    expect(quest).toBeDefined();
    await tabA.demoSupabase.from("topic_quests").update({ progress: 2 }).eq("id", quest.id);

    await tabB.demoSupabase.from("topics").insert({
      id: "topic-from-b",
      user_id: "demo-user-0001",
      name: "Saved from stale tab",
    });

    const reloaded = await openTab();
    const { data: after } = await reloaded.demoSupabase.from("topic_quests").select("*").eq("id", quest.id);
    expect((after as { progress?: number }[])[0].progress).toBe(2);
    expect(await names(reloaded)).toContain("Saved from stale tab");
  });

  it("keeps both topics when two stale tabs add different topics", async () => {
    const tabA = await openTab();
    const tabB = await openTab();
    await tabA.demoSupabase.from("topics").insert({ id: "topic-a", user_id: "demo-user-0001", name: "Topic from A" });
    await tabB.demoSupabase.from("topics").insert({ id: "topic-b", user_id: "demo-user-0001", name: "Topic from B" });

    const reloaded = await openTab();
    expect(await names(reloaded)).toEqual(expect.arrayContaining(["Topic from A", "Topic from B"]));
  });

  it("shows another tab's saved state when a stale tab reads again", async () => {
    const tabA = await openTab();
    const tabB = await openTab();
    await tabA.demoSupabase.from("topics").insert({ id: "topic-a", user_id: "demo-user-0001", name: "Topic from A" });
    expect(await names(tabB)).toContain("Topic from A");
  });
});

describe("demo inserts keep the last-edited time they carry", () => {
  it("preserves updated_at on insert and restamps it on update", async () => {
    localStorage.clear();
    const tab = await openTab();
    const original = "2024-02-03T04:05:06.000Z";
    await tab.demoSupabase.from("topics").upsert(
      { id: "topic-restored", user_id: "demo-user-0001", name: "Restored", created_at: original, updated_at: original },
      { onConflict: "id", ignoreDuplicates: true },
    );
    const read = async () => {
      const { data } = await tab.demoSupabase.from("topics").select("updated_at").eq("id", "topic-restored");
      return (data as { updated_at: string }[])[0].updated_at;
    };
    expect(await read()).toBe(original);
    await tab.demoSupabase.from("topics").update({ name: "Edited" }).eq("id", "topic-restored");
    expect(await read()).not.toBe(original);
  });
});

describe("demo saves name the revision they were made against", () => {
  beforeEach(() => localStorage.clear());

  it.each(["notes", "papers", "ideas", "tasks", "topics"])("gives every update of %s a new revision, and refuses an older one", async (table) => {
    vi.useFakeTimers({ now: new Date("2026-12-26T00:00:00Z") });
    try {
      const { demoSupabase } = await openTab();
      const text = table === "topics" ? "name" : "title";
      const read = async () => ((await demoSupabase.from(table).select("*").limit(1)).data as Record<string, string>[])[0]!;
      const base = await read();
      const save = async (value: string, revision: string) => (await demoSupabase.from(table).update({ [text]: value })
        .eq("id", base.id).eq("updated_at", revision).select()).data as Record<string, string>[];
      // Both saves fall in the same millisecond.
      const [first] = await save("First", base.updated_at!);
      expect(first!.updated_at).not.toBe(base.updated_at);
      const [second] = await save("Second", first!.updated_at!);
      expect(second!.updated_at).not.toBe(first!.updated_at);
      expect(await save("Stale", first!.updated_at!)).toEqual([]);
      expect((await read())[text]).toBe("Second");
    } finally {
      vi.useRealTimers();
    }
  });
});
