// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RowTable, StoredRow } from "../../lib/rowSaves";
import { setSignedOut } from "../../lib/signedOut";
import { storedKeys } from "../../utils/storageKeys";
import { createDatabase, holdRequests, installDatabase, OFFLINE, type Database } from "../mocks/database";
import { mockSupabaseClient } from "../mocks/supabase";

// One server behind every copy of the modules.
const server = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("../../lib/supabase", () => ({ get supabase() { return server.client; } }));

interface Row extends StoredRow { title: string; body: string }
const ROW: Row = { id: "r", user_id: "u", title: "Title", body: "Body", updated_at: "2026-12-01T00:00:00+00:00" };

let database: Database;
const stored = () => database.row("notes", "r") as unknown as Row;
const kept = () => storedKeys("rq:unsaved-edit:u:");
const writes = () => database.sent("update").length;
const open: { resetSaves: () => void }[] = [];
const setOnline = (value: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, value });
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

/** A second copy of the modules: its own memory, the same browser storage. */
async function openTab() {
  vi.resetModules();
  const saves = await import("../../lib/rowSaves");
  let row = structuredClone(stored());
  const table: RowTable<Row> = { name: "notes", label: "note", read: () => row, show: (next) => { row = next; } };
  const edit = (changes: Partial<Row>) => saves.saveRow(table, { id: "r", userId: "u", changes });
  saves.resumeKeptEdits("u", [table as unknown as RowTable<StoredRow>]);
  open.push(saves);
  await settle();
  return { ...saves, edit, shown: () => row };
}

/** What a browser does in the other tabs when one writes. */
function tellOtherTabs(key: string, newValue: string | null) {
  window.dispatchEvent(new StorageEvent("storage", { key, newValue }));
}

function installLocks() {
  const queues = new Map<string, Promise<unknown>>();
  const request = vi.fn((name: string, task: () => Promise<unknown>) => {
    const turn = (queues.get(name) ?? Promise.resolve()).then(task);
    queues.set(name, turn.catch(() => undefined));
    return turn;
  });
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
}

beforeEach(() => {
  localStorage.clear();
  setOnline(true);
  installLocks();
  database = createDatabase({ notes: [ROW] });
  installDatabase(database, "u");
  server.client = mockSupabaseClient;
  database.intercept = ({ kind }) => (kind === "update" ? OFFLINE : undefined);
});
afterEach(() => {
  open.splice(0).forEach(({ resetSaves }) => resetSaves());
  Reflect.deleteProperty(navigator, "locks");
  vi.restoreAllMocks();
});

describe.each([["with Web Locks", true], ["without Web Locks", false]])("an edit waiting in two tabs, %s", (_, locks) => {
  beforeEach(() => { if (!locks) Reflect.deleteProperty(navigator, "locks"); });

  it.each([["the older tab", [0, 1]], ["the newer tab", [1, 0]]])("stores the last version when %s sends first", async (_name, order) => {
    const first = await openTab();
    await first.edit({ title: "Older" });
    const second = await openTab();
    expect(second.shown().title).toBe("Older");
    await second.edit({ title: "Newer" });

    database.intercept = undefined;
    for (const index of order) await [first, second][index]!.retrySaves();
    expect(stored().title).toBe("Newer");
    expect([first.shown().title, second.shown().title]).toEqual(["Newer", "Newer"]);
    expect([first.unsettledClashes(), second.unsettledClashes(), kept()]).toEqual([[], [], []]);
  });

  it("stores the last version when both send at once", async () => {
    const first = await openTab();
    await first.edit({ title: "Older" });
    const second = await openTab();
    await second.edit({ title: "Newer" });
    database.intercept = undefined;
    await Promise.all([first.retrySaves(), second.retrySaves()]);
    expect(stored().title).toBe("Newer");
    expect([first.unsettledClashes(), second.unsettledClashes(), kept()]).toEqual([[], [], []]);
  });

  it("sends the version made while an older one was on its way", async () => {
    const first = await openTab();
    await first.edit({ title: "Older" });
    const second = await openTab();
    const held = holdRequests(database, ({ kind }) => kind === "update");
    const sending = first.retrySaves();
    await vi.waitFor(() => expect(held).toHaveLength(1));
    await second.edit({ title: "Newer" });
    database.intercept = undefined;
    held[0]!();
    await sending;
    await second.retrySaves();
    expect(stored().title).toBe("Newer");
    expect(kept()).toEqual([]);
  });

  it("sends that version too when another record is edited meanwhile", async () => {
    const first = await openTab();
    await first.edit({ title: "Older" });
    const [name] = kept();
    const second = await openTab();
    const held = holdRequests(database, ({ kind }) => kind === "update");
    const sending = first.retrySaves();
    await vi.waitFor(() => expect(held).toHaveLength(1));
    await second.edit({ title: "Newer" });
    tellOtherTabs(name!, localStorage.getItem(name!));
    // The news of an edit to another record makes this tab read all of them.
    const other = { key: "other", userId: "u", table: "notes", id: "s", changes: { title: "S" }, known: [], at: "2026-12-02T00:00:00.000Z" };
    localStorage.setItem("rq:unsaved-edit:u:other", JSON.stringify(other));
    tellOtherTabs("rq:unsaved-edit:u:other", JSON.stringify(other));
    // The tab that made the edit is gone, so only this one can send it.
    second.resetSaves();
    database.intercept = undefined;
    held[0]!();
    await sending;
    await first.retrySaves();
    expect(stored().title).toBe("Newer");
  });
});

describe("an edit another tab is done with", () => {
  it("is sent once", async () => {
    const first = await openTab();
    await first.edit({ title: "Mine" });
    const second = await openTab();
    database.intercept = undefined;
    const before = writes();
    await Promise.all([first.retrySaves(), second.retrySaves()]);
    expect(writes() - before).toBe(1);
  });

  it("does not undo what was stored after it", async () => {
    const first = await openTab();
    await first.edit({ title: "Mine" });
    const second = await openTab();
    database.intercept = undefined;
    await second.retrySaves();
    // Back to the text the waiting edit was made from, which a merge alone would overwrite.
    database.edit("notes", "r", { title: "Title" });
    await first.retrySaves();
    expect(stored().title).toBe("Title");
    expect(first.shown().title).toBe("Title");
    expect(first.waitingSaves()).toBe(0);
  });

  it("is not written back by a retry or by closing the tab", async () => {
    const tab = await openTab();
    await tab.edit({ title: "Mine" });
    expect(kept()).toHaveLength(1);
    localStorage.clear();
    database.intercept = () => OFFLINE;
    await tab.retrySaves();
    window.dispatchEvent(new Event("pagehide"));
    tab.resetSaves();
    expect(kept()).toEqual([]);
  });

  it("is not kept at all once its account signed out", async () => {
    const tab = await openTab();
    holdRequests(database, ({ kind }) => kind === "update");
    void tab.edit({ title: "Mine" });
    await settle();
    setSignedOut("u", true);
    tab.resetSaves();
    expect(kept()).toEqual([]);
  });

  it("closes the question about it here too", async () => {
    const first = await openTab();
    await first.edit({ title: "Mine" });
    const second = await openTab();
    database.edit("notes", "r", { title: "Theirs" });
    database.intercept = undefined;
    await first.retrySaves();
    await second.retrySaves();
    expect([first.unsettledClashes().length, second.unsettledClashes().length]).toEqual([1, 1]);
    const [name] = kept();
    second.unsettledClashes()[0]!.discard();
    // Before the news arrives, and after.
    expect(await first.unsettledClashes()[0]!.keepMine()).toEqual({ status: "cancelled" });
    tellOtherTabs(name!, null);
    expect(first.unsettledClashes()).toEqual([]);
    expect(stored().title).toBe("Theirs");
  });
});

it("shows and sends an edit whose own tab was closed", async () => {
  const first = await openTab();
  const second = await openTab();
  await first.edit({ title: "Mine" });
  const [name] = kept();
  tellOtherTabs(name!, localStorage.getItem(name!));
  await settle();
  expect([second.shown().title, second.waitingSaves()]).toEqual(["Mine", 1]);
  database.intercept = undefined;
  await second.retrySaves();
  expect(stored().title).toBe("Mine");
});

it("recognises its own text when the tab closed before the reply came", async () => {
  setOnline(false);
  const before = await openTab();
  await before.edit({ title: "First" });
  setOnline(true);
  database.intercept = ({ kind }) => {
    if (kind === "update") database.edit("notes", "r", { title: "First" });
    return OFFLINE;
  };
  await before.retrySaves();
  // The next tab still shows the list it had saved before.
  const loaded = structuredClone(stored());
  Object.assign(stored(), ROW);
  setOnline(false);
  const after = await openTab();
  Object.assign(stored(), loaded);
  await after.edit({ title: "Second" });
  setOnline(true);
  database.intercept = undefined;
  await after.retrySaves();
  expect(after.unsettledClashes()).toEqual([]);
  expect(stored().title).toBe("Second");
});

it("does not leave an older version for another tab when storage is full", async () => {
  const tab = await openTab();
  await tab.edit({ title: "Older" });
  vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
  await tab.edit({ title: "Newer" });
  expect(kept()).toEqual([]);
  database.intercept = undefined;
  await tab.retrySaves();
  expect(stored().title).toBe("Newer");
});

it("sends nothing for an account that was left while another tab held the record", async () => {
  const tab = await openTab();
  await tab.edit({ title: "Mine" });
  database.intercept = undefined;
  const before = database.sent("update").length + database.sent("select").length;
  let release = () => {};
  void navigator.locks.request("rq:save:notes:r", () => new Promise<void>((resolve) => { release = resolve; }));
  const sending = tab.retrySaves();
  await settle();
  tab.resetSaves();
  const left = kept().map((key) => localStorage.getItem(key));
  release();
  await sending;
  await settle();
  expect(database.sent("update").length + database.sent("select").length).toBe(before);
  expect(kept().map((key) => localStorage.getItem(key))).toEqual(left);
  expect(left).toHaveLength(1);
});

it("keeps an open question's text on this device while a later edit is checked against an old copy", async () => {
  const tab = await openTab();
  database.edit("notes", "r", { title: "Theirs" });
  database.intercept = undefined;
  await tab.edit({ title: "Mine" });
  expect(tab.unsettledClashes()).toHaveLength(1);
  const [question] = kept();
  database.edit("notes", "r", { title: "Newest" });
  tab.resendEdits({ name: "notes", label: "note", read: () => tab.shown(), show: () => undefined }, [{
    key: "later", userId: "u", table: "notes", id: "r", changes: { title: "Later" }, known: [{ title: "Newest" }], at: ROW.updated_at,
  }]);
  await settle();
  expect(stored().title).toBe("Later");
  expect(tab.unsettledClashes()).toHaveLength(1);
  expect(kept()).toEqual([question]);
});
