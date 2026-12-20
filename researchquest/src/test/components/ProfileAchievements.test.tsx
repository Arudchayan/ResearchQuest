import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProfileAchievements } from "../../components/layout/ProfileAchievements";

const { from, select, eq, mode, readDemoBadges } = vi.hoisted(() => ({ from: vi.fn(), select: vi.fn(), eq: vi.fn(), mode: { demo: false }, readDemoBadges: vi.fn() }));
vi.mock("../../lib/supabase", () => ({ get isDemoMode() { return mode.demo; }, supabase: { from } }));
vi.mock("../../lib/demoSupabase", () => ({ readDemoBadges }));
vi.mock("../../utils/achievements", () => ({
  ACHIEVEMENT_CATALOGUE: [
    { type: "first_paper", title: "First Paper", description: "Add a paper", rule: "Add 1 paper", xp: 50 },
    { type: "note_master", title: "Note Master", description: "Write notes", rule: "Write 50 notes", xp: 200 },
  ],
}));
const { settled, grantListeners } = vi.hoisted(() => ({
  settled: { promise: Promise.resolve() as Promise<unknown> },
  grantListeners: new Set<(userId: string) => void>(),
}));
vi.mock("../../utils/achievementGrant", () => ({
  achievementGrantSettled: () => settled.promise,
  onAchievementsGranted: (listener: (userId: string) => void) => {
    grantListeners.add(listener);
    return () => grantListeners.delete(listener);
  },
}));

beforeEach(() => {
  vi.resetAllMocks();
  mode.demo = false;
  settled.promise = Promise.resolve();
  grantListeners.clear();
  from.mockReturnValue({ select });
  select.mockReturnValue({ eq });
});

describe("read-only profile achievements", () => {
  it("uses only recognized owner rows and shows the awarded amount, not the current catalogue amount", async () => {
    eq.mockResolvedValue({ data: [
      { user_id: "a", achievement_type: "first_paper", xp_awarded: 25, earned_at: "2026-01-02T00:00:00Z" },
      { user_id: "b", achievement_type: "note_master", xp_awarded: 200, earned_at: null },
      { user_id: "a", achievement_type: "unknown", xp_awarded: 200, earned_at: null },
    ], error: null });
    render(<ProfileAchievements owner="a" />);
    const earned = await screen.findByRole("article", { name: "First Paper - Unlocked" });
    expect(within(earned).getByText("25 XP awarded")).toBeVisible();
    expect(screen.getByText("(1 / 2 unlocked)")).toBeVisible();
    const locked = screen.getByRole("article", { name: "Note Master - Locked" });
    expect(within(locked).getByText("To unlock: Write 50 notes")).toBeVisible();
    expect(locked).toHaveClass("grayscale");
    expect(from).toHaveBeenCalledExactlyOnceWith("research_achievements");
    expect(select).toHaveBeenCalledExactlyOnceWith("user_id,achievement_type,earned_at,xp_awarded");
    expect(eq).toHaveBeenCalledExactlyOnceWith("user_id", "a");
  });

  it("keeps a failed read distinct from zero badges and retries", async () => {
    eq.mockResolvedValueOnce({ data: null, error: {} }).mockResolvedValueOnce({ data: [], error: null });
    render(<ProfileAchievements owner="a" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load achievements.");
    expect(screen.queryByText("(0 / 2 unlocked)")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry achievements" }));
    expect(await screen.findByText("(0 / 2 unlocked)")).toBeVisible();
    expect(eq).toHaveBeenCalledTimes(2);
  });

  it("ignores an old account response after the profile rekeys", async () => {
    let finish!: (value: unknown) => void;
    eq.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; })).mockResolvedValueOnce({ data: [], error: null });
    const { rerender } = render(<ProfileAchievements key="a" owner="a" />);
    rerender(<ProfileAchievements key="b" owner="b" />);
    expect(await screen.findByText("(0 / 2 unlocked)")).toBeVisible();
    finish({ data: [{ user_id: "a", achievement_type: "first_paper", xp_awarded: 50, earned_at: null }], error: null });
    await Promise.resolve();
    expect(screen.getByRole("article", { name: "First Paper - Locked" })).toBeVisible();
  });
});


it("does not use Supabase or claim XP when computing demo badges", async () => {
  mode.demo = true;
  readDemoBadges.mockReturnValue(["first_paper"]);
  render(<ProfileAchievements owner="demo-a" />);
  const badge = await screen.findByRole("article", { name: "First Paper - Unlocked" });
  expect(within(badge).queryByText(/XP/)).not.toBeInTheDocument();
  expect(readDemoBadges).toHaveBeenCalledExactlyOnceWith("demo-a");
  expect(from).not.toHaveBeenCalled();
});

it("reads recorded badges only after the profile-open grant settles, and refreshes on a new grant", async () => {
  let finishGrant!: () => void;
  settled.promise = new Promise<void>((resolve) => { finishGrant = resolve; });
  eq.mockResolvedValueOnce({ data: [], error: null }).mockResolvedValueOnce({ data: [
    { user_id: "a", achievement_type: "note_master", xp_awarded: 200, earned_at: null },
  ], error: null });
  render(<ProfileAchievements owner="a" />);
  await Promise.resolve();
  expect(from).not.toHaveBeenCalled();
  finishGrant();
  expect(await screen.findByText("(0 / 2 unlocked)")).toBeVisible();
  for (const listener of grantListeners) listener("b");
  await Promise.resolve();
  expect(eq).toHaveBeenCalledTimes(1);
  act(() => { for (const listener of grantListeners) listener("a"); });
  expect(await screen.findByRole("article", { name: "Note Master - Unlocked" })).toBeVisible();
  expect(eq).toHaveBeenCalledTimes(2);
});
