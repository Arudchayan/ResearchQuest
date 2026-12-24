import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TaskManager } from "../../components/tasks/TaskManager";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";
import type { Task } from "../../types/database";

vi.mock("../../lib/taskChecklistAvailability", () => ({ taskChecklistAvailable: vi.fn(async () => false) }));
vi.mock("../../lib/supabase", async () => ({ supabase: (await import("../mocks/supabase")).mockSupabaseClient, isDemoMode: false }));

const { taskState, createTaskMock, updateTaskMock } = vi.hoisted(() => ({
  taskState: { tasks: [] as Task[] },
  createTaskMock: vi.fn(async (input: Partial<Task>) => ({ id: "created-1", ...input })),
  updateTaskMock: vi.fn(async (_id: string, _updates: Partial<Task>) => true),
}));

vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({
    tasks: taskState.tasks,
    loading: false,
    createTask: createTaskMock,
    updateTask: updateTaskMock,
    saveChecklistEdit: vi.fn(async () => "saved"),
    completeTask: vi.fn(async () => true),
    deleteTask: vi.fn(async () => true),
    restoreTask: vi.fn(async () => null),
  }),
}));

const existing = {
  id: "task-1",
  user_id: "user-1",
  title: "Write report",
  description: "Draft v1",
  priority: "medium",
  due_date: "2026-05-01",
  completed: false,
  category: "Research",
  project_id: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
} as Task;

describe("TaskManager stored Learning Atlas draft", { timeout: 20_000 }, () => {
  const KEY = "rq_learning_handoff_draft_user-1";
  const stored = JSON.stringify({ title: "Lesson draft", description: "From Learning Platform", lessonUrl: null });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem(KEY, stored);
    taskState.tasks = [existing];
    useAppStore.setState({
      tasks: [existing],
      tasksLoading: false,
      dataSyncErrors: { notes: null, papers: null, ideas: null, tasks: null, topics: null },
    } as never);
    mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    window.history.replaceState(null, "", "/tasks");
  });

  // The resume notice proves the signed-in workspace (and so its draft) is loaded.
  // The first render loads several modules, which can outlast the default second on a busy machine.
  const ready = () => screen.findByRole("button", { name: "Resume" }, { timeout: 10_000 });
  const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  it("survives closing an unrelated editor or new-task composer", async () => {
    const user = userEvent.setup();
    render(<TaskManager />);
    await ready();

    await user.click(screen.getByRole("button", { name: "Edit" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await closed();
    expect(localStorage.getItem(KEY)).toBe(stored);

    await user.click(screen.getAllByRole("button", { name: "New Task" })[0]!);
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await closed();
    expect(localStorage.getItem(KEY)).toBe(stored);
  });

  it("survives saving an unrelated new task", async () => {
    const user = userEvent.setup();
    render(<TaskManager />);
    await ready();
    await user.click(screen.getAllByRole("button", { name: "New Task" })[0]!);
    fireEvent.change(await screen.findByLabelText("Title"), { target: { value: "Something else" } });
    await user.click(screen.getByRole("button", { name: "Create" }));
    await closed();
    expect(createTaskMock).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(KEY)).toBe(stored);
  });

  it.each(["Cancel", "Create"])("is cleared by %s on the lesson draft itself", async (action) => {
    const user = userEvent.setup();
    render(<TaskManager />);
    await user.click(await ready());
    await user.click(await screen.findByRole("button", { name: action }));
    await closed();
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});
