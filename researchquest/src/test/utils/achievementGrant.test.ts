import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { rpc, toastSuccess } = vi.hoisted(() => ({ rpc: vi.fn(), toastSuccess: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ supabase: { rpc } }));
vi.mock("sonner", () => ({ toast: { success: toastSuccess } }));

import {
  ACHIEVEMENT_GRANT_DEBOUNCE_MS,
  achievementGrantSettled,
  onAchievementsGranted,
  requestAchievementGrant,
  resetAchievementGrantForTests,
} from "../../utils/achievementGrant";
import { useAppStore } from "../../store/appStore";
import type { UserProfile } from "../../types/database";

const owner = "synthetic-owner-a";
const row = (type: string, title: string, xp: number, total = 120) =>
  ({ badge_type: type, badge_title: title, badge_xp: xp, total_xp: total, current_level: 1 });

beforeEach(() => {
  vi.useFakeTimers();
  rpc.mockReset();
  toastSuccess.mockReset();
  resetAchievementGrantForTests();
  useAppStore.getState().setUser({ id: owner, total_xp: 50, current_level: 1 } as UserProfile);
});
afterEach(() => {
  resetAchievementGrantForTests();
  useAppStore.getState().setUser(null);
  vi.useRealTimers();
});

describe("requestAchievementGrant", () => {
  it("debounces a burst of XP actions into one server grant", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const calls = [requestAchievementGrant(owner), requestAchievementGrant(owner)];
    await vi.advanceTimersByTimeAsync(ACHIEVEMENT_GRANT_DEBOUNCE_MS - 1);
    calls.push(requestAchievementGrant(owner));
    await vi.advanceTimersByTimeAsync(ACHIEVEMENT_GRANT_DEBOUNCE_MS - 1);
    expect(rpc).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await Promise.all(calls)).toEqual([[], [], []]);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("grant_achievements");
  });

  it("asks immediately on profile open and joins a running request", async () => {
    let finish!: (value: unknown) => void;
    rpc.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const first = requestAchievementGrant(owner, { immediate: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(rpc).toHaveBeenCalledTimes(1);
    const joined = requestAchievementGrant(owner, { immediate: true });
    const settled = achievementGrantSettled(owner);
    finish({ data: [row("first_note", "First Note", 20, 70)], error: null });
    expect(await first).toEqual([{ type: "first_note", title: "First Note", xp: 20 }]);
    expect(await joined).toEqual(await first);
    await settled;
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("announces each new badge once and publishes the server XP total", async () => {
    rpc.mockResolvedValue({ data: [row("first_note", "First Note", 20), row("note_taker_10", "Note Taker", 50)], error: null });
    const seen = vi.fn();
    onAchievementsGranted(seen);
    const pending = requestAchievementGrant(owner);
    await vi.advanceTimersByTimeAsync(ACHIEVEMENT_GRANT_DEBOUNCE_MS);
    await pending;
    expect(toastSuccess.mock.calls).toEqual([
      ["Badge unlocked: First Note", { description: "+20 XP" }],
      ["Badge unlocked: Note Taker", { description: "+50 XP" }],
    ]);
    expect(useAppStore.getState().user).toMatchObject({ id: owner, total_xp: 120, current_level: 1 });
    expect(seen).toHaveBeenCalledExactlyOnceWith(owner, [
      { type: "first_note", title: "First Note", xp: 20 }, { type: "note_taker_10", title: "Note Taker", xp: 50 },
    ]);
  });

  it("stays quiet when nothing is new, the RPC fails, or the rows are malformed", async () => {
    rpc.mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "permission denied" } })
      .mockResolvedValueOnce({ data: [{ badge_type: "", badge_title: "x", badge_xp: 1 }, { badge_type: "x" }], error: null })
      .mockRejectedValueOnce(new Error("offline"));
    for (let i = 0; i < 4; i++) {
      const pending = requestAchievementGrant(owner, { immediate: true });
      await vi.advanceTimersByTimeAsync(0);
      expect(await pending).toEqual([]);
    }
    expect(rpc).toHaveBeenCalledTimes(4);
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(useAppStore.getState().user).toMatchObject({ total_xp: 50 });
  });

  it("does not grant for an account that is no longer signed in", async () => {
    const stale = requestAchievementGrant("synthetic-owner-b");
    const current = requestAchievementGrant(owner);
    expect(await stale).toEqual([]);
    useAppStore.getState().setUser({ id: "synthetic-owner-c" } as UserProfile);
    await vi.advanceTimersByTimeAsync(ACHIEVEMENT_GRANT_DEBOUNCE_MS);
    expect(await current).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
    expect(await requestAchievementGrant("")).toEqual([]);
  });
});
