import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TaskManager } from "../../components/tasks/TaskManager";
import { useAppStore } from "../../store/appStore";
import { mockSupabaseClient } from "../mocks/supabase";
import type { Task } from "../../types/database";

vi.mock("../../lib/taskChecklistAvailability", () => ({ taskChecklistAvailable: vi.fn(async () => false) }));
vi.mock("../../lib/supabase", async () => ({ supabase: (await import("../mocks/supabase")).mockSupabaseClient, isDemoMode: false }));

const { createTaskMock } = vi.hoisted(() => ({ createTaskMock: vi.fn() }));

vi.mock("../../hooks/useTasks", () => ({
  useTasks: () => ({
    tasks: [], loading: false, createTask: createTaskMock, updateTask: vi.fn(),
    saveChecklistEdit: vi.fn(), completeTask: vi.fn(), deleteTask: vi.fn(), restoreTask: vi.fn(),
  }),
}));

describe("TaskManager save and add another", () => {
  beforeEach(() => {
    createTaskMock.mockReset();
    mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    useAppStore.setState({ dataSyncErrors: { notes: null, papers: null, ideas: null, tasks: null, topics: null } } as never);
    window.history.replaceState(null, "", "/tasks");
  });

  it("retains a failed draft, then saves two tasks once each without reopening", async () => {
    createTaskMock.mockResolvedValueOnce(null).mockResolvedValue({ id: "created" });
    render(<TaskManager />);
    fireEvent.click(screen.getAllByRole("button", { name: "New Task" })[0]!);
    const title = await screen.findByLabelText("Title");
    const save = () => fireEvent.click(screen.getByRole("button", { name: "Save and add another" }));
    fireEvent.change(title, { target: { value: "First" } });
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "Writing" } });

    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("Task was not saved");
    expect(title).toHaveValue("First");

    save();
    await waitFor(() => expect(title).toHaveValue(""));
    expect(screen.getByText("Saved “First”. Add the next task.")).toBeInTheDocument();
    expect(title).toHaveFocus();
    expect(screen.getByLabelText("Category")).toHaveValue("Writing");

    fireEvent.change(title, { target: { value: "Second" } });
    save();
    await waitFor(() => expect(title).toHaveValue(""));
    expect(createTaskMock.mock.calls.map(([input]) => input.title)).toEqual(["First", "First", "Second"]);

    // Nothing is left to discard, so the composer closes without asking.
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
