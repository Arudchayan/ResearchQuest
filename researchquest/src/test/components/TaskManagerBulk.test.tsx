import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TaskManager } from "../../components/tasks/TaskManager";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";
import type { Task } from "../../types/database";

vi.mock("../../lib/taskChecklistAvailability", () => ({ taskChecklistAvailable: vi.fn(async () => false) }));
vi.mock("../../lib/supabase", async () => ({ supabase: (await import("../mocks/supabase")).mockSupabaseClient, isDemoMode: false }));

const { taskState, updateTask, toastSuccess } = vi.hoisted(() => ({
  taskState: { tasks: [] as Task[] },
  updateTask: vi.fn(async (_id: string, _patch: object) => true),
  toastSuccess: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: toastSuccess, error: vi.fn() } }));
vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({
    tasks: taskState.tasks, loading: false, updateTask,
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
  updateTask.mockReset().mockResolvedValue(true);
  toastSuccess.mockClear();
  window.history.replaceState(null, "", "/tasks");
  mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
});

const select = (user: ReturnType<typeof userEvent.setup>, id: string) =>
  user.click(screen.getByRole("checkbox", { name: `Select task: Task ${id}` }));

async function chooseHigh(user: ReturnType<typeof userEvent.setup>) {
  await user.selectOptions(screen.getByLabelText("New priority"), "high");
  await user.click(screen.getByRole("button", { name: "Review change" }));
}

describe("TaskManager bulk edit", () => {
  it("changes exactly the selected tasks after a preview, names a rejected one, and undoes the rest", async () => {
    const user = userEvent.setup();
    const tasks = Array.from({ length: 8 }, (_, i) => row(`${i}`));
    mount(tasks);
    updateTask.mockImplementation(async (id) => id !== "4");
    await user.click(screen.getByRole("button", { name: "Select tasks" }));
    for (const id of ["1", "4", "6"]) await select(user, id);
    await chooseHigh(user);
    const dialog = screen.getByRole("alertdialog", { name: "Change priority on 3 tasks?" });
    expect(dialog).toHaveTextContent("“Task 1”, “Task 4”, “Task 6”");
    expect(updateTask).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Apply change" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("2 tasks updated. Not saved: “Task 4”.");
    expect(updateTask.mock.calls).toEqual([["1", { priority: "high" }], ["4", { priority: "high" }], ["6", { priority: "high" }]]);
    expect(screen.getByRole("checkbox", { name: "Select task: Task 4" })).toBeChecked();
    expect(screen.getByText("1 selected")).toBeInTheDocument();

    // Undo restores only what was saved and still holds the applied value.
    useAppStore.setState({ tasks: tasks.map((t) => t.id === "1" ? { ...t, priority: "high" } : t.id === "6" ? { ...t, priority: "low" } : t) });
    updateTask.mockClear().mockResolvedValue(true);
    toastSuccess.mock.calls[0]![1].action.onClick();
    await waitFor(() => expect(updateTask.mock.calls).toEqual([["1", { priority: "medium" }]]));
  });

  it("leaves selection mode on Escape, but not while the preview is open", async () => {
    const user = userEvent.setup();
    mount([row("a")]);
    await user.click(screen.getByRole("button", { name: "Select tasks" }));
    await select(user, "a");
    await chooseHigh(user);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    screen.getByRole("checkbox", { name: "Select task: Task a" }).focus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByRole("button", { name: "Select tasks" })).toHaveFocus();
    expect(updateTask).not.toHaveBeenCalled();
  });

  it("drops a task from the selection as soon as a filter hides it", async () => {
    const user = userEvent.setup();
    mount([row("a", { priority: "low" }), row("b")]);
    await user.click(screen.getByRole("button", { name: "Select tasks" }));
    await user.click(screen.getByRole("button", { name: "Select all 2 shown" }));
    await user.click(screen.getByRole("button", { name: "low" }));
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "low" }));
    expect(screen.getByRole("checkbox", { name: "Select task: Task b" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Select task: Task a" })).toBeChecked();
  });
});
