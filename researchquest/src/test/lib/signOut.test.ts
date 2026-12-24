import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ signOut: vi.fn(), clear: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ supabase: { auth: { signOut: mocks.signOut } } }));
vi.mock("../../lib/idbCache", () => ({ clearAccountListCache: mocks.clear }));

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

  it("still signs out when browser storage is unavailable", async () => {
    mocks.clear.mockRejectedValue(new Error("blocked"));
    await expect(signOutOfWorkspace("user-1")).resolves.toBeUndefined();
  });
});
