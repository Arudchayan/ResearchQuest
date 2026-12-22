import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TaskCard } from "../../components/tasks/TaskCard";
import type { Task } from "../../types/database";

const task = (due_date: string, completed = false) => ({
  id: "t", user_id: "u", title: "Task", priority: "medium", due_date, completed,
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
}) as Task;

const show = (row: Task) =>
  render(<TaskCard task={row} onToggleComplete={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} />);

describe("TaskCard deadline language", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 4, 31, 23, 30) }));
  afterEach(() => vi.useRealTimers());

  it.each([
    ["2026-05-30", "Overdue", "May 30, 2026"],
    ["2026-05-31", "Due today", "May 31, 2026"],
    ["2026-06-01", "Due tomorrow", "Jun 1, 2026"],
  ])("reads %s as %s with the exact date", (due, label, exact) => {
    show(task(due));
    expect(screen.getByText(`(${label})`)).toBeInTheDocument();
    expect(screen.getByText(exact)).toHaveAttribute("dateTime", due);
  });

  it.each([["2026-06-02", false], ["2026-05-31", true]])("shows only the date for %s (completed: %s)", (due, completed) => {
    const { container } = show(task(due, completed));
    expect(container.querySelector("time")).toHaveAttribute("dateTime", due);
    expect(screen.queryByText(/Due today|Due tomorrow|Overdue/)).toBeNull();
  });
});
