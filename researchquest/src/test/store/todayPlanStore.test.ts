import { beforeEach, describe, expect, it } from "vitest";
import {
  resolveTodayTasks,
  useTodayPlanStore,
} from "../../store/todayPlanStore";
import { todayKey } from "../../utils/time";
import type { Task } from "../../types/database";
import {
  tipForView,
  useOnboardingTipsStore,
} from "../../store/onboardingTipsStore";

function task(overrides: Partial<Task>): Task {
  return {
    id: "t1",
    user_id: "user-1",
    title: "Task",
    priority: "medium",
    completed: false,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("todayPlanStore", () => {
  beforeEach(() => {
    useTodayPlanStore.setState({
      dayKey: todayKey(),
      orderedIds: [],
      displayOrder: [],
      pendingFocusTaskId: null,
    });
    useOnboardingTipsStore.setState({ doneIds: [] });
  });

  it("includes due-today and pinned incomplete tasks in pin order", () => {
    useTodayPlanStore.getState().pin("pinned");
    const tasks = [
      task({ id: "due", title: "Due", due_date: todayKey() }),
      task({ id: "pinned", title: "Pinned" }),
      task({ id: "done", title: "Done", due_date: todayKey(), completed: true }),
    ];
    expect(resolveTodayTasks(tasks, useTodayPlanStore.getState()).map((item) => item.id)).toEqual([
      "pinned",
      "due",
    ]);
    expect(tipForView("dashboard")).toBeNull();
  });

  it("ignores yesterday's pins and ordering", () => {
    const tasks = [
      task({ id: "old" }),
      task({ id: "first", due_date: todayKey() }),
      task({ id: "second", due_date: todayKey() }),
    ];
    expect(resolveTodayTasks(tasks, {
      dayKey: "1999-01-01",
      orderedIds: ["old"],
      displayOrder: ["second", "first", "old"],
    }).map(({ id }) => id)).toEqual(["first", "second"]);
  });

  it("hydrates pins created before display order was persisted", async () => {
    localStorage.setItem("researchquest-today-plan", JSON.stringify({
      state: { dayKey: todayKey(), orderedIds: ["b", "a"] },
      version: 0,
    }));
    await useTodayPlanStore.persist.rehydrate();
    const tasks = [task({ id: "a" }), task({ id: "b" })];
    expect(resolveTodayTasks(tasks, useTodayPlanStore.getState()).map(({ id }) => id)).toEqual(["b", "a"]);
  });

  it("consumes a pending focus target once", () => {
    const store = useTodayPlanStore.getState();
    store.setPendingFocusTaskId("b");
    expect(useTodayPlanStore.getState().consumePendingFocusTaskId()).toBe("b");
    expect(useTodayPlanStore.getState().pendingFocusTaskId).toBeNull();
    expect(useTodayPlanStore.getState().consumePendingFocusTaskId()).toBeNull();
  });
});
