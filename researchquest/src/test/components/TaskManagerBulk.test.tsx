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

  it("drops a task from the selection as soon as a filter hides it", async () => {
    const user = userEvent.setup();
    mount([row("a", { priority: "low" }), row("b")]);
    await user.click(screen.getByRole("button", { name: "Select tasks" }));
    await user.click(screen.getByRole("button", { name: "Select all 2 listed" }));
    await user.click(screen.getByRole("button", { name: "low" }));
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "low" }));
    expect(screen.getByRole("checkbox", { name: "Select task: Task b" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Select task: Task a" })).toBeChecked();
  });
});

describe("TaskManager long and filtered lists", () => {
  it("lists one page, adds the next on request and moves focus to its first task", async () => {
    const user = userEvent.setup();
    mount(Array.from({ length: 130 }, (_, i) => row(String(i).padStart(3, "0"))));
    expect(document.querySelectorAll("[data-task-id]")).toHaveLength(100);
    expect(screen.getByText("Showing 100 of 130 tasks")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show 30 more" }));
    expect(document.querySelectorAll("[data-task-id]")).toHaveLength(130);
    expect(document.activeElement?.closest("[data-task-id]")).toHaveAttribute("data-task-id", "100");
  });

  it("shows an opened task beyond the first page without listing everything before it", () => {
    const tasks = Array.from({ length: 300 }, (_, i) => row(String(i).padStart(3, "0")));
    taskState.tasks = tasks;
    useAppStore.setState({ tasks, selectedTask: tasks[250]!, dataSyncErrors: {} });
    render(<TaskManager />);
    expect(screen.getByRole("heading", { name: "Task 250" })).toBeInTheDocument();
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
