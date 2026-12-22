import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TaskManager } from "../../components/tasks/TaskManager";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";
import type { Task } from "../../types/database";
import { toast } from "sonner";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("../../lib/taskChecklistAvailability", () => ({ taskChecklistAvailable: vi.fn(async () => true) }));
vi.mock("../../lib/supabase", async () => ({ supabase: (await import("../mocks/supabase")).mockSupabaseClient, isDemoMode: false }));

const { createTaskMock, updateTaskMock, done } = vi.hoisted(() => ({
  createTaskMock: vi.fn(async (input: Partial<Task>) => ({ ...input, id: "created-1" })),
  updateTaskMock: vi.fn(async () => true),
  done: {
    id: "task-1", user_id: "user-1", title: "Weekly review", description: "Check the queue", priority: "high",
    category: "Writing", due_date: "2026-05-01", completed: true, source_idea_id: "idea-1",
    subtasks: [{ id: "s1", title: "Read", done: true }],
    created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  },
}));

vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({
    tasks: [done], loading: false, createTask: createTaskMock, updateTask: updateTaskMock,
    saveChecklistEdit: vi.fn(), completeTask: vi.fn(), deleteTask: vi.fn(), restoreTask: vi.fn(),
  }),
}));

async function openCopy() {
  const user = userEvent.setup();
  render(<TaskManager />);
  await user.click(screen.getByRole("button", { name: "More actions: Weekly review" }));
  await user.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
  await screen.findByRole("dialog", { name: "Duplicate Task" });
  return user;
}

describe("TaskManager copy task link", () => {
  beforeEach(() => {
    mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  });

  it("copies a link holding only the task id and announces it", async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, "writeText");
    render(<TaskManager />);
    await user.click(screen.getByRole("button", { name: "More actions: Weekly review" }));
    await user.click(await screen.findByRole("menuitem", { name: "Copy task link" }));
    expect(write).toHaveBeenCalledWith(`${window.location.origin}/tasks/task-1`);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Task link copied"));
  });
});

describe("TaskManager duplicate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    useAppStore.setState({ dataSyncErrors: { notes: null, papers: null, ideas: null, tasks: null, topics: null } } as never);
    window.history.replaceState(null, "", "/tasks");
  });

  it("writes nothing when cancelled", async () => {
    const user = await openCopy();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(createTaskMock).not.toHaveBeenCalled();
    expect(updateTaskMock).not.toHaveBeenCalled();
  });

  it("creates one incomplete, undated task without the source's identity or progress", async () => {
    const user = await openCopy();
    expect(screen.getByLabelText("Due Date")).toHaveValue("");
    await screen.findByDisplayValue("Read");
    await user.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(createTaskMock).toHaveBeenCalledTimes(1);
    expect(createTaskMock.mock.calls[0]![0]).toEqual({
      title: "Weekly review",
      description: "Check the queue",
      priority: "high",
      category: "Writing",
      subtasks: [{ id: "s1", title: "Read", done: false }],
    });
  });
});
