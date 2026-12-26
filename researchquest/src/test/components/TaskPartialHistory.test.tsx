import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { TaskExportMenu } from "../../components/tasks/TaskExportMenu";
import { TaskProgress } from "../../components/tasks/TaskProgress";
import { LibraryLoadOlder } from "../../components/ui/LibraryLoadOlder";
import { useLibraryPagingStore } from "../../store/libraryPagingStore";
import type { Task } from "../../types/database";

const task = (id: string, completed: boolean): Task => ({
  id, user_id: "u", title: id, priority: "medium", completed,
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
});
const tasks = [task("a", false), task("b", true), task("c", true)];
const loadOlder = vi.fn(async () => {});
const history = (done: boolean) =>
  act(() => useLibraryPagingStore.getState().setPage("tasks", { loadOlder, loading: false, done, error: null }));

afterEach(() => act(() => useLibraryPagingStore.getState().resetPages()));

it("does not present a total while older completed tasks are not loaded", async () => {
  render(
    <>
      <TaskProgress tasks={tasks} visible={tasks} filtered={false} />
      <TaskExportMenu shown={tasks} all={tasks} />
      <LibraryLoadOlder table="tasks" />
    </>,
  );
  history(false);
  expect(screen.getByText("Overall: 1 open, at least 2 completed")).toBeInTheDocument();
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Load older completed tasks" }));
  expect(loadOlder).toHaveBeenCalledOnce();
  await userEvent.click(screen.getByRole("button", { name: /export/i }));
  expect(await screen.findByText("All loaded tasks (3)")).toBeInTheDocument();

  history(true);
  expect(screen.getByText("Overall: 2 of 3 tasks completed")).toBeInTheDocument();
  expect(screen.getByText("All tasks (3)")).toBeInTheDocument();
});
