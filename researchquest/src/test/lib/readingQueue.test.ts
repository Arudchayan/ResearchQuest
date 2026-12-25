import { describe, expect, it, vi } from "vitest";
import {
  changeReadingQueue, clearReadingQueue, editReadingQueue, parseReadingQueue,
  readingQueueKey, readingQueueRaw, READING_QUEUE_LIMIT, subscribeReadingQueue,
  removeReadingQueueForUndo, restoreReadingQueuePosition,
} from "../../lib/readingQueue";

function memory() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); },
    removeItem: (key: string) => { map.delete(key); },
  };
}

describe("personal reading queue", () => {
  it("keeps unique IDs in intended order, with bounded moves and no input mutation", () => {
    const initial = Object.freeze(["b", "a", "c"]);
    expect(editReadingQueue(initial, { type: "move", id: "c", direction: -1 })).toEqual(["b", "c", "a"]);
    expect(editReadingQueue(initial, { type: "move", id: "b", direction: -1 })).toEqual(initial);
    expect(editReadingQueue(initial, { type: "add", id: "a" })).toEqual(initial);
    expect(editReadingQueue(initial, { type: "remove", ids: ["a"] })).toEqual(["b", "c"]);
    expect(initial).toEqual(["b", "a", "c"]);
  });

  it("persists order independently per account, re-reading at each edit and preserving unrelated profiles", () => {
    const storage = memory();
    for (const id of ["a", "b", "c"]) expect(changeReadingQueue("alice", { type: "add", id }, storage)).toBe(true);
    expect(changeReadingQueue("bob", { type: "add", id: "private-bob" }, storage)).toBe(true);
    expect(changeReadingQueue("alice", { type: "move", id: "c", direction: -1 }, storage)).toBe(true);
    expect(parseReadingQueue(readingQueueRaw("alice", storage))).toEqual(["a", "c", "b"]);
    expect(parseReadingQueue(readingQueueRaw("bob", storage))).toEqual(["private-bob"]);
    expect(changeReadingQueue("alice", { type: "remove", ids: ["a", "missing"] }, storage)).toBe(true);
    expect(parseReadingQueue(readingQueueRaw("alice", storage))).toEqual(["c", "b"]);
    expect(clearReadingQueue("alice", storage)).toBe(true);
    expect(parseReadingQueue(readingQueueRaw("alice", storage))).toEqual([]);
    expect(parseReadingQueue(readingQueueRaw("bob", storage))).toEqual(["private-bob"]);
  });

  it("restores only the deleted ID relative to surviving neighbors despite later edits", () => {
    const storage = memory();
    for (const id of ["a", "b", "c"]) changeReadingQueue("alice", { type: "add", id }, storage);
    changeReadingQueue("bob", { type: "add", id: "private" }, storage);
    const position = removeReadingQueueForUndo("alice", "b", storage)!;
    expect(parseReadingQueue(readingQueueRaw("alice", storage))).toEqual(["a", "c"]);
    changeReadingQueue("alice", { type: "remove", ids: ["a"] }, storage);
    changeReadingQueue("alice", { type: "add", id: "d" }, storage);
    expect(restoreReadingQueuePosition(position, storage)).toBe(true);
    expect(parseReadingQueue(readingQueueRaw("alice", storage))).toEqual(["b", "c", "d"]);
    expect(parseReadingQueue(readingQueueRaw("bob", storage))).toEqual(["private"]);
    changeReadingQueue("alice", { type: "move", id: "b", direction: 1 }, storage);
    expect(restoreReadingQueuePosition(position, storage)).toBe(true);
    expect(parseReadingQueue(readingQueueRaw("alice", storage))).toEqual(["c", "b", "d"]);
  });

  it("uses surviving predecessor or original rank without reviving removed neighbors", () => {
    const storage = memory();
    for (const id of ["a", "b", "c"]) changeReadingQueue("alice", { type: "add", id }, storage);
    const first = removeReadingQueueForUndo("alice", "b", storage)!;
    changeReadingQueue("alice", { type: "remove", ids: ["c"] }, storage);
    changeReadingQueue("alice", { type: "add", id: "d" }, storage);
    expect(restoreReadingQueuePosition(first, storage)).toBe(true);
    expect(parseReadingQueue(readingQueueRaw("alice", storage))).toEqual(["a", "b", "d"]);
    const second = removeReadingQueueForUndo("alice", "b", storage)!;
    changeReadingQueue("alice", { type: "remove", ids: ["a", "d"] }, storage);
    for (const id of ["x", "y"]) changeReadingQueue("alice", { type: "add", id }, storage);
    expect(restoreReadingQueuePosition(second, storage)).toBe(true);
    expect(parseReadingQueue(readingQueueRaw("alice", storage))).toEqual(["x", "b", "y"]);
  });

  it("restores independent deletion receipts without resurrecting the other deleted paper", () => {
    const storage = memory();
    for (const id of ["a", "b", "c", "d"]) changeReadingQueue("alice", { type: "add", id }, storage);
    const b = removeReadingQueueForUndo("alice", "b", storage)!;
    const c = removeReadingQueueForUndo("alice", "c", storage)!;
    changeReadingQueue("alice", { type: "add", id: "e" }, storage);
    expect(restoreReadingQueuePosition(b, storage)).toBe(true);
    expect(parseReadingQueue(readingQueueRaw("alice", storage))).toEqual(["a", "b", "d", "e"]);
    expect(restoreReadingQueuePosition(c, storage)).toBe(true);
    expect(parseReadingQueue(readingQueueRaw("alice", storage))).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("does not restore unqueued, reset, malformed, or capacity-blocked positions", () => {
    const storage = memory(), key = readingQueueKey("alice");
    changeReadingQueue("alice", { type: "add", id: "b" }, storage);
    expect(removeReadingQueueForUndo("alice", "missing", storage)).toBeNull();
    const position = removeReadingQueueForUndo("alice", "b", storage)!;
    storage.setItem(key, "{broken");
    expect(restoreReadingQueuePosition(position, storage)).toBe(false);
    expect(storage.getItem(key)).toBe("{broken");
    storage.setItem(key, JSON.stringify(Array.from({ length: READING_QUEUE_LIMIT }, (_, i) => String(i))));
    const full = storage.getItem(key);
    expect(restoreReadingQueuePosition(position, storage)).toBe(false);
    expect(storage.getItem(key)).toBe(full);
    expect(clearReadingQueue("alice", storage)).toBe(true);
    changeReadingQueue("alice", { type: "add", id: "fresh" }, storage);
    expect(restoreReadingQueuePosition(position, storage)).toBe(true);
    expect(parseReadingQueue(readingQueueRaw("alice", storage))).toEqual(["fresh"]);
  });

  it("leaves the queue intact when removal storage is denied", () => {
    const storage = memory();
    changeReadingQueue("alice", { type: "add", id: "b" }, storage);
    const denied = { ...storage, setItem: () => { throw new Error("denied"); } };
    expect(removeReadingQueueForUndo("alice", "b", denied)).toBeNull();
    expect(parseReadingQueue(readingQueueRaw("alice", storage))).toEqual(["b"]);
  });

  it("never overwrites malformed or unreadable storage and detects rejected writes", () => {
    const storage = memory(), key = readingQueueKey("alice");
    storage.setItem(key, "{not-json");
    expect(changeReadingQueue("alice", { type: "add", id: "a" }, storage)).toBe(false);
    expect(storage.getItem(key)).toBe("{not-json");
    expect(parseReadingQueue(undefined)).toBeNull();
    expect(parseReadingQueue('{"ids":[]}')).toBeNull();
    expect(parseReadingQueue('["a",7]')).toBeNull();
    expect(parseReadingQueue('["a","a","b"]')).toEqual(["a","b"]);
    const silent = { ...memory(), setItem: () => {} };
    expect(changeReadingQueue("alice", { type: "add", id: "a" }, silent)).toBe(false);
    const denied = { ...memory(), getItem: () => { throw new Error("blocked"); } };
    expect(changeReadingQueue("alice", { type: "add", id: "a" }, denied)).toBe(false);
  });

  it("does not silently accept a new entry when at capacity", () => {
    const storage = memory();
    storage.setItem(readingQueueKey("alice"), JSON.stringify(Array.from({ length: READING_QUEUE_LIMIT }, (_, i) => String(i))));
    expect(changeReadingQueue("alice", { type: "add", id: "over" }, storage)).toBe(false);
    expect(parseReadingQueue(readingQueueRaw("alice", storage))?.length).toBe(READING_QUEUE_LIMIT);
  });

  it("notifies only the affected owner in the same document", () => {
    const alice = vi.fn(), bob = vi.fn();
    const stopAlice = subscribeReadingQueue("alice", alice), stopBob = subscribeReadingQueue("bob", bob);
    try {
      const storage = memory();
      expect(changeReadingQueue("alice", { type: "add", id: "a" }, storage)).toBe(true);
      expect(alice).toHaveBeenCalledTimes(1);
      expect(bob).not.toHaveBeenCalled();
      window.dispatchEvent(new StorageEvent("storage", { key: readingQueueKey("bob") }));
      expect(bob).toHaveBeenCalledTimes(1);
      expect(alice).toHaveBeenCalledTimes(1);
    } finally { stopAlice(); stopBob(); }
  });
});
