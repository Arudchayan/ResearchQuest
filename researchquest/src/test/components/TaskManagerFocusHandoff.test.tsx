import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TaskManager } from "../../components/tasks/TaskManager";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";
import type { Task } from "../../types/database";

vi.mock("../../lib/taskChecklistAvailability", () => ({ taskChecklistAvailable: vi.fn(async () => false) }));
vi.mock("../../lib/supabase", async () => ({ supabase: (await import("../mocks/supabase")).mockSupabaseClient, isDemoMode: false }));

vi.mock("../../hooks/useTasks", async () => {
  const { useAppStore } = await import("../../store/appStore");
  const write = (change: (tasks: Task[]) => Task[]) => {
    useAppStore.getState().setTasks(change(useAppStore.getState().tasks));
    return Promise.resolve(true);
  };
  return {
    useTasks: () => ({
      tasks: useAppStore((state) => state.tasks),
      loading: false,
      createTask: vi.fn(),
      updateTask: vi.fn(),
      saveChecklistEdit: vi.fn(),
      completeTask: (id: string) => write((all) => all.map((t) => t.id === id ? { ...t, completed: !t.completed } : t)),
      deleteTask: (id: string) => write((all) => all.filter((t) => t.id !== id)),
      restoreTask: vi.fn(),
    }),
  };
});

const row = (id: string) => ({
  id, user_id: "user-1", title: `Item ${id}`, priority: "medium", due_date: `2026-05-0${id}`, completed: false,
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
}) as Task;

const control = (title: string, name: string) =>
  within(screen.getByRole("heading", { name: title }).closest<HTMLElement>("[data-task-id]")!).getByRole("button", { name });

describe("TaskManager focus after a task leaves the list", () => {
  beforeEach(() => {
    mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    useAppStore.setState({
      tasks: [row("1"), row("2"), row("3")],
      dataSyncErrors: { notes: null, papers: null, ideas: null, tasks: null, topics: null },
    } as never);
    window.history.replaceState(null, "", "/tasks?filter=pending");
  });

  it.each(["Mark task as complete", "Delete task"])("moves along the list on %s, then to the empty heading", async (name) => {
    const user = userEvent.setup();
    render(<TaskManager />);
    control("Item 2", name).focus();

    await user.keyboard("{Enter}");
    expect(control("Item 3", name)).toHaveFocus();
    // The last row has no successor, so the previous one takes over.
    await user.keyboard("{Enter}");
    expect(control("Item 1", name)).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByText("No tasks match your filters")).toHaveFocus();
  });

  it("leaves focus alone when the list changes for another reason", () => {
    render(<TaskManager />);
    const search = screen.getByRole("searchbox", { name: "Search tasks" });
    search.focus();
    fireEvent.change(search, { target: { value: "Item 1" } });
    expect(search).toHaveFocus();
  });
});
