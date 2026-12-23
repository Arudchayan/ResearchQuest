import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TaskManager } from "../../components/tasks/TaskManager";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";
import type { Task } from "../../types/database";

vi.mock("../../lib/taskChecklistAvailability", () => ({ taskChecklistAvailable: vi.fn(async () => false) }));
vi.mock("../../lib/supabase", async () => ({ supabase: (await import("../mocks/supabase")).mockSupabaseClient, isDemoMode: false }));

const { taskState } = vi.hoisted(() => ({ taskState: { tasks: [] as Task[] } }));

vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({
    tasks: taskState.tasks, loading: false, updateTask: vi.fn(),
    createTask: vi.fn(), completeTask: vi.fn(), deleteTask: vi.fn(), restoreTask: vi.fn(), saveChecklistEdit: vi.fn(),
  }),
}));

const row = (id: string, patch: Partial<Task> = {}): Task => ({
  id, user_id: "user-1", title: `Task ${id}`, completed: false, priority: "medium",
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", ...patch,
});

function mount(tasks: Task[]) {
  taskState.tasks = tasks;
  useAppStore.setState({ tasks, selectedTask: null, dataSyncErrors: {} });
  return render(<TaskManager />);
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  window.history.replaceState(null, "", "/tasks");
  mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
});

describe("TaskManager long and filtered lists", () => {
  it("lists one page, adds the next on request and moves focus to its first task", () => {
    mount(Array.from({ length: 130 }, (_, i) => row(String(i).padStart(3, "0"))));
    expect(document.querySelectorAll("[data-task-id]")).toHaveLength(100);
    expect(screen.getByText("Showing 100 of 130 tasks")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Show 30 more"));
    expect(document.querySelectorAll("[data-task-id]")).toHaveLength(130);
    expect(document.activeElement?.closest("[data-task-id]")).toHaveAttribute("data-task-id", "100");
  });

  it("shows an opened task beyond the first page without listing everything before it", () => {
    const tasks = Array.from({ length: 300 }, (_, i) => row(String(i).padStart(3, "0")));
    taskState.tasks = tasks;
    useAppStore.setState({ tasks, selectedTask: tasks[250]!, dataSyncErrors: {} });
    render(<TaskManager />);
    expect(screen.getByText("Task 250")).toBeInTheDocument();
    expect(document.querySelectorAll("[data-task-id]")).toHaveLength(101);
  });

  it("explains that the opened task is filtered out and reveals only it", async () => {
    const user = userEvent.setup();
    const tasks = [row("open"), row("done", { completed: true })];
    taskState.tasks = tasks;
    useAppStore.setState({ tasks, selectedTask: tasks[0]!, dataSyncErrors: {} });
    render(<TaskManager />);
    await user.click(screen.getByRole("button", { name: "completed" }));
    await user.type(screen.getByRole("searchbox", { name: "Search tasks" }), "zzz");
    expect(screen.getByText("“Task open” is hidden by your filters.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reveal selected task" }));
    expect(screen.getByRole("heading", { name: "Task open" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search tasks" })).toHaveValue("zzz");
    expect(screen.getByRole("button", { name: "completed" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Hide again" }));
    expect(screen.queryByRole("heading", { name: "Task open" })).toBeNull();
  });
});
