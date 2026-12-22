/** Demo adapter behaviour that must match PostgREST and Supabase Realtime. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { demoSupabase, resetDemoTablesToSeed } from "../../lib/demoSupabase";
import { DEMO_USER_ID } from "../../lib/demoData";

const user_id = DEMO_USER_ID;
const tag = "contract-fixture";
const note = (id: string, title = tag) => ({ id, user_id, title, markdown_body: tag });
const titles = async (...ids: string[]) =>
  ((await demoSupabase.from("notes").select("title").in("id", ids).order("title")).data as Array<{ title: string }>)
    .map((row) => row.title);
const listen = (event: string) => {
  const callback = vi.fn();
  const channel = demoSupabase.channel(`contract-${event}`)
    .on("postgres_changes", { event, table: "notes", filter: `user_id=eq.${user_id}` }, callback)
    .subscribe();
  return { callback, channel };
};

afterEach(resetDemoTablesToSeed);

describe("single row contracts", () => {
  const read = () => demoSupabase.from("notes").select("id").eq("markdown_body", tag);

  it.each([0, 1, 2])("%i matches", async (count) => {
    for (let i = 0; i < count; i++) await demoSupabase.from("notes").insert(note(`cardinality-${i}`));
    const single = await read().single();
    const maybe = await read().maybeSingle();
    const row = count === 1 ? { id: "cardinality-0" } : null;
    expect(single.data).toEqual(row);
    expect(single.error?.code).toBe(count === 1 ? undefined : "PGRST116");
    expect(maybe.data).toEqual(row);
    expect(maybe.error?.code).toBe(count === 2 ? "PGRST116" : undefined);
  });

  it("rolls back a write that single() cannot satisfy", async () => {
    await demoSupabase.from("notes").insert([note("a"), note("b")]);
    const { callback } = listen("*");
    const update = await demoSupabase.from("notes").update({ title: "changed" }).eq("markdown_body", tag).select().single();
    const remove = await demoSupabase.from("notes").delete().eq("markdown_body", tag).select().single();
    expect([update.error?.code, remove.error?.code]).toEqual(["PGRST116", "PGRST116"]);
    expect(await titles("a", "b")).toEqual([tag, tag]);
    expect(callback).not.toHaveBeenCalled();
  });
});

describe("writes", () => {
  it("rejects a duplicate key and still ignores it on request", async () => {
    await demoSupabase.from("notes").insert(note("twice"));
    const second = await demoSupabase.from("notes").insert(note("twice", "again"));
    expect(second.error?.code).toBe("23505");
    const ignored = await demoSupabase.from("notes")
      .upsert(note("twice", "again"), { onConflict: "id", ignoreDuplicates: true }).select();
    expect(ignored).toMatchObject({ data: [], error: null });
    expect(await titles("twice")).toEqual([tag]);
  });

  it("applies a batch entirely or not at all", async () => {
    await demoSupabase.from("notes").insert(note("taken"));
    const { callback } = listen("*");
    const insert = await demoSupabase.from("notes").insert([note("fresh"), note("taken")]);
    const upsert = await demoSupabase.from("topic_notes").upsert(
      [{ id: "link-1", user_id, topic_id: "t", note_id: "n" }, { id: "link-1", user_id, topic_id: "t", note_id: "m" }],
      { onConflict: "topic_id,note_id" },
    );
    expect([insert.error?.code, upsert.error?.code]).toEqual(["23505", "23505"]);
    expect(await titles("fresh", "taken")).toEqual([tag]);
    expect((await demoSupabase.from("topic_notes").select("*").eq("topic_id", "t")).data).toEqual([]);
    expect(callback).not.toHaveBeenCalled();
  });

  it("reports the pre-change row from an upsert and keeps untouched columns", async () => {
    await demoSupabase.from("notes").insert({ ...note("upserted", "Original"), created_at: "2026-01-01T00:00:00Z" });
    const { callback } = listen("UPDATE");
    await demoSupabase.from("notes").upsert({ id: "upserted", user_id, title: "New" });
    expect(callback).toHaveBeenCalledWith(expect.objectContaining({
      old: expect.objectContaining({ title: "Original" }),
      new: expect.objectContaining({ title: "New", markdown_body: tag, created_at: "2026-01-01T00:00:00Z" }),
    }));
  });
});

describe("realtime", () => {
  const writeAll = async () => {
    await demoSupabase.from("notes").insert(note("live"));
    await demoSupabase.from("notes").update({ title: "edited" }).eq("id", "live");
    await demoSupabase.from("notes").delete().eq("id", "live");
  };

  it("filters by event type and shapes payloads like realtime-js", async () => {
    const inserts = listen("INSERT");
    const all = listen("*");
    await writeAll();
    expect(inserts.callback.mock.calls.map(([payload]) => payload.eventType)).toEqual(["INSERT"]);
    const [inserted, updated, deleted] = all.callback.mock.calls.map(([payload]) => payload);
    expect(inserted).toMatchObject({ schema: "public", table: "notes", eventType: "INSERT", old: {}, new: { title: tag } });
    expect(updated).toMatchObject({ eventType: "UPDATE", old: { title: tag }, new: { title: "edited" } });
    expect(deleted).toMatchObject({ eventType: "DELETE", new: {}, old: { id: "live" } });
    await demoSupabase.removeChannel(inserts.channel);
    await demoSupabase.removeChannel(all.channel);
  });

  it("removeChannel detaches only the addressed channel", async () => {
    const removed = listen("*");
    const kept = listen("*");
    await expect(demoSupabase.removeChannel(removed.channel)).resolves.toBe("ok");
    await writeAll();
    expect(removed.callback).not.toHaveBeenCalled();
    expect(kept.callback).toHaveBeenCalledTimes(3);
    await demoSupabase.removeChannel(kept.channel);
  });
});

it("sorts date-looking titles as text and due dates by time", async () => {
  await demoSupabase.from("notes").insert(["January 1", "February 1", "2026"].map((title) => note(title, title)));
  expect(await titles("January 1", "February 1", "2026")).toEqual(["2026", "February 1", "January 1"]);
  await demoSupabase.from("tasks").insert([
    { id: "due-later", user_id, title: tag, due_date: "2026-12-10T23:00:00-05:00" },
    { id: "due-first", user_id, title: tag, due_date: "2026-12-11T01:00:00Z" },
  ]);
  const { data } = await demoSupabase.from("tasks").select("id").eq("title", tag).order("due_date");
  expect(data).toEqual([{ id: "due-first" }, { id: "due-later" }]);
});
