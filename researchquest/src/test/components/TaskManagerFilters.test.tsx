import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TaskManager } from "../../components/tasks/TaskManager";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";
import type { Task } from "../../types/database";

vi.mock("../../lib/taskChecklistAvailability", () => ({ taskChecklistAvailable: vi.fn(async () => false) }));
vi.mock("../../lib/supabase", async () => ({ supabase: (await import("../mocks/supabase")).mockSupabaseClient, isDemoMode: false }));

const { taskState, downloads, toastSuccess } = vi.hoisted(() => ({
  taskState: { tasks: [] as Task[] },
  downloads: vi.fn((_content: string, _filename: string, _type: string) => {}),
  toastSuccess: vi.fn(),
}));

vi.mock("../../utils/export", async (original) => ({ ...(await original<object>()), downloadFile: downloads }));
vi.mock("sonner", () => ({ toast: { success: toastSuccess, error: vi.fn() } }));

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
  // The view is remembered per account; each case starts from the default.
  localStorage.clear();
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

describe("TaskManager completion scope", () => {
  const A = "11111111-1111-4111-8111-111111111111";
  const B = "22222222-2222-4222-8222-222222222222";

  it("labels overall totals and follows the project filter with its own", () => {
    mount([
      row("a1", { project_id: A, completed: true }),
      row("a2", { project_id: A, completed: true }),
      row("b1", { project_id: B }),
      row("b2", { project_id: B, completed: true }),
      row("b3", { project_id: B }),
    ]);
    expect(screen.getByText("Overall: 3 of 5 tasks completed")).toBeInTheDocument();
    expect(screen.queryByText(/Shown by filters/)).toBeNull();
    const project = screen.getByLabelText("Filter by project");
    fireEvent.change(project, { target: { value: A } });
    expect(screen.getByText("Shown by filters: 2 of 2 tasks completed")).toBeInTheDocument();
    fireEvent.change(project, { target: { value: B } });
    expect(screen.getByText("Shown by filters: 1 of 3 tasks completed")).toBeInTheDocument();
    expect(screen.getByText("Overall: 3 of 5 tasks completed")).toBeInTheDocument();
  });
});

describe("TaskManager export scope", () => {

  it.each([
    ["Shown tasks (4)", 4, "shown", "Exported 4 shown tasks as JSON"],
    ["All tasks (12)", 12, "all", "Exported 12 tasks (all) as JSON"],
  ])("downloads exactly %s and names it", async (choice, count, scope, message) => {
    const user = userEvent.setup();
    mount(Array.from({ length: 12 }, (_, i) => row(`${i}`, { priority: i < 4 ? "high" : "low" })));
    press("high");
    await user.click(screen.getByRole("button", { name: "Export" }));
    expect(screen.getByRole("menuitemradio", { name: "All tasks (12)" })).toBeInTheDocument();
    await user.click(screen.getByRole("menuitemradio", { name: choice }));
    await user.click(screen.getByRole("menuitem", { name: "JSON (.json)" }));

    const [content, filename] = downloads.mock.calls[0]!;
    expect(JSON.parse(content)).toHaveLength(count);
    expect(filename).toContain(`research-tasks-${scope}-`);
    expect(toastSuccess).toHaveBeenCalledWith(message);
  });
});

describe("TaskManager clear filters", () => {
  it("restores the whole list from a no-results state and focuses search", () => {
    mount(mixed);
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    press("completed");
    fireEvent.change(screen.getByLabelText("Filter by category"), { target: { value: "Writing" } });
    fireEvent.change(screen.getByRole("searchbox", { name: "Search tasks" }), { target: { value: "zzz" } });
    expect(titles()).toEqual([]);

    press("Clear filters");

    expect(titles()).toEqual(["Task done", "Task h", "Task l", "Task m"]);
    expect(screen.getByRole("searchbox", { name: "Search tasks" })).toHaveFocus();
    expect(screen.getByRole("searchbox", { name: "Search tasks" })).toHaveValue("");
    expect(screen.getByLabelText("Filter by category")).toHaveValue("all");
    expect(window.location.search).toBe("");
  });
});

describe("TaskManager grouping", () => {
  const sections = () => screen.queryAllByRole("region").map((section) =>
    `${section.getAttribute("aria-label")}: ${within(section).getAllByRole("heading", { level: 3 }).map((h) => h.textContent).sort().join(", ")}`);

  it("sections the visible tasks by category and by deadline period", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 4, 15, 12) });
    mount([
      row("write", { category: "Writing", due_date: "2026-05-15" }),
      row("read", { category: "Reading", due_date: "2026-05-20" }),
      row("loose", { due_date: null }),
      row("late", { due_date: "2026-05-14" }),
    ]);
    const group = screen.getByLabelText("Group by");

    fireEvent.change(group, { target: { value: "category" } });
    expect(sections()).toEqual(["Reading: Task read", "Writing: Task write", "Unassigned: Task late, Task loose"]);

    fireEvent.change(group, { target: { value: "deadline" } });
    expect(sections()).toEqual(["Overdue: Task late", "Today: Task write", "Upcoming: Task read", "No due date: Task loose"]);

    fireEvent.change(group, { target: { value: "none" } });
    expect(sections()).toEqual([]);
    expect(titles()).toHaveLength(4);
    vi.useRealTimers();
  });
});
