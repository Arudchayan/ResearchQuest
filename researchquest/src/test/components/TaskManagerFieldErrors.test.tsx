import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TaskManager } from "../../components/tasks/TaskManager";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";
import type { Task } from "../../types/database";

vi.mock("../../lib/taskChecklistAvailability", () => ({ taskChecklistAvailable: vi.fn(async () => false) }));
vi.mock("../../lib/supabase", async () => ({ supabase: (await import("../mocks/supabase")).mockSupabaseClient, isDemoMode: false }));

const { createTaskMock } = vi.hoisted(() => ({
  createTaskMock: vi.fn(async (input: Partial<Task>) => ({ id: "created-1", ...input })),
}));

vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({
    tasks: [],
    loading: false,
    createTask: createTaskMock,
    updateTask: vi.fn(async () => true),
    saveChecklistEdit: vi.fn(async () => "saved"),
    completeTask: vi.fn(async () => true),
    deleteTask: vi.fn(async () => true),
    restoreTask: vi.fn(async () => null),
  }),
}));

function submitDialogForm() {
  const form = document.querySelector("form");
  if (!form) throw new Error("dialog form not found");
  fireEvent.submit(form);
}

describe("TaskManager field-level errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    useAppStore.setState({
      tasks: [],
      tasksLoading: false,
      dataSyncErrors: { notes: null, papers: null, ideas: null, tasks: null, topics: null },
    } as never);
    window.history.replaceState(null, "", "/tasks");
  });

  async function openNewTask() {
    fireEvent.click(screen.getAllByRole("button", { name: "New Task" })[0]!);
    return screen.findByLabelText("Title");
  }

  it("ties an overlong title to the title input and clears it on correction", async () => {
    render(<TaskManager />);
    const title = await openNewTask();
    fireEvent.change(title, { target: { value: "x".repeat(256) } });
    submitDialogForm();

    const error = await screen.findByText(/Title must be 255 characters or fewer/);
    expect(error).toHaveAttribute("role", "alert");
    expect(title).toHaveAttribute("aria-invalid", "true");
    expect(title).toHaveAccessibleDescription(error.textContent ?? "");
    expect(title).toHaveFocus();
    expect(createTaskMock).not.toHaveBeenCalled();

    fireEvent.change(title, { target: { value: "Short title" } });
    expect(screen.queryByText(/Title must be 255 characters/)).toBeNull();
    expect(title).not.toHaveAttribute("aria-invalid");
  });

  it("ties an overlong description and an invalid project to their own fields", async () => {
    render(<TaskManager />);
    const title = await openNewTask();
    fireEvent.change(title, { target: { value: "Valid" } });
    const description = screen.getByLabelText("Description (Optional)");
    const project = screen.getByLabelText("Project ID (Optional)");
    fireEvent.change(description, { target: { value: "d".repeat(1001) } });
    fireEvent.change(project, { target: { value: "not-a-uuid" } });
    submitDialogForm();

    expect(await screen.findByText(/Description must be 1000 characters or fewer/)).toBeInTheDocument();
    expect(description).toHaveAttribute("aria-invalid", "true");
    expect(project).toHaveAttribute("aria-invalid", "true");
    expect(project).toHaveAccessibleDescription("Project ID must be a valid UUID.");
    expect(title).not.toHaveAttribute("aria-invalid");
    expect(description).toHaveFocus();

    fireEvent.change(project, { target: { value: "" } });
    expect(project).not.toHaveAttribute("aria-invalid");
    expect(description).toHaveAttribute("aria-invalid", "true");

    fireEvent.change(description, { target: { value: "short" } });
    submitDialogForm();
    await waitFor(() => expect(createTaskMock).toHaveBeenCalledTimes(1));
  });
});
