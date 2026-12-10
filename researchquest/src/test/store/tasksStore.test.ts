import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useTasksStore as store } from "../../store/tasksStore";
import { task } from "./storeFixtures";

const state = store.getState;

describe("tasksStore", () => {
  beforeEach(() => store.setState(store.getInitialState(), true));

  it("starts with no rows, selection, or pending load", () => {
    expect(state()).toMatchObject({ tasks: [], selectedTask: null, tasksLoading: false });
  });

  it("preserves the task order chosen by its owner", () => {
    state().setTasks([task("B"), task("A")]);
    expect(state().tasks.map(({ id }) => id)).toEqual(["B", "A"]);
  });

  it("replaces snapshots instead of appending a second copy of the same id", () => {
    const original = task("A");
    const updated = { ...original, completed: true };
    state().setTasks([original]);
    state().setTasks([updated]);
    expect(state().tasks).toEqual([updated]);
    expect(original.completed).toBe(false);
  });

  it("keeps the collection intact across loading transitions", () => {
    const rows = [task("A")];
    state().setTasks(rows);
    state().setTasksLoading(true);
    expect(state()).toMatchObject({ tasks: rows, tasksLoading: true });
    state().setTasksLoading(false);
    expect(state()).toMatchObject({ tasks: rows, tasksLoading: false });
  });

  it("selects and deselects without changing the collection", () => {
    const item = task("A");
    state().setTasks([item]);
    state().setSelectedTask(item);
    expect(state().selectedTask).toBe(item);
    state().setSelectedTask(null);
    expect(state()).toMatchObject({ tasks: [item], selectedTask: null });
  });

  it("notifies subscribers with the previous snapshot", () => {
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    const previous = state();
    state().setTasksLoading(true);
    expect(listener).toHaveBeenCalledExactlyOnceWith(state(), previous);
    unsubscribe();
    state().setTasksLoading(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("updates a row selector when the selected row changes", () => {
    const { result } = renderHook(() => store((slice) => slice.selectedTask?.id));
    expect(result.current).toBeUndefined();
    act(() => state().setSelectedTask(task("A")));
    expect(result.current).toBe("A");
  });

  it("accepts an owner's rollback snapshot and a later account reset", () => {
    const saved = task("A");
    state().setTasks([saved]);
    state().setTasks([{ ...saved, completed: true }]);
    state().setTasks([saved]);
    expect(state().tasks).toEqual([saved]);
    state().setSelectedTask(saved);
    state().setTasksLoading(true);
    store.setState(store.getInitialState(), true);
    expect(state()).toMatchObject({ tasks: [], selectedTask: null, tasksLoading: false });
  });
});
