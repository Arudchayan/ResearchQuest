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

describe("TaskManager draft guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    taskState.tasks = [existing];
    useAppStore.setState({
      tasks: [existing],
      tasksLoading: false,
      dataSyncErrors: { notes: null, papers: null, ideas: null, tasks: null, topics: null },
    } as never);
    mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    window.history.replaceState(null, "", "/tasks");
  });

  it("closes an untouched editor without asking", async () => {
    const user = userEvent.setup();
    render(<TaskManager />);
    await user.click(screen.getByRole("button", { name: "Edit" }));
    expect(await screen.findByRole("dialog", { name: "Edit Task" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(updateTaskMock).not.toHaveBeenCalled();
  });

  it("closes an untouched new-task composer without asking", async () => {
    const user = userEvent.setup();
    render(<TaskManager />);
    await user.click(screen.getAllByRole("button", { name: "New Task" })[0]!);
    expect(await screen.findByRole("dialog", { name: "New Task" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("offers Keep editing for a dirty draft and preserves the typed text", async () => {
    const user = userEvent.setup();
    render(<TaskManager />);
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const description = await screen.findByLabelText("Description (Optional)");
    await user.type(description, " plus edits");
    await user.keyboard("{Escape}");

    expect(await screen.findByRole("alertdialog", { name: "Discard changes?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.getByRole("dialog", { name: "Edit Task" })).toBeInTheDocument();
    expect(screen.getByLabelText("Description (Optional)")).toHaveValue("Draft v1 plus edits");
    expect(updateTaskMock).not.toHaveBeenCalled();
  });

  it("discards a dirty draft only after confirmation and writes nothing", async () => {
    const user = userEvent.setup();
    render(<TaskManager />);
    await user.click(screen.getAllByRole("button", { name: "New Task" })[0]!);
    fireEvent.change(await screen.findByLabelText("Title"), { target: { value: "Half-typed" } });
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(await screen.findByRole("button", { name: "Discard changes" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(createTaskMock).not.toHaveBeenCalled();
    expect(updateTaskMock).not.toHaveBeenCalled();

    // The composer reopens empty.
    await user.click(screen.getAllByRole("button", { name: "New Task" })[0]!);
    expect(await screen.findByLabelText("Title")).toHaveValue("");
  });
});
