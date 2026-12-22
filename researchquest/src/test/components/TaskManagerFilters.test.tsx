import { fireEvent, render, screen } from "@testing-library/react";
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

function row(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    user_id: "user-1",
    title: `Task ${id}`,
    description: null,
    priority: "medium",
    due_date: null,
    completed: false,
    category: null,
    project_id: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  } as Task;
}

function mount(tasks: Task[]) {
  taskState.tasks = tasks;
  useAppStore.setState({
    tasks,
    tasksLoading: false,
    dataSyncErrors: { notes: null, papers: null, ideas: null, tasks: null, topics: null },
  } as never);
  render(<TaskManager />);
}

const titles = () => screen.queryAllByRole("heading", { name: /^Task (?!Manager)/ }).map((h) => h.textContent).sort();
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.clearAllMocks();
  mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  window.history.replaceState(null, "", "/tasks");
});

const mixed = [
  row("h", { priority: "high" }),
  row("m", { priority: "medium" }),
  row("l", { priority: "low" }),
  row("done", { priority: "high", completed: true }),
];

describe("TaskManager priority filter", () => {
  it("shows several chosen priorities and combines them with the status filter", () => {
    mount(mixed);
    press("high");
    press("medium");
    expect(titles()).toEqual(["Task done", "Task h", "Task m"]);
    press("pending");
    expect(titles()).toEqual(["Task h", "Task m"]);
    press("high");
    press("medium");
    expect(titles()).toEqual(["Task h", "Task l", "Task m"]);
  });
});
