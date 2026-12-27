import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TaskManager } from "../../components/tasks/TaskManager";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";
import type { Task } from "../../types/database";

vi.mock("../../lib/taskChecklistAvailability", () => ({ taskChecklistAvailable: vi.fn(async () => false) }));
vi.mock("../../lib/supabase", async () => ({ supabase: (await import("../mocks/supabase")).mockSupabaseClient, isDemoMode: false }));

const { taskState, saveMock } = vi.hoisted(() => ({
  taskState: { tasks: [] as Task[] },
  saveMock: vi.fn<(task: Task, updates: Partial<Task>) => Promise<string>>(),
}));

vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({
    tasks: taskState.tasks,
    loading: false,
    createTask: vi.fn(),
    updateTask: vi.fn(),
    saveTaskEdit: saveMock,
    completeTask: vi.fn(),
    deleteTask: vi.fn(),
    restoreTask: vi.fn(),
  }),
}));

const task = {
  id: "task-1",
  user_id: "user-1",
  title: "Write report",
  priority: "medium",
  completed: false,
  category: "Research",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
} as Task;

describe("task edit submission guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    taskState.tasks = [task];
    useAppStore.setState({
      tasks: [task],
      tasksLoading: false,
      dataSyncErrors: { notes: null, papers: null, ideas: null, tasks: null, topics: null },
    } as never);
    mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    window.history.replaceState(null, "", "/tasks");
  });

  it("writes once for two rapid submits and recovers after a failure", async () => {
    let finish: (status: string) => void = () => undefined;
    saveMock.mockImplementationOnce(() => new Promise<string>((resolve) => { finish = resolve; }));
    render(<TaskManager />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    await screen.findByRole("dialog", { name: "Edit Task" });
    const form = document.querySelector("form")!;

    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("button", { name: "Working…" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Working…" })).toBeDisabled();

    finish("failed");
    expect(await screen.findByText("Task was not saved. Check the fields and try again.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Update" })).toBeEnabled());

    saveMock.mockResolvedValueOnce("saved");
    fireEvent.submit(form);
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(2));
  });
});
