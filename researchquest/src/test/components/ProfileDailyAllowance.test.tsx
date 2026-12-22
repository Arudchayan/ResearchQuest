import { render, screen, within } from "@testing-library/react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { ProfileDailyAllowance } from "../../components/layout/ProfileDailyAllowance";
import { remainingAllowance } from "../../utils/dailyAllowance";

const { from, select, eq, or, mode } = vi.hoisted(() => ({
  from: vi.fn(), select: vi.fn(), eq: vi.fn(), or: vi.fn(), mode: { demo: false },
}));
vi.mock("../../lib/supabase", () => ({ get isDemoMode() { return mode.demo; }, supabase: { from } }));

const NOW = new Date(2026, 5, 10, 12, 0, 0);
const iso = (offsetHours: number) => new Date(NOW.getTime() - offsetHours * 3600_000).toISOString();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.resetAllMocks();
  mode.demo = false;
  from.mockReturnValue({ select });
  select.mockReturnValue({ eq });
  eq.mockReturnValue({ or });
});
afterEach(() => vi.useRealTimers());

const row = (name: string) => screen.getByText(name).parentElement as HTMLElement;

describe("daily XP allowance", () => {
  it("computes the cap minus the larger of today's and rolling-24h credit", () => {
    const map = remainingAllowance([
      { action: "create_note", xp: 30, local_day: "2026-06-10", created_at: iso(1) },
      { action: "create_note", xp: 40, local_day: "2026-06-09", created_at: iso(5) },
      { action: "create_paper", xp: 500, local_day: "2026-06-10", created_at: iso(1) },
    ], "2026-06-10", NOW.getTime());
    expect(map.get("create_note")).toBe(100 - 70);
    expect(map.get("create_paper")).toBe(0);
    expect(map.get("create_idea")).toBe(200);
  });

  it("shows the remaining award before and after a credited action", async () => {
    or.mockResolvedValueOnce({ data: [], error: null });
    const view = render(<ProfileDailyAllowance owner="u1" totalXp={100} />);
    expect(await screen.findByText("100 of 100 XP left")).toBeVisible();
    expect(screen.getByText("2026-06-10")).toBeVisible();
    expect(from).toHaveBeenCalledWith("xp_events");
    expect(eq).toHaveBeenCalledWith("user_id", "u1");

    or.mockResolvedValueOnce({
      data: [{ action: "create_note", xp: 10, local_day: "2026-06-10", created_at: iso(0) }],
      error: null,
    });
    view.rerender(<ProfileDailyAllowance owner="u1" totalXp={110} />);
    expect(await screen.findByText("90 of 100 XP left")).toBeVisible();
    expect(within(row("New notes")).getByText("90 of 100 XP left")).toBeVisible();
  });

  it("reports an unavailable value, never zero", async () => {
    or.mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    render(<ProfileDailyAllowance owner="u1" totalXp={0} />);
    expect(await screen.findAllByText("Unavailable")).toHaveLength(6);
    expect(screen.queryByText(/\b0 of/)).toBeNull();
  });

  it("is unavailable in the demo workspace, which has no XP ledger", () => {
    mode.demo = true;
    render(<ProfileDailyAllowance owner="u1" totalXp={0} />);
    expect(screen.getAllByText("Unavailable")).toHaveLength(6);
    expect(from).not.toHaveBeenCalled();
  });
});
