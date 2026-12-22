import { describe, expect, it } from "vitest";
import {
  assertUniqueOwnedKeys,
  useLibraryStore,
  useShellStore,
  useTasksStore,
  useTopicsStore,
} from "../../store/appStore";

describe("app store ownership", () => {
  it("accepts the real domain stores", () => {
    expect(() => assertUniqueOwnedKeys({
      shellStore: useShellStore.getState(),
      libraryStore: useLibraryStore.getState(),
      topicsStore: useTopicsStore.getState(),
      tasksStore: useTasksStore.getState(),
    })).not.toThrow();
  });

  it("names both owners of a duplicated field", () => {
    expect(() => assertUniqueOwnedKeys({
      shellStore: { theme: "auto" },
      tasksStore: { tasks: [], theme: "dark" },
    })).toThrow('Store field "theme" is owned by both shellStore and tasksStore');
  });
});
