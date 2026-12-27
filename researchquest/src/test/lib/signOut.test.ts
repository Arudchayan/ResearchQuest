import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ signOut: vi.fn(), clear: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ supabase: { auth: { signOut: mocks.signOut } } }));
vi.mock("../../lib/idbCache", async (original) => ({ ...(await original<object>()), clearAccountListCache: mocks.clear }));

import { signOutOfWorkspace } from "../../lib/signOut";
import { writeNoteDraft } from "../../utils/noteDraft";
import { storedKeys } from "../../utils/storageKeys";

describe("signOutOfWorkspace", () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.signOut.mockReset().mockResolvedValue({ error: null });
    mocks.clear.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => vi.useRealTimers());

  it("clears only this account's list copies, after the session ends", async () => {
    await signOutOfWorkspace("user-1");
    expect(mocks.clear).toHaveBeenCalledExactlyOnceWith("user-1");
    expect(mocks.signOut.mock.invocationCallOrder[0]).toBeLessThan(mocks.clear.mock.invocationCallOrder[0]!);
  });

  it("ends the session on this device and cleans up when the server cannot be told", async () => {
    mocks.signOut.mockResolvedValue({ error: new Error("offline") });
    await signOutOfWorkspace("user-1");
    // The other scopes keep the session when the request fails.
    expect(mocks.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    expect(mocks.clear).toHaveBeenCalledOnce();
  });

  it("cleans up although the server never answers", async () => {
    vi.useFakeTimers();
    mocks.signOut.mockReturnValue(new Promise(() => undefined));
    const done = signOutOfWorkspace("user-1");
    await vi.advanceTimersByTimeAsync(3000);
    await done;
    expect(mocks.clear).toHaveBeenCalledOnce();
  });

  it("is done only once the list copies are gone", async () => {
    let cleared!: () => void;
    mocks.clear.mockReturnValue(new Promise<void>((resolve) => { cleared = resolve; }));
    let done = false;
    const leaving = signOutOfWorkspace("user-1").then(() => { done = true; });
    await vi.waitFor(() => expect(mocks.clear).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(done).toBe(false);
    cleared();
    await leaving;
    expect(done).toBe(true);
  });

  it("removes every copy of this account's unsaved text and nobody else's", async () => {
    const draft = { title: "T", content: "Text", base: { title: "T", content: "" } };
    for (const user of ["user-1", "user-2"]) {
      writeNoteDraft(user, "note", draft);
      writeNoteDraft(user, "compose", draft);
      localStorage.setItem(`rq:unsaved-edit:${user}:key`, "{}");
      localStorage.setItem(`rq:idea-edit:${user}:idea`, "{}");
      localStorage.setItem(`researchquest-today-draft:${user}`, "Task");
      localStorage.setItem(`rq_learning_handoff_draft_${user}`, "{}");
    }
    await signOutOfWorkspace("user-1");
    expect(storedKeys("").filter((key) => key.includes("user-1"))).toEqual([]);
    expect(storedKeys("").filter((key) => key.includes("user-2"))).toHaveLength(6);
  });

  it("still signs out when browser storage is unavailable", async () => {
    mocks.clear.mockRejectedValue(new Error("blocked"));
    await expect(signOutOfWorkspace("user-1")).resolves.toBeUndefined();
  });
});
