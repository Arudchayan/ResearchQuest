import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TaskCard } from "../../components/tasks/TaskCard";
import type { Task } from "../../types/database";

const task: Task = {
  id: "t1",
  user_id: "u",
  title: "Next week task",
  description: null,
  priority: "medium",
  due_date: "2099-01-08",
  completed: false,
  category: null,
  project_id: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("TaskCard Add to Today", () => {
  const props = { onToggleComplete: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn() };

  it("pins without touching the task and disables once pinned", () => {
    const onPinToday = vi.fn();
    const { rerender } = render(<TaskCard {...props} task={task} onPinToday={onPinToday} />);
    fireEvent.click(screen.getByRole("button", { name: "Add to Today: Next week task" }));
    expect(onPinToday).toHaveBeenCalledWith(task);
    expect(task.due_date).toBe("2099-01-08");
    rerender(<TaskCard {...props} task={task} onPinToday={onPinToday} pinnedToday />);
    expect(screen.getByRole("button", { name: "Pinned to Today: Next week task" })).toBeDisabled();
  });
});
