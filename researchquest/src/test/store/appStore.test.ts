import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAppStore as store, useLibraryStore, useShellStore, useTasksStore, useTopicsStore } from "../../store/appStore";
import { note, task, topic } from "./storeFixtures";

const state = store.getState;
function resetStores() {
  store.destroy();
  useLibraryStore.setState(useLibraryStore.getInitialState(), true);
  useTasksStore.setState(useTasksStore.getInitialState(), true);
  useTopicsStore.setState(useTopicsStore.getInitialState(), true);
  useShellStore.setState(useShellStore.getInitialState(), true);
}

describe("appStore compatibility facade", () => {
  beforeEach(resetStores);

  it("offers the initial snapshot through both the hook and getState", () => {
    const { result } = renderHook(() => store());
    expect(result.current).toBe(state());
    expect(state()).toMatchObject({ user: null, notes: [], tasks: [], topics: [] });
  });

  it("routes mixed updates to their owning stores", () => {
    const notes = [note("N")];
    const tasks = [task("T")];
    store.setState({ notes, tasks, xpToday: 12 });
    expect(useLibraryStore.getState().notes).toBe(notes);
    expect(useTasksStore.getState().tasks).toBe(tasks);
    expect(useShellStore.getState().xpToday).toBe(12);
  });

  it("supports functional writes against one current snapshot", () => {
    store.setState({ tasks: [task("T")], xpToday: 3 });
    store.setState(({ tasks, xpToday }) => ({ xpToday: xpToday + tasks.length }));
    expect(state().xpToday).toBe(4);
  });

  it("normalizes a legacy topic map and accepts the canonical array", () => {
    const a = topic("A");
    const b = topic("B");
    store.setState({ topics: { A: a, B: b } });
    expect(state().topics).toEqual([a, b]);
    expect(state().getTopicById("B")).toBe(b);
    const next = [b];
    store.setState({ topics: next });
    expect(useTopicsStore.getState().topics).toBe(next);
  });

  it("publishes one complete snapshot for a mixed update", () => {
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    store.setState({ tasks: [task("T")], notes: [note("N")] });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0]).toMatchObject({ tasks: [task("T")], notes: [note("N")] });
    unsubscribe();
    store.setState({ xpToday: 4 });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("publishes the prior values when a domain changes directly", () => {
    const previous = state();
    const listener = vi.fn();
    store.subscribe(listener);
    useLibraryStore.getState().setNotes([note("N")]);
    expect(listener).toHaveBeenCalledExactlyOnceWith(state(), previous);
    expect(previous.notes).toEqual([]);
    expect(state().notes).toEqual([note("N")]);
  });

  it("does not rerender a narrow selector for an unrelated store update", () => {
    const render = vi.fn();
    const { result } = renderHook(() => {
      const value = store((snapshot) => snapshot.tasksLoading);
      render(value);
      return value;
    });
    const initialRenders = render.mock.calls.length;
    act(() => store.setState({ notes: [note("A")] }));
    expect(render).toHaveBeenCalledTimes(initialRenders);
    act(() => useTasksStore.getState().setTasksLoading(true));
    expect(result.current).toBe(true);
    expect(render).toHaveBeenCalledTimes(initialRenders + 1);
  });

  it("clears previous-session entities when the owners reset", () => {
    store.setState({ notes: [note("A")], selectedNote: note("A"), tasks: [task("B")], topics: [topic("C")] });
    resetStores();
    expect(state()).toMatchObject({ notes: [], selectedNote: null, tasks: [], topics: [] });
  });

  it("keeps valid fields in a legacy payload and does not store unknown keys", () => {
    const legacy = { tasksLoading: true, removedLegacyField: "synthetic" };
    store.setState(legacy);
    expect(state().tasksLoading).toBe(true);
    expect(state()).not.toHaveProperty("removedLegacyField");
  });
});
