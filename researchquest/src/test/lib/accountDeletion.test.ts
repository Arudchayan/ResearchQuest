import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteOwnAccount } from "../../lib/accountDeletion";
import { searchPresetsKey } from "../../lib/searchPresets";
import { readNoteDraft, writeNoteDraft } from "../../utils/noteDraft";
import { cacheKeyForList, readListCache, writeListCache } from "../../lib/idbCache";

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  signOut: vi.fn(),
  invoke: vi.fn(),
}));

vi.mock("../../lib/supabase", () => ({
  supabase: { auth, functions: { invoke: auth.invoke } },
}));

function session(userId: string) {
  return { data: { session: { user: { id: userId }, access_token: "test-token" } }, error: null };
}

describe("account deletion client", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("removes the deleted owner's lists and persisted app state only after the server receipt", async () => {
    const userId = "deletion-client-fixture";
    const deletedKey = cacheKeyForList("notes", userId);
    const otherKey = cacheKeyForList("notes", "other-fixture");
    await writeListCache(deletedKey, ["deleted note"]);
    await writeListCache(otherKey, ["other note"]);
    localStorage.setItem("researchquest-focus-timer", "fixture");
    localStorage.setItem("unrelated", "keep");
    localStorage.setItem(searchPresetsKey(userId), "private saved query");
    localStorage.setItem(searchPresetsKey("other-fixture"), "separate saved query");
    auth.getSession.mockResolvedValue(session(userId));
    auth.signOut.mockResolvedValue({ error: null });
    auth.invoke.mockResolvedValueOnce({ data: null, error: new Error("not confirmed") });
    await expect(deleteOwnAccount(userId, "DELETE", "synthetic")).rejects.toThrow("could not be confirmed");
    expect(auth.signOut).not.toHaveBeenCalled();
    expect((await readListCache(deletedKey))?.data).toEqual(["deleted note"]);
    expect(localStorage.getItem("researchquest-focus-timer")).toBe("fixture");

    auth.invoke.mockResolvedValue({ data: { deleted: true }, error: null });
    await expect(deleteOwnAccount(userId, "DELETE", "synthetic")).resolves.toEqual({ localCleanupFailed: false });
    expect(auth.invoke).toHaveBeenLastCalledWith("delete-account", {
      headers: { Authorization: "Bearer test-token" },
      body: { confirmation: "DELETE", password: "synthetic" },
    });
    expect(auth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    await writeListCache(deletedKey, ["late response"]);
    expect(await readListCache(deletedKey)).toBeNull();
    expect((await readListCache(otherKey))?.data).toEqual(["other note"]);
    expect(localStorage.getItem("researchquest-focus-timer")).toBeNull();
    expect(localStorage.getItem("unrelated")).toBe("keep");
    expect(localStorage.getItem(searchPresetsKey(userId))).toBeNull();
    expect(localStorage.getItem(searchPresetsKey("other-fixture"))).toBe("separate saved query");
  });

  it("does not send a deletion request if a different user is now signed in", async () => {
    auth.getSession.mockResolvedValue(session("different-user"));
    await expect(deleteOwnAccount("old-user", "DELETE", "synthetic")).rejects.toThrow("session changed");
    expect(auth.invoke).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("removes only the deleted owner's unsaved note drafts, even if sign-out fails", async () => {
    writeNoteDraft("owner", "note-1", { title: "Mine", content: "private text" });
    writeNoteDraft("owner", "note-2", { title: "Mine too", content: "private text" });
    writeNoteDraft("owner-2", "note-1", { title: "Theirs", content: "keep" });
    // Remembered task views go by account too; a failed sign-out skips the general sweep.
    localStorage.setItem(searchPresetsKey("owner"), "private saved query");
    localStorage.setItem(searchPresetsKey("owner-2"), "separate saved query");
    localStorage.setItem("rq_task_view_owner", "{}");
    localStorage.setItem("rq_task_view_owner-2", "{}");
    // Focus runs set aside at sign-out (#997).
    localStorage.setItem("researchquest-focus-timer:owner", "private intention");
    localStorage.setItem("researchquest-focus-timer:owner-2", "keep");
    auth.getSession.mockResolvedValue(session("owner"));
    auth.signOut.mockImplementation(async () => {
      // An editor closing during sign-out writes one more draft.
      writeNoteDraft("owner", "note-3", { title: "Late", content: "private text" });
      return { error: new Error("offline") };
    });
    auth.invoke.mockResolvedValueOnce({ data: null, error: new Error("not confirmed") });
    await expect(deleteOwnAccount("owner", "DELETE", "synthetic")).rejects.toThrow("could not be confirmed");
    expect(readNoteDraft("owner", "note-1")?.content).toBe("private text");

    auth.invoke.mockResolvedValue({ data: { deleted: true }, error: null });
    await expect(deleteOwnAccount("owner", "DELETE", "synthetic")).resolves.toEqual({ localCleanupFailed: true });
    expect(Object.keys(localStorage).filter((key) => key.includes(":owner:"))).toEqual([]);
    expect(readNoteDraft("owner-2", "note-1")?.content).toBe("keep");
    expect(localStorage.getItem(searchPresetsKey("owner"))).toBeNull();
    expect(localStorage.getItem(searchPresetsKey("owner-2"))).toBe("separate saved query");
    expect(localStorage.getItem("rq_task_view_owner")).toBeNull();
    expect(localStorage.getItem("rq_task_view_owner-2")).toBe("{}");
    expect(localStorage.getItem("researchquest-focus-timer:owner")).toBeNull();
    expect(localStorage.getItem("researchquest-focus-timer:owner-2")).toBe("keep");
  });

  it.each(["rq:note-draft:owner:note-1", "researchquest-focus-timer:owner"])(
    "attempts saved search cleanup independently when removal of %s throws after confirmed deletion",
    async (failedKey) => {
      writeNoteDraft("owner", "note-1", { title: "Mine", content: "private" });
      localStorage.setItem("researchquest-focus-timer:owner", "private intention");
      localStorage.setItem(searchPresetsKey("owner"), "private saved query");
      localStorage.setItem(searchPresetsKey("owner-2"), "separate saved query");
      auth.getSession.mockResolvedValueOnce(session("owner")).mockResolvedValueOnce(session("owner-2"));
      auth.invoke.mockResolvedValue({ data: { deleted: true }, error: null });
      const remove = Storage.prototype.removeItem;
      const spy = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function (this: Storage, key: string) {
        if (key === failedKey) throw new Error("Synthetic storage failure");
        return remove.call(this, key);
      });
      try {
        await expect(deleteOwnAccount("owner", "DELETE", "synthetic")).resolves.toEqual({ localCleanupFailed: true });
        expect(localStorage.getItem(searchPresetsKey("owner"))).toBeNull();
        expect(localStorage.getItem(searchPresetsKey("owner-2"))).toBe("separate saved query");
        expect(auth.invoke).toHaveBeenCalledTimes(1);
        expect(auth.signOut).not.toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
    },
  );
});
