import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TaskManager } from "../../components/tasks/TaskManager";
import type { Task } from "../../types/database";

const { taskState } = vi.hoisted(() => ({ taskState: { tasks: [] as Task[] } }));

vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({
    tasks: taskState.tasks,
    loading: false,
    createTask: vi.fn(),
    updateTask: vi.fn(),
    saveChecklistEdit: vi.fn(),
    completeTask: vi.fn(),
    deleteTask: vi.fn(),
    restoreTask: vi.fn(),
  }),
}));
vi.mock("../../lib/supabase", () => ({
  supabase: { auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-1" } } }) } },
}));

const description = "First paragraph.\n\nStep one\nStep two\nStep three\n\nSecond paragraph needle here.";

function seed() {
  taskState.tasks = [
    {
      id: "task-1",
      user_id: "user-1",
      title: "Write report",
      description,
      priority: "medium",
      due_date: "2026-05-01",
      completed: false,
      category: "Writing",
      project_id: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    } as Task,
  ];
}

describe("TaskManager layout", () => {
  it("exposes the compact layout toggle with a stable name and accurate pressed state", async () => {
    seed();
    const user = userEvent.setup();
    render(<TaskManager />);
    const toggle = screen.getByRole("button", { name: "Compact layout" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    const card = () => screen.getByRole("heading", { name: "Write report" }).closest(".p-4, .p-3");
    expect(card()).toHaveClass("p-4");

    await user.click(toggle);
    expect(screen.getByRole("button", { name: "Compact layout" })).toHaveAttribute("aria-pressed", "true");
    expect(card()).toHaveClass("p-3");

    await user.click(screen.getByRole("button", { name: "Compact layout" }));
    expect(screen.getByRole("button", { name: "Compact layout" })).toHaveAttribute("aria-pressed", "false");
    expect(card()).toHaveClass("p-4");
  });

  it("keeps authored line breaks in the description and highlights matches in later paragraphs", async () => {
    seed();
    const user = userEvent.setup();
    render(<TaskManager />);
    const paragraph = screen.getByText(/First paragraph\./);
    expect(paragraph).toHaveClass("whitespace-pre-line");
    expect(paragraph.textContent).toBe(description);

    await user.type(screen.getByLabelText("Search tasks"), "needle");
    const mark = within(screen.getByText(/First paragraph\./)).getByText("needle");
    expect(mark.tagName).toBe("MARK");
  });
});
