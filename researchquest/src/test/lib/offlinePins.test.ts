import { IDBFactory } from "fake-indexeddb";
import { beforeEach, expect, it, vi } from "vitest";
import {
  cacheKeyForList, clearAccountListCache, closeListCacheConnection, forgetDeletedAccountCache,
  invalidateWorkspaceListCache, readListCache, trimListCache, writeListCache,
} from "../../lib/idbCache";
import { listPins, PIN_LIMIT, PinLimitError, pinKey, removePin, savePin } from "../../lib/offlinePins";

const note = (id: string, userId: string) => ({
  id, user_id: userId, updated_at: "2026-01-01T00:00:00Z", title: id, markdown_body: "body",
});
const titles = async (userId: string) => (await listPins(userId)).map((pin) => pin.record.title);

beforeEach(() => {
  closeListCacheConnection();
  vi.restoreAllMocks();
  vi.stubGlobal("indexedDB", new IDBFactory());
  localStorage.clear();
});

it("keeps pins past list expiry, trimming and clearing list copies", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 0, 1));
  await savePin("keeper", "note", note("kept", "keeper"));
  await writeListCache(cacheKeyForList("notes", "keeper"), [note("kept", "keeper")]);
  now.mockReturnValue(Date.UTC(2027, 0, 1));

  await trimListCache("someone-else");
  await clearAccountListCache("keeper");

  expect(await readListCache(cacheKeyForList("notes", "keeper"))).toBeNull();
  expect(await titles("keeper")).toEqual(["kept"]);
});

it("scopes pins to their account", async () => {
  await savePin("owner-a", "note", note("mine", "owner-a"));
  expect(await titles("owner-b")).toEqual([]);
  await expect(savePin("owner-b", "note", note("mine", "owner-a"))).rejects.toThrow("another account");
  await removePin("owner-b", pinKey("note", "owner-a", "mine"));
  expect(await titles("owner-a")).toEqual(["mine"]);
  await removePin("owner-a", pinKey("note", "owner-a", "mine"));
  expect(await titles("owner-a")).toEqual([]);
});

it("refuses to pin beyond the limit but still updates an existing pin", async () => {
  for (let index = 0; index < PIN_LIMIT; index += 1) await savePin("full", "note", note(`n${index}`, "full"));
  await expect(savePin("full", "note", note("extra", "full"))).rejects.toBeInstanceOf(PinLimitError);
  await savePin("full", "note", note("n0", "full"));
  expect(await listPins("full")).toHaveLength(PIN_LIMIT);
});

it("removes pins when the data is cleared or the account deleted", async () => {
  await savePin("cleared", "note", note("a", "cleared"));
  await invalidateWorkspaceListCache("cleared");
  expect(await titles("cleared")).toEqual([]);

  await savePin("deleted", "note", note("b", "deleted"));
  await forgetDeletedAccountCache("deleted");
  expect(await titles("deleted")).toEqual([]);
  await expect(savePin("deleted", "note", note("b", "deleted"))).rejects.toThrow();
});

it("reports a pin that could not be written", async () => {
  vi.stubGlobal("indexedDB", undefined);
  await expect(savePin("nowhere", "note", note("c", "nowhere"))).rejects.toThrow();
});
