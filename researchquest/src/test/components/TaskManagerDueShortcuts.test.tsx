import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TaskManager } from "../../components/tasks/TaskManager";
import { nextWorkday } from "../../components/tasks/taskDates";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";
import type { Task } from "../../types/database";

vi.mock("../../lib/taskChecklistAvailability", () => ({ taskChecklistAvailable: vi.fn(async () => false) }));
vi.mock("../../lib/supabase", async () => ({ supabase: (await import("../mocks/supabase")).mockSupabaseClient, isDemoMode: false }));

const { updateTaskMock, existing } = vi.hoisted(() => ({
  updateTaskMock: vi.fn(async (_id: string, _updates: Partial<Task>) => true),
  existing: {
    id: "task-1", user_id: "user-1", title: "Write report", priority: "medium", due_date: "2026-05-15",
    completed: false, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  },
}));

vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({
    tasks: [existing], loading: false, createTask: vi.fn(), updateTask: updateTaskMock,
    saveChecklistEdit: vi.fn(), completeTask: vi.fn(), deleteTask: vi.fn(), restoreTask: vi.fn(),
  }),
}));

describe("TaskManager due date shortcuts", () => {
  beforeEach(() => {
    // Friday 15 May 2026.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 4, 15, 22) });
    mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    useAppStore.setState({ dataSyncErrors: { notes: null, papers: null, ideas: null, tasks: null, topics: null } } as never);
    window.history.replaceState(null, "", "/tasks");
  });
  afterEach(() => vi.useRealTimers());

  it("sets calendar days from Friday and saves a removed due date as null", async () => {
    render(<TaskManager />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const due = await screen.findByLabelText("Due Date");
    const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

    press("Tomorrow");
    expect(due).toHaveValue("2026-05-16");
    press("Next workday");
    expect(due).toHaveValue("2026-05-18");
    press("Today");
    expect(due).toHaveValue("2026-05-15");
    press("No due date");
    expect(due).toHaveValue("");

    fireEvent.submit(document.querySelector("form")!);
    await vi.waitFor(() => expect(updateTaskMock).toHaveBeenCalled());
    expect(updateTaskMock.mock.calls[0]![1]).toMatchObject({ due_date: null });
  });

  it.each([[14, "2026-05-15"], [15, "2026-05-18"], [16, "2026-05-18"], [17, "2026-05-18"]])(
    "takes the next workday after May %i", (day, expected) => {
      expect(nextWorkday(new Date(2026, 4, day))).toBe(expected);
    });
});
