import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ signOut: vi.fn(), clear: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ supabase: { auth: { signOut: mocks.signOut } } }));
vi.mock("../../lib/idbCache", () => ({ clearAccountListCache: mocks.clear }));

vi.mock("sonner", () => ({ toast: { warning: vi.fn() } }));

import { signOutOfWorkspace } from "../../lib/signOut";
import { searchPresetsKey } from "../../lib/searchPresets";

describe("signOutOfWorkspace", () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.signOut.mockReset().mockResolvedValue({ error: null });
    mocks.clear.mockReset().mockResolvedValue(undefined);
  });

  it("clears only this account's list copies, after the session ends", async () => {
    localStorage.setItem(searchPresetsKey("user-1"), "private query");
    localStorage.setItem(searchPresetsKey("user-2"), "other query");
    await signOutOfWorkspace("user-1");
    expect(localStorage.getItem(searchPresetsKey("user-1"))).toBeNull();
    expect(localStorage.getItem(searchPresetsKey("user-2"))).toBe("other query");
    expect(mocks.clear).toHaveBeenCalledExactlyOnceWith("user-1");
    expect(mocks.signOut.mock.invocationCallOrder[0]).toBeLessThan(mocks.clear.mock.invocationCallOrder[0]);
  });

  it("keeps the copies when signing out fails", async () => {
    mocks.signOut.mockResolvedValue({ error: new Error("offline") });
    await signOutOfWorkspace("user-1");
    expect(mocks.clear).not.toHaveBeenCalled();
  });

  it("reports failed saved-search cleanup without blocking sign-out", async () => {
    localStorage.setItem(searchPresetsKey("user-1"), "private query");
    const remove = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {});
    await expect(signOutOfWorkspace("user-1")).resolves.toEqual({ savedSearchCleanupFailed: true });
    remove.mockRestore();
    expect(mocks.signOut).toHaveBeenCalledOnce();
    expect(mocks.clear).toHaveBeenCalledWith("user-1");
  });

  it("still signs out when browser storage is unavailable", async () => {
    mocks.clear.mockRejectedValue(new Error("blocked"));
    await expect(signOutOfWorkspace("user-1")).resolves.toBeUndefined();
  });
});
