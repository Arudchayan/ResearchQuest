import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ActivityHeatmap } from "../../components/dashboard/ActivityHeatmap";
import { useActivityStore } from "../../store/activityStore";

const date = new Date(2026, 2, 30, 12);
afterEach(() => useActivityStore.setState({ snapshot: null }));

describe("ActivityHeatmap", () => {
  it("labels each of the 84 days, exposes a summary, and keeps a single tab stop", () => {
    useActivityStore.setState({
      snapshot: { owner: "one", status: "ready", date, logs: [{ date: "2026-03-30", xp_earned: 120 }] },
    });
    render(<ActivityHeatmap owner="one" />);
    const area = within(screen.getByRole("region", { name: "Research activity" }));
    const buttons = area.getAllByRole("button");
    const today = area.getByRole("button", { name: /120 XP, level 4 of 4/ });
    expect(buttons).toHaveLength(84);
    expect(buttons.filter((button) => button.tabIndex === 0)).toEqual([today]);
    expect(area.getByText(/Current activity streak/)).toHaveTextContent("Longest in this period: 1 day");
    today.focus();
    fireEvent.keyDown(today, { key: "ArrowLeft" });
    expect(buttons[76]).toHaveFocus();
    expect(buttons[76]).toHaveAccessibleName(/0 XP, level 0 of 4/);
    expect(buttons.filter((button) => button.tabIndex === 0)).toEqual([buttons[76]]);
  });

  it("does not expose a previous owner's history; distinguishes an error from empty data", () => {
    useActivityStore.setState({ snapshot: { owner: "old", status: "ready", date, logs: [] } });
    const { rerender } = render(<ActivityHeatmap owner="new" profile />);
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent("Research activity");
    expect(screen.getByRole("status")).toHaveTextContent("Loading activity history");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    useActivityStore.setState({ snapshot: { owner: "new", status: "error", date } });
    rerender(<ActivityHeatmap owner="new" profile />);
    expect(screen.getByRole("status")).toHaveTextContent("temporarily unavailable");
    useActivityStore.setState({ snapshot: { owner: "new", status: "ready", date, logs: [] } });
    rerender(<ActivityHeatmap owner="new" profile />);
    expect(screen.getByText("No activity recorded in this period yet.")).toBeVisible();
  });
});
