import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGamificationStore as store } from "../../store/gamificationStore";
import { useAppStore } from "../../store/appStore";
import { awardXP, clearAchievementsCache, getXPForLevel } from "../../utils/gamification";
import { demoSessionUser, demoSupabase, resetDemoTablesToSeed } from "../../lib/demoSupabase";
import type { UserProfile } from "../../types/database";

const db = vi.hoisted(() => ({ single: vi.fn(), update: vi.fn(), rpc: vi.fn(), demo: false }));
const log = vi.hoisted(() => ({ error: vi.fn() }));

// Badge grants are covered in achievementGrant.test.ts.
vi.mock("../../utils/achievementGrant", () => ({ requestAchievementGrant: vi.fn() }));
vi.mock("../../lib/supabase", () => ({
  supabase: {
    from: (table: string) => db.demo ? demoSupabase.from(table) : ({
      select: () => ({ eq: () => table === "user_profiles"
        ? { single: db.single }
        : Promise.resolve({ data: [], error: null }) }),
      update: (patch: unknown) => ({ eq: (column: string, key: string) => db.update(table, patch, column, key) }),
    }),
    rpc: (name: string, args: Record<string, unknown>) =>
      db.demo ? demoSupabase.rpc(name, args) : db.rpc(name, args),
  },
}));
vi.mock("../../utils/logger", () => ({
  logger: { error: log.error, warn: vi.fn(), debug: vi.fn(), info: vi.fn() },
}));

const owner = "synthetic-owner";
const now = new Date("2026-12-10T12:00:00Z");
const baseProfile: UserProfile = {
  id: owner, total_xp: 0, current_level: 1, current_streak: 0, longest_streak: 0,
  streak_freeze_tokens: 0, rest_days: 0, theme_preference: "auto", created_at: "", updated_at: "",
};
const boost = { type: "focus", expires_at: "2026-12-10T12:00:02.000Z" };
const cleared = { streak_freeze_tokens: 0, rest_days: 0, active_boost: null };
const awardRow = (patch: Record<string, unknown> = {}) => ({
  data: [{ total_xp: 20, current_level: 1, current_streak: 1, longest_streak: 1,
    last_activity_date: "2026-12-10", streak_freeze_tokens: 1, xp_credited: 20,
    notes_count: 0, papers_count: 0, tasks_completed_count: 1, papers_with_insights_count: 0,
    is_duplicate: false, ...patch }],
  error: null,
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}
const award = () => awardXP(owner, 20, "complete_task", { entityId: "synthetic-task" });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.resetAllMocks();
  db.demo = false;
  db.single.mockResolvedValue({ data: baseProfile, error: null });
  db.update.mockResolvedValue({ error: null });
  useAppStore.getState().setUser(baseProfile);
  store.getState().hydrateFromProfile(cleared);
  clearAchievementsCache();
});

afterEach(() => {
  store.getState().clearBoostLocally();
  useAppStore.getState().setUser(null);
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("gamificationStore profile controls", () => {
  it("starts with zero resources and hydrates supplied counts without dropping omitted counts", () => {
    expect(store.getInitialState()).toMatchObject({ streakFreezeTokens: 0, restDays: 0, activeBoost: null, boostCountdown: null });
    store.getState().hydrateFromProfile({ streak_freeze_tokens: 3, rest_days: 2 });
    store.getState().hydrateFromProfile({ rest_days: 1 });
    expect(store.getState()).toMatchObject({ streakFreezeTokens: 3, restDays: 1 });
  });

  it("displays hours and minutes for an active boost", () => {
    store.getState().hydrateFromProfile({ active_boost: { ...boost, expires_at: "2026-12-10T13:15:00Z" } });
    expect(store.getState().boostCountdown).toBe("1h 15m");
  });

  it("counts down to expiry with only one timer per boost", () => {
    store.getState().hydrateFromProfile({ active_boost: boost });
    store.getState().hydrateFromProfile({ active_boost: boost });
    expect(vi.getTimerCount()).toBe(1);
    expect(store.getState().boostCountdown).toBe("00m 02s");
    vi.advanceTimersByTime(1000);
    expect(store.getState().boostCountdown).toBe("00m 01s");
    vi.advanceTimersByTime(1000);
    expect(store.getState()).toMatchObject({ activeBoost: null, boostCountdown: null });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not schedule a timer for a profile boost that already expired", () => {
    store.getState().hydrateFromProfile({ active_boost: { ...boost, expires_at: now.toISOString() } });
    expect(store.getState()).toMatchObject({ activeBoost: null, boostCountdown: null });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("persists boost metadata before displaying the new countdown", async () => {
    await store.getState().activateBoost(owner, { type: "focus", label: "Focus", multiplier: 2, durationMinutes: 5 });
    expect(db.update).toHaveBeenCalledWith("user_profiles", {
      active_boost: { type: "focus", label: "Focus", multiplier: 2, expires_at: "2026-12-10T12:05:00.000Z" },
    }, "id", owner);
    expect(store.getState().boostCountdown).toBe("05m 00s");
  });

  it("leaves the prior boost unchanged if persistence fails", async () => {
    store.getState().hydrateFromProfile({ active_boost: boost });
    db.update.mockResolvedValueOnce({ error: { message: "offline" } });
    await store.getState().activateBoost(owner, { type: "new", durationMinutes: 5 });
    expect(log.error).toHaveBeenCalledWith("Failed to activate boost:", "offline");
    expect(store.getState().activeBoost).toEqual(boost);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("does not write when there are no freeze tokens or rest days", async () => {
    expect(await store.getState().consumeFreeze(owner)).toBe(false);
    expect(await store.getState().useRestDay(owner)).toBe(false);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("decrements freeze tokens and rest days only after persistence succeeds", async () => {
    store.getState().hydrateFromProfile({ streak_freeze_tokens: 2, rest_days: 3 });
    expect(await store.getState().consumeFreeze(owner)).toBe(true);
    expect(await store.getState().useRestDay(owner)).toBe(true);
    expect(db.update.mock.calls).toEqual([
      ["user_profiles", { streak_freeze_tokens: 1 }, "id", owner],
      ["user_profiles", { rest_days: 2 }, "id", owner],
    ]);
    expect(store.getState()).toMatchObject({ streakFreezeTokens: 1, restDays: 2 });
  });

  it("reports resource write failures without optimistic decrements", async () => {
    store.getState().hydrateFromProfile({ streak_freeze_tokens: 2, rest_days: 3 });
    db.update.mockResolvedValue({ error: { message: "offline" } });
    expect(await store.getState().consumeFreeze(owner)).toBe(false);
    expect(await store.getState().useRestDay(owner)).toBe(false);
    expect(store.getState()).toMatchObject({ streakFreezeTokens: 2, restDays: 3 });
    expect(log.error).toHaveBeenCalledTimes(2);
  });

  it("clears local boost without writing to the profile", () => {
    store.getState().hydrateFromProfile({ active_boost: boost, streak_freeze_tokens: 2 });
    store.getState().clearBoostLocally();
    expect(store.getState()).toMatchObject({ activeBoost: null, boostCountdown: null, streakFreezeTokens: 2 });
    expect(vi.getTimerCount()).toBe(0);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("resets resources and stops the prior account's countdown on sign-out hydration", () => {
    store.getState().hydrateFromProfile({ active_boost: boost, streak_freeze_tokens: 2, rest_days: 3 });
    // Same reset payload used by App when the signed-in user becomes null.
    store.getState().hydrateFromProfile(cleared);
    expect(store.getState()).toMatchObject({ activeBoost: null, boostCountdown: null, streakFreezeTokens: 0, restDays: 0 });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("gamification store integration with the award client", () => {
  it("publishes the server award without a direct profile write", async () => {
    const pending = deferred<ReturnType<typeof awardRow>>();
    db.rpc.mockReturnValueOnce(pending.promise);
    const awarding = award();
    await Promise.resolve();
    expect(useAppStore.getState().user?.total_xp).toBe(0);
    pending.resolve(awardRow());
    expect(await awarding).toMatchObject({ xpEarned: 20, level: 1, leveledUp: false });
    expect(useAppStore.getState().user?.total_xp).toBe(20);
    expect(store.getState().streakFreezeTokens).toBe(1);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("crosses the exact level threshold only when the server total reaches it", async () => {
    const threshold = getXPForLevel(1);
    db.rpc.mockResolvedValueOnce(awardRow({ total_xp: threshold - 1, xp_credited: 19 }));
    expect(await award()).toMatchObject({ level: 1, leveledUp: false });
    db.single.mockResolvedValueOnce({ data: { ...baseProfile, total_xp: threshold - 1 }, error: null });
    db.rpc.mockResolvedValueOnce(awardRow({ total_xp: threshold, current_level: 2, xp_credited: 1 }));
    expect(await award()).toMatchObject({ level: 2, leveledUp: true });
    expect(useAppStore.getState().user).toMatchObject({ total_xp: threshold, current_level: 2 });
  });

  it("displays the partial credit returned by the cap, not the requested amount", async () => {
    db.rpc.mockResolvedValueOnce(awardRow({ total_xp: 3, xp_credited: 3 }));
    expect(await award()).toMatchObject({ xpEarned: 3 });
    expect(useAppStore.getState().user?.total_xp).toBe(3);
  });

  it("logs an RPC failure and leaves both client stores unchanged", async () => {
    db.rpc.mockResolvedValueOnce({ data: null, error: { message: "service unavailable" } });
    expect(await award()).toBeNull();
    expect(log.error).toHaveBeenCalledWith("award_xp RPC failed", "service unavailable");
    expect(useAppStore.getState().user).toBe(baseProfile);
    expect(store.getState().streakFreezeTokens).toBe(0);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("uses the same idempotency key for concurrent repeats and does not apply the duplicate", async () => {
    const a = deferred<ReturnType<typeof awardRow>>();
    const b = deferred<ReturnType<typeof awardRow>>();
    db.rpc.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const first = award();
    const second = award();
    await Promise.resolve();
    expect(db.rpc.mock.calls.map(([, args]) => args.p_idempotency_key)).toEqual([
      owner + ":complete_task:synthetic-task", owner + ":complete_task:synthetic-task",
    ]);
    a.resolve(awardRow());
    expect(await first).toMatchObject({ xpEarned: 20 });
    b.resolve(awardRow({ is_duplicate: true, xp_credited: 0, streak_freeze_tokens: 9 }));
    expect(await second).toMatchObject({ xpEarned: 0, leveledUp: false });
    expect(useAppStore.getState().user?.total_xp).toBe(20);
    expect(store.getState().streakFreezeTokens).toBe(1);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("keeps demo boost writes local and does not invent XP for its unsupported award RPC", async () => {
    resetDemoTablesToSeed();
    db.demo = true;
    try {
      const demoId = demoSessionUser.id;
      await store.getState().activateBoost(demoId, { type: "focus", durationMinutes: 5 });
      expect(store.getState().boostCountdown).toBe("05m 00s");
      const { data } = await demoSupabase.from("user_profiles").select("*").eq("id", demoId).single();
      expect(data?.active_boost).toMatchObject({ type: "focus" });
      expect(await awardXP(demoId, 20, "complete_task")).toBeNull();
      expect(useAppStore.getState().user?.total_xp).toBe(0);
      expect(db.update).not.toHaveBeenCalled();
      expect(db.rpc).not.toHaveBeenCalled();
    } finally {
      resetDemoTablesToSeed();
    }
  });
});
