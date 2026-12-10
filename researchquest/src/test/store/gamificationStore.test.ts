import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useGamificationStore } from "../../store/gamificationStore";

const { from, update, eq } = vi.hoisted(() => ({
  from: vi.fn(), update: vi.fn(), eq: vi.fn(),
}));
vi.mock("../../lib/supabase", () => ({ supabase: { from } }));

const userId = "fixture-user";
const time = new Date("2026-01-01T12:00:00Z");
const store = useGamificationStore.getState;
const hydrate = () => store().hydrateFromProfile({ streak_freeze_tokens: 2, rest_days: 2 });
const boost = { type: "fixture", durationMinutes: 2, label: "Fixture", multiplier: 1.5 };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(time);
  from.mockReset().mockReturnValue({ update });
  update.mockReset().mockReturnValue({ eq });
  eq.mockReset().mockResolvedValue({ error: null });
  store().hydrateFromProfile({ streak_freeze_tokens: 0, rest_days: 0 });
});

afterEach(() => {
  store().clearBoostLocally();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("starts with empty counts and boost state", () => {
  expect(useGamificationStore.getInitialState()).toMatchObject({
    streakFreezeTokens: 0, restDays: 0, activeBoost: null, boostCountdown: null,
  });
});

it("keeps existing counts when a profile is partial", () => {
  hydrate();
  store().hydrateFromProfile({ rest_days: 1 });
  expect(store()).toMatchObject({ streakFreezeTokens: 2, restDays: 1 });
  expect(from).not.toHaveBeenCalled();
});

it("hydrates an active boost and clears it at expiry", async () => {
  const active = { type: "fixture", expires_at: new Date(+time + 2_000).toISOString() };
  store().hydrateFromProfile({ active_boost: active });
  expect(store()).toMatchObject({ activeBoost: active, boostCountdown: "00m 02s" });
  await vi.advanceTimersByTimeAsync(2_000);
  expect(store()).toMatchObject({ activeBoost: null, boostCountdown: null });
  expect(from).not.toHaveBeenCalled();
});

it("clears the countdown when the next profile has no boost", () => {
  store().hydrateFromProfile({
    active_boost: { type: "fixture", expires_at: new Date(+time + 3_700_000).toISOString() },
  });
  expect(store().boostCountdown).toBe("1h 01m");
  store().hydrateFromProfile({ active_boost: null });
  expect(store()).toMatchObject({ activeBoost: null, boostCountdown: null });
  expect(vi.getTimerCount()).toBe(0);
});

it("persists a boost and starts its countdown", async () => {
  await store().activateBoost(userId, boost);
  const active = {
    type: "fixture", label: "Fixture", multiplier: 1.5, expires_at: new Date(+time + 120_000).toISOString(),
  };
  expect(from).toHaveBeenCalledWith("user_profiles");
  expect(update).toHaveBeenCalledWith({ active_boost: active });
  expect(eq).toHaveBeenCalledWith("id", userId);
  expect(store()).toMatchObject({ activeBoost: active, boostCountdown: "02m 00s" });
  store().clearBoostLocally();
  expect(vi.getTimerCount()).toBe(0);
});

it("reports boost write failures and leaves its state unchanged", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  eq.mockResolvedValue({ error: { message: "fixture offline" } });
  await store().activateBoost(userId, { type: "fixture", durationMinutes: 2 });
  expect(store()).toMatchObject({ activeBoost: null, boostCountdown: null });
  expect(error).toHaveBeenCalledWith(expect.stringContaining("fixture offline"));
});

it.each([
  ["consumeFreeze", "streakFreezeTokens", "streak_freeze_tokens"],
  ["useRestDay", "restDays", "rest_days"],
] as const)("%s decrements %s after a successful write", async (action, field, column) => {
  hydrate();
  await expect(store()[action](userId)).resolves.toBe(true);
  expect(update).toHaveBeenCalledWith({ [column]: 1 });
  expect(eq).toHaveBeenCalledWith("id", userId);
  expect(store()[field]).toBe(1);
});

it.each([
  ["consumeFreeze", "streakFreezeTokens"],
  ["useRestDay", "restDays"],
] as const)("%s leaves %s unchanged when the backend fails", async (action, field) => {
  hydrate();
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  eq.mockResolvedValue({ error: { message: "fixture offline" } });
  const pending = store()[action](userId);
  expect(store()[field]).toBe(2);
  await expect(pending).resolves.toBe(false);
  expect(store()[field]).toBe(2);
  expect(error).toHaveBeenCalledWith(expect.stringContaining("fixture offline"));
});

it.each(["consumeFreeze", "useRestDay"] as const)("%s skips the backend when the balance is empty", async action => {
  await expect(store()[action](userId)).resolves.toBe(false);
  expect(from).not.toHaveBeenCalled();
});
