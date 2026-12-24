import { act, fireEvent, render, screen, within } from "@testing-library/react";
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

describe("ActivityHeatmap rolling calendar", () => {
  const before = new Date(2026, 2, 29, 23, 59);
  const after = new Date(2026, 2, 30, 0, 1);
  const buttons = () => within(screen.getByRole("region", { name: "Research activity" })).getAllByRole("button");
  const stop = () => buttons().filter((button) => button.tabIndex === 0);
  const seed = (date: Date, owner = "one", xp = 0) => {
    act(() => useActivityStore.setState({
      snapshot: { owner, status: "ready", date, logs: [{ date: "2026-03-29", xp_earned: xp }] },
    }));
  };
  const focus = (button: HTMLElement) => act(() => button.focus());

  it.each([
    [new Date(2026, 2, 7, 23, 59), new Date(2026, 2, 8, 12)],
    [new Date(2026, 2, 28, 23, 59), new Date(2026, 2, 29, 12)],
    [before, after],
  ])("preserves a surviving date, DOM node and keyboard tab stop after local midnight (%s)", (start, next) => {
    seed(start);
    render(<ActivityHeatmap owner="one" />);
    const selected = buttons()[76];
    const label = selected.getAttribute("aria-label");
    focus(selected);
    seed(new Date(start.getFullYear(), start.getMonth(), start.getDate(), 23, 59, 30));
    expect(stop()).toEqual([selected]);
    seed(next);
    expect(buttons()).toHaveLength(84);
    expect(stop()).toEqual([selected]);
    expect(selected).toHaveFocus();
    expect(selected).toHaveAttribute("aria-label", label);
    expect(screen.getByText(label!)).toBeInTheDocument();
    fireEvent.keyDown(selected, { key: "ArrowRight" });
    expect(buttons()[82]).toHaveFocus();
    expect(stop()).toEqual([buttons()[82]]);
  });

  it("restores focus to the nearest surviving date when the focused oldest day expires", () => {
    seed(before);
    render(<ActivityHeatmap owner="one" />);
    const oldest = buttons()[0];
    const next = buttons()[1];
    focus(oldest);
    seed(after);
    expect(oldest).not.toBeInTheDocument();
    expect(buttons()[0]).toBe(next);
    expect(next).toHaveFocus();
    expect(stop()).toEqual([next]);
  });

  it("clamps the expired date without stealing outside focus", () => {
    seed(before);
    render(<><button>Outside</button><ActivityHeatmap owner="one" /></>);
    const next = buttons()[1];
    focus(buttons()[0]);
    const outside = screen.getByRole("button", { name: "Outside" });
    focus(outside);
    seed(after);
    expect(stop()).toEqual([next]);
    expect(outside).toHaveFocus();
  });

  it("keeps a hovered date attached to its cell and clears an expired hover", () => {
    seed(before);
    render(<ActivityHeatmap owner="one" />);
    const selected = buttons()[76];
    const hovered = buttons()[0];
    focus(selected);
    fireEvent.mouseMove(hovered);
    expect(screen.getByText(hovered.getAttribute("aria-label")!)).toBeInTheDocument();
    seed(after);
    expect(stop()).toEqual([selected]);
    expect(selected).toHaveFocus();
    expect(screen.getByText(selected.getAttribute("aria-label")!)).toBeInTheDocument();
    expect(hovered).not.toBeInTheDocument();
  });

  it("preserves a surviving hover label without moving the keyboard selection", () => {
    const logs = [{ date: "2026-03-22", xp_earned: 80 }, { date: "2026-01-15", xp_earned: 25 }];
    act(() => useActivityStore.setState({ snapshot: { owner: "one", status: "ready", date: before, logs } }));
    render(<ActivityHeatmap owner="one" />);
    const selected = screen.getByRole("button", { name: /80 XP/ });
    const hovered = screen.getByRole("button", { name: /25 XP/ });
    const hoveredLabel = hovered.getAttribute("aria-label")!;
    focus(selected);
    fireEvent.mouseMove(hovered);
    act(() => useActivityStore.setState({ snapshot: { owner: "one", status: "ready", date: after, logs } }));
    expect(screen.getByText(hoveredLabel)).toBeInTheDocument();
    expect(stop()).toEqual([selected]);
    expect(selected).toHaveFocus();
    fireEvent.keyDown(selected, { key: "ArrowLeft" });
    expect(screen.queryByText(hoveredLabel)).not.toBeInTheDocument();
    expect(stop()).toEqual([buttons()[68]]);
  });

  it("resets a direct ready owner swap to today without displaying old XP", () => {
    seed(before, "one", 120);
    const { rerender } = render(<ActivityHeatmap owner="one" />);
    focus(buttons()[10]);
    expect(screen.getByRole("button", { name: /120 XP/ })).toBeInTheDocument();
    act(() => {
      useActivityStore.setState({
        snapshot: { owner: "two", status: "ready", date: after, logs: [{ date: "2026-03-29", xp_earned: 15 }] },
      });
      rerender(<ActivityHeatmap owner="two" />);
    });
    expect(stop()).toEqual([buttons()[83]]);
    expect(screen.queryByRole("button", { name: /120 XP/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /15 XP/ })).toBeInTheDocument();
  });
});
