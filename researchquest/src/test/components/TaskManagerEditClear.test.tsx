import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TaskManager } from "../../components/tasks/TaskManager";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";
import type { Task } from "../../types/database";
import { dateInputValue } from "../../utils/time";

const { checklistProbe } = vi.hoisted(() => ({ checklistProbe: vi.fn(async (_owner: string) => true) }));
vi.mock("../../lib/taskChecklistAvailability", () => ({ taskChecklistAvailable: checklistProbe }));
vi.mock("../../lib/supabase", async () => ({ supabase: (await import("../mocks/supabase")).mockSupabaseClient, isDemoMode: false }));

const { taskState, createTaskMock, saveMock } = vi.hoisted(() => ({
  taskState: { tasks: [] as Task[] },
  createTaskMock: vi.fn(async (input: Partial<Task>) => ({ id: "created-1", ...input })),
  saveMock: vi.fn(async (_task: Task, _updates: Partial<Task>) => "saved"),
}));

vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({
    tasks: taskState.tasks,
    loading: false,
    createTask: createTaskMock,
    updateTask: vi.fn(),
    saveTaskEdit: saveMock,
    completeTask: vi.fn(async () => true),
    deleteTask: vi.fn(async () => true),
    restoreTask: vi.fn(async () => null),
  }),
}));

function fakeTask(overrides?: Partial<Task>): Task {
  return {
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
    ...overrides,
  };
}

function resetApp(tasks: Task[]) {
  taskState.tasks = tasks;
  useAppStore.setState({
    tasks,
    tasksLoading: false,
    dataSyncErrors: { notes: null, papers: null, ideas: null, tasks: null, topics: null },
  } as never);
}

function submitDialogForm() {
  const form = document.querySelector("form");
  if (!form) throw new Error("dialog form not found");
  fireEvent.submit(form);
}

describe("TaskManager edit-clear", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    checklistProbe.mockResolvedValue(true);
    const projectRows = {
      data: [
        { id: "11111111-1111-4111-8111-111111111111", name: "Thesis chapter one" },
        { id: "22222222-2222-4222-8222-222222222222", name: "Thesis chapter two" },
      ],
      error: null,
    };
    const projectQuery: Record<string, unknown> = {
      then: (resolve: (value: typeof projectRows) => unknown) => Promise.resolve(projectRows).then(resolve),
    };
    for (const method of ["select", "eq", "order", "limit"]) projectQuery[method] = () => projectQuery;
    (mockSupabaseClient.from as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => projectQuery);
    mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    window.history.replaceState(null, "", "/tasks");
  });

  it("persists cleared description and due date as null on update", async () => {
    resetApp([fakeTask()]);
    render(<TaskManager />);

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(await screen.findByText("Edit Task")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Description (Optional)"), {
      target: { value: "" },
    });
    fireEvent.change(screen.getByLabelText("Due Date"), {
      target: { value: "" },
    });
    submitDialogForm();

    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(saveMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "task-1" }),
      expect.objectContaining({ description: null, due_date: null }),
    );
  });

  it.each(["2026-05-01T00:00:00+00:00", "2026-05-01T15:30:00+00:00"])("does not rewrite an unchanged deadline %s", async (due_date) => {
    resetApp([fakeTask({ due_date })]);
    render(<TaskManager />);

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const shownDate = due_date.includes("T00:00:00") ? "2026-05-01" : dateInputValue(due_date);
    expect(await screen.findByLabelText("Due Date")).toHaveValue(shownDate);
    submitDialogForm();

    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(saveMock.mock.calls[0]?.[1]).not.toHaveProperty("due_date");
  });

  it("sends a deliberately changed deadline", async () => {
    resetApp([fakeTask({ due_date: "2026-05-01T15:30:00+00:00" })]);
    render(<TaskManager />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(await screen.findByLabelText("Due Date"), { target: { value: "2026-05-03" } });
    submitDialogForm();
    expect(saveMock).toHaveBeenCalledWith(expect.objectContaining({ id: "task-1" }), expect.objectContaining({ due_date: "2026-05-03" }));
  });

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";

  it("assigns and clears the project by name from the task form", async () => {
    resetApp([fakeTask({ project_id: UUID_A })]);
    const { unmount } = render(<TaskManager />);

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const projectSelect = (await screen.findByLabelText("Project (Optional)")) as HTMLSelectElement;
    await screen.findByRole("option", { name: "Thesis chapter one" });
    expect(projectSelect.value).toBe(UUID_A);

    fireEvent.change(projectSelect, { target: { value: "" } });
    submitDialogForm();
    expect(saveMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "task-1" }),
      expect.objectContaining({ project_id: null }),
    );
    unmount();

    vi.clearAllMocks();
    resetApp([fakeTask()]);
    render(<TaskManager />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    await screen.findByRole("option", { name: "Thesis chapter two" });
    fireEvent.change(screen.getByLabelText("Project (Optional)"), {
      target: { value: UUID_B },
    });
    submitDialogForm();
    expect(saveMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "task-1" }),
      expect.objectContaining({ project_id: UUID_B }),
    );
  });

  it("keeps an unresolved legacy project visible and clears it without touching other fields", async () => {
    resetApp([fakeTask({ project_id: "proj-1" })]);
    render(<TaskManager />);

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const select = (await screen.findByLabelText("Project (Optional)")) as HTMLSelectElement;
    await screen.findByRole("option", { name: "Thesis chapter one" });
    expect(select.value).toBe("proj-1");
    expect(screen.getByRole("option", { name: "Unknown project (proj-1)" })).toBeInTheDocument();

    // A legacy value that is not a UUID cannot be saved as-is.
    submitDialogForm();
    expect(await screen.findByText("Invalid project ID.")).toBeInTheDocument();
    expect(select).toHaveAttribute("aria-invalid", "true");
    expect(select).toHaveAccessibleDescription("Invalid project ID.");
    expect(saveMock).not.toHaveBeenCalled();

    fireEvent.change(select, { target: { value: "" } });
    expect(select).not.toHaveAttribute("aria-invalid");
    submitDialogForm();
    expect(saveMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "task-1" }),
      expect.objectContaining({
        title: "Write report",
        description: "Draft v1",
        project_id: null,
      }),
    );
  });

  it("filters by project name and keeps similarly named projects independent", async () => {
    resetApp([
      fakeTask({ id: "t1", title: "First", project_id: UUID_A }),
      fakeTask({ id: "t2", title: "Second", project_id: UUID_B }),
      fakeTask({ id: "t3", title: "Loose" }),
    ]);
    render(<TaskManager />);
    const filter = screen.getByLabelText("Filter by project") as HTMLSelectElement;
    await screen.findByRole("option", { name: "Thesis chapter one" });
    expect(screen.queryByRole("option", { name: UUID_A })).toBeNull();

    fireEvent.change(filter, { target: { value: UUID_B } });
    expect(screen.getByText("Second")).toBeInTheDocument();
    expect(screen.queryByText("First")).toBeNull();
    expect(screen.queryByText("Loose")).toBeNull();
    fireEvent.change(filter, { target: { value: UUID_A } });
    expect(screen.getByText("First")).toBeInTheDocument();
    expect(screen.queryByText("Second")).toBeNull();
  });

  it("still edits a plain task without sending a checklist before the migration", async () => {
    checklistProbe.mockResolvedValue(false);
    resetApp([fakeTask()]);
    render(<TaskManager />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    await waitFor(() => expect(checklistProbe).toHaveBeenCalledWith("user-1"));
    expect(screen.queryByText("Subtasks", { selector: "legend" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "New title" } });
    submitDialogForm();
    expect(saveMock).toHaveBeenCalledWith(expect.objectContaining({ id: "task-1" }), expect.objectContaining({ title: "New title" }));
    expect(saveMock.mock.calls[0]?.[1]).not.toHaveProperty("subtasks");
  });

  it("saves a checklist edit against the task as it was opened", async () => {
    const original = fakeTask({ due_date: "2026-05-01T15:30:00+00:00", subtasks: [{ id: "step", title: "Old", done: false }] });
    resetApp([original]);
    render(<TaskManager />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(await screen.findByRole("textbox", { name: "Subtask 1 title" }), { target: { value: "My edit" } });
    act(() => useAppStore.setState({ tasks: [{ ...original, subtasks: [{ id: "step", title: "Theirs", done: true }] }] }));
    submitDialogForm();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(saveMock).toHaveBeenCalledWith(original, expect.objectContaining({
      subtasks: [{ id: "step", title: "My edit", done: false }],
    }));
    expect(saveMock.mock.calls[0]?.[1]).not.toHaveProperty("due_date");
  });

  it("keeps the edit in the dialog when the task was deleted elsewhere", async () => {
    resetApp([fakeTask()]);
    saveMock.mockResolvedValueOnce("missing");
    render(<TaskManager />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const title = await screen.findByLabelText("Title");
    fireEvent.change(title, { target: { value: "My unsaved edit" } });
    submitDialogForm();
    expect(await screen.findByText(/was deleted on another tab or device/)).toBeInTheDocument();
    expect(title).toHaveValue("My unsaved edit");
  });

  it("hides the project filter when no project ids are in use", () => {
    resetApp([fakeTask()]);
    const { unmount } = render(<TaskManager />);
    expect(screen.queryByLabelText("Filter by project")).toBeNull();
    unmount();

    resetApp([fakeTask({ project_id: UUID_A })]);
    render(<TaskManager />);
    expect(screen.getByLabelText("Filter by project")).toBeInTheDocument();
  });
});
