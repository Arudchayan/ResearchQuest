import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAppStore, useLibraryStore, useShellStore, useTasksStore, useTopicsStore, type AppSetStateAction } from "../../store/appStore";
import { logger } from "../../utils/logger";

const domainStates = () => [useShellStore, useLibraryStore, useTopicsStore, useTasksStore].map((store) => store.getState());
const set = (partial: unknown) => useAppStore.setState(partial as AppSetStateAction);

describe("useAppStore.setState contract", () => {
  beforeEach(() => vi.spyOn(logger, "warn").mockImplementation(() => {}));
  afterEach(() => {
    vi.restoreAllMocks();
    useAppStore.setState({ xpToday: 0, tasksLoading: false, topics: {} });
  });

  it.each([null, undefined, 42, "xpToday", () => null])("ignores a patch that is not an object (%s)", (patch) => {
    const before = domainStates();
    set(patch);
    expect(domainStates()).toEqual(before);
  });

  it.each(["nope", "toString", "constructor", "__proto__"])("changes nothing and warns for the unknown field %s", (key) => {
    const before = domainStates();
    set(JSON.parse(`{"${key}": 1}`));
    domainStates().forEach((state, index) => expect(state).toBe(before[index]));
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining(`"${key}"`));
  });

  it("leaves every domain value alone for an empty patch", () => {
    const before = domainStates();
    set({});
    set(() => ({}));
    domainStates().forEach((state, index) => expect(state).toBe(before[index]));
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("fans a valid patch out to each owner and notifies once, despite an unknown key", () => {
    const listener = vi.fn();
    const unsubscribe = useAppStore.subscribe(listener);
    set({ xpToday: 7, tasksLoading: true, nope: 1, topics: {} });
    unsubscribe();
    expect(useShellStore.getState().xpToday).toBe(7);
    expect(useTasksStore.getState().tasksLoading).toBe(true);
    expect(useTopicsStore.getState().topics).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState()).not.toHaveProperty("nope");
  });
});
