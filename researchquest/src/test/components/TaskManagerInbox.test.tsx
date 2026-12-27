import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TaskManager } from "../../components/tasks/TaskManager";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";
import type { Task } from "../../types/database";

vi.mock("../../lib/taskChecklistAvailability", () => ({ taskChecklistAvailable: vi.fn(async () => false) }));
vi.mock("../../lib/supabase", async () => ({ supabase: (await import("../mocks/supabase")).mockSupabaseClient, isDemoMode: false }));

const { taskState, createTaskMock, updateTaskMock, saveMock } = vi.hoisted(() => ({
  taskState: { tasks: [] as Task[] },
  createTaskMock: vi.fn(async (input: Partial<Task>) => ({ id: "created-1", ...input })),
  updateTaskMock: vi.fn(async (_id: string, _updates: Partial<Task>) => true),
  saveMock: vi.fn(async (_task: Task, _updates: Partial<Task>) => "saved"),
}));

vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({
    tasks: taskState.tasks,
    loading: false,
    createTask: createTaskMock,
    updateTask: updateTaskMock,
    saveTaskEdit: saveMock,
    completeTask: vi.fn(async () => true),
    deleteTask: vi.fn(async () => true),
    restoreTask: vi.fn(async () => null),
  }),
}));

function row(overrides: Partial<Task>): Task {
  return {
    id: "t",
    user_id: "user-1",
    title: "Task",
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

function setTasks(tasks: Task[]) {
  taskState.tasks = tasks;
  useAppStore.setState({
    tasks,
    tasksLoading: false,
    dataSyncErrors: { notes: null, papers: null, ideas: null, tasks: null, topics: null },
  } as never);
}

describe("TaskManager inbox", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    window.history.replaceState(null, "", "/tasks");
  });

  it("captures a task without a category instead of defaulting to Research", async () => {
    setTasks([]);
    render(<TaskManager />);
    fireEvent.click(screen.getAllByRole("button", { name: "New Task" })[0]!);
    const category = (await screen.findByLabelText("Category")) as HTMLSelectElement;
    expect(category.value).toBe("");
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Quick thought" } });
    fireEvent.submit(document.querySelector("form")!);
    await waitFor(() => expect(createTaskMock).toHaveBeenCalledTimes(1));
    expect(createTaskMock.mock.calls[0]![0]).not.toHaveProperty("category");
  });

  it("lists uncategorized tasks in Inbox and assigns a category without touching the description", async () => {
    setTasks([
      row({ id: "a", title: "Loose", description: "Original description" }),
      row({ id: "b", title: "Filed", category: "Research" }),
    ]);
    render(<TaskManager />);
    const filter = screen.getByLabelText("Filter by category");
    expect(within(filter).getByRole("option", { name: "Inbox" })).toBeInTheDocument();
    fireEvent.change(filter, { target: { value: "inbox" } });
    expect(screen.getByText("Loose")).toBeInTheDocument();
    expect(screen.queryByText("Filed")).toBeNull();

    fireEvent.change(screen.getByLabelText("Assign category for Loose"), { target: { value: "Writing" } });
    expect(updateTaskMock).toHaveBeenCalledTimes(1);
    expect(updateTaskMock).toHaveBeenCalledWith("a", { category: "Writing" });
  });

  it("drops an assigned task from Inbox on the next render", () => {
    setTasks([row({ id: "a", title: "Loose", description: "Original description", category: "Writing" })]);
    render(<TaskManager />);
    fireEvent.change(screen.getByLabelText("Filter by category"), { target: { value: "inbox" } });
    expect(screen.queryByText("Loose")).toBeNull();
    fireEvent.change(screen.getByLabelText("Filter by category"), { target: { value: "Writing" } });
    expect(screen.getByText("Original description")).toBeInTheDocument();
  });

  it("keeps an uncategorized task unassigned when edited and saved", async () => {
    setTasks([row({ id: "a", title: "Loose" })]);
    render(<TaskManager />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(((await screen.findByLabelText("Category")) as HTMLSelectElement).value).toBe("");
    fireEvent.submit(document.querySelector("form")!);
    await waitFor(() => expect(saveMock).toHaveBeenCalled());
    expect(saveMock.mock.calls[0]![1]).toMatchObject({ category: null });
  });
});
