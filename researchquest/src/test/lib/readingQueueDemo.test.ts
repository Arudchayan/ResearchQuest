import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearPersistedDemoTables, demoSupabase, resetDemoTablesToSeed } from "../../lib/demoSupabase";
import { DEMO_USER_ID } from "../../lib/demoData";
import { changeReadingQueue, clearReadingQueue, parseReadingQueue, readingQueueRaw } from "../../lib/readingQueue";

const otherOwner = "queue-test-other-profile";
const ids = (owner: string) => parseReadingQueue(readingQueueRaw(owner));
function reset() {
  clearPersistedDemoTables();
  resetDemoTablesToSeed();
  clearReadingQueue(otherOwner);
}
beforeEach(reset);
afterEach(reset);

describe("demo reading queue cleanup", () => {
  it("reset/exit clears demo queue without touching a separate profile", () => {
    expect(changeReadingQueue(DEMO_USER_ID, { type: "add", id: "example" })).toBe(true);
    expect(changeReadingQueue(otherOwner, { type: "add", id: "private-other" })).toBe(true);
    clearPersistedDemoTables();
    expect(ids(DEMO_USER_ID)).toEqual([]);
    expect(ids(otherOwner)).toEqual(["private-other"]);
  });

  it("confirmed demo clear discards the queue, but replay preserves newly added queue entries", async () => {
    expect(changeReadingQueue(DEMO_USER_ID, { type: "add", id: "example" })).toBe(true);
    expect(changeReadingQueue(otherOwner, { type: "add", id: "private-other" })).toBe(true);
    const snapshot = await demoSupabase.rpc("research_clear_snapshot");
    expect(snapshot.error).toBeNull();
    const fingerprint = (snapshot.data as { fingerprint: string }).fingerprint;
    const args = { p_attempt_id: "queue-clear-fixture", p_fingerprint: fingerprint };
    const cleared = await demoSupabase.rpc("research_clear_if_current", args);
    expect(cleared.data).toBe("cleared");
    expect(ids(DEMO_USER_ID)).toEqual([]);
    expect(ids(otherOwner)).toEqual(["private-other"]);
    changeReadingQueue(DEMO_USER_ID, { type: "add", id: "new-entry" });
    const replay = await demoSupabase.rpc("research_clear_if_current", args);
    expect(replay.data).toBe("replayed");
    expect(ids(DEMO_USER_ID)).toEqual(["new-entry"]);
  });
});
