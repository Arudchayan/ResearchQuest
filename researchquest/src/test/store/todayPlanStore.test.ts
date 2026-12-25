import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  resolveCompletedToday,
  resolveTodayTasks,
  useTodayPlanStore,
} from "../../store/todayPlanStore";
import { todayKey } from "../../utils/time";
import type { Task, UserProfile } from "../../types/database";
import {
  tipForView,
  useOnboardingTipsStore,
} from "../../store/onboardingTipsStore";
import { useShellStore } from "../../store/shellStore";
import { useTasksStore } from "../../store/tasksStore";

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
      carry: [],
      completedIds: [],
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

  describe("per account (#1200)", () => {
    const signIn = (id: string | null) =>
      useShellStore.setState({ user: id ? ({ id } as UserProfile) : null });
    const order = (...tasks: Task[]) =>
      resolveTodayTasks(tasks, useTodayPlanStore.getState()).map(({ id }) => id);
    const legacy = () => JSON.parse(localStorage.getItem("researchquest-today-plan") ?? "null")?.state;

    beforeEach(() => {
      localStorage.clear();
      useTasksStore.setState({ tasks: [] });
      signIn(null);
    });

    it("restores each account's own pins and order when they switch", () => {
      const tasks = ["a1", "a2", "demo1", "demo2"].map((id) => task({ id }));
      signIn("account-a");
      for (const id of ["a1", "a2"]) useTodayPlanStore.getState().pin(id);
      useTodayPlanStore.getState().setDisplayOrder(["a2", "a1"]);
      signIn("demo-user-0001");
      expect(order(...tasks)).toEqual([]);
      for (const id of ["demo1", "demo2"]) useTodayPlanStore.getState().pin(id);
      signIn("account-a");
      expect(order(...tasks)).toEqual(["a2", "a1"]);
      signIn("demo-user-0001");
      expect(order(...tasks)).toEqual(["demo1", "demo2"]);
    });

    it("gives each account only its own tasks from the old shared plan", () => {
      localStorage.setItem("researchquest-today-plan", JSON.stringify({
        state: { dayKey: todayKey(), orderedIds: ["b1", "a2", "a1"] },
        version: 0,
      }));
      const mine = [task({ id: "a1", user_id: "a" }), task({ id: "a2", user_id: "a" })];
      signIn("a");
      // Nothing moves until tasks prove who owns an ID.
      expect(useTodayPlanStore.getState().orderedIds).toEqual([]);
      useTasksStore.setState({ tasks: mine });
      expect(order(...mine)).toEqual(["a2", "a1"]);
      expect(legacy().orderedIds).toEqual(["b1"]);
      useTasksStore.setState({ tasks: [task({ id: "b1", user_id: "b" })] });
      expect(useTodayPlanStore.getState().orderedIds).toEqual(["a2", "a1"]);
      signIn("b");
      expect(useTodayPlanStore.getState().orderedIds).toEqual(["b1"]);
      expect(localStorage.getItem("researchquest-today-plan")).toBeNull();
    });

    it("persists only confirmed Today completions for the owner and removes them on Undo", () => {
      const mine = task({ id: "mine", user_id: "a", due_date: todayKey() });
      const other = task({ id: "other", user_id: "b", due_date: todayKey() });
      const legacy = task({ id: "unrecorded", user_id: "a", due_date: todayKey(), completed: true });
      signIn("a");
      useTodayPlanStore.getState().recordCompletion(mine, true, todayKey());
      useTodayPlanStore.getState().recordCompletion(other, true, todayKey());
      const completed = [mine, other, legacy].map((item) => ({ ...item, completed: true }));
      const history = () => resolveCompletedToday(completed, useTodayPlanStore.getState()).map(({ id }) => id);
      expect(history()).toEqual(["mine"]);
      signIn("b");
      expect(history()).toEqual([]);
      signIn("a");
      expect(history()).toEqual(["mine"]);
      useTodayPlanStore.getState().recordCompletion({ ...mine, completed: true }, false, todayKey());
      expect(history()).toEqual([]);
    });

    it("keeps both Today completions when another tab has a stale plan snapshot", () => {
      signIn("a");
      const a = task({ id: "first", user_id: "a", due_date: todayKey(), completed: true });
      const b = task({ id: "second", user_id: "a", due_date: todayKey(), completed: true });
      const day = todayKey();
      const staleTab = useTodayPlanStore.getState();
      useTodayPlanStore.getState().recordCompletion(a, true, day);
      useTodayPlanStore.setState(staleTab);
      useTodayPlanStore.getState().recordCompletion(b, true, day);
      const history = () => resolveCompletedToday([a, b], useTodayPlanStore.getState()).map(({ id }) => id);
      signIn(null);
      signIn("a");
      expect(history()).toEqual(["first", "second"]);
      useTodayPlanStore.getState().recordCompletion(b, false, day);
      signIn(null);
      signIn("a");
      expect(history()).toEqual(["first"]);
    });

    it("adds a reviewed selection in one action while preserving pins, due dates and carry", () => {
      signIn("a");
      const due = todayKey();
      const tasks = [
        task({ id: "existing", user_id: "a" }),
        task({ id: "first", user_id: "a", due_date: "2099-01-02" }),
        task({ id: "second", user_id: "a" }),
        task({ id: "due", user_id: "a", due_date: due }),
        task({ id: "done", user_id: "a", completed: true }),
        task({ id: "foreign", user_id: "b" }),
      ];
      useTasksStore.setState({ tasks });
      useTodayPlanStore.getState().pin("existing");
      useTodayPlanStore.setState({ carry: ["first", "later"] });
      localStorage.setItem("researchquest-today-plan:a", JSON.stringify({ state: {
        dayKey: due, orderedIds: ["existing", "other-tab"], displayOrder: ["existing"], carry: ["first", "later"],
      } }));
      const before = JSON.stringify(useTasksStore.getState().tasks);
      expect(useTodayPlanStore.getState().pinReviewTasks("a", due, ["first", "second", "first", "done", "foreign", "due", "missing"])).toBe(2);
      expect(useTodayPlanStore.getState().orderedIds).toEqual(["existing", "other-tab", "first", "second"]);
      expect(useTodayPlanStore.getState().displayOrder).toEqual(["existing"]);
      expect(useTodayPlanStore.getState().carry).toEqual(["later"]);
      expect(JSON.stringify(useTasksStore.getState().tasks)).toBe(before);
      signIn(null);
      signIn("a");
      expect(useTodayPlanStore.getState().orderedIds).toEqual(["existing", "other-tab", "first", "second"]);
    });

    it("rejects stale-account/day reviews and no-op selections without writing", () => {
      signIn("a");
      useTasksStore.setState({ tasks: [task({ id: "mine", user_id: "a" })] });
      expect(useTodayPlanStore.getState().pinReviewTasks("a", "1999-01-01", ["mine"])).toBeNull();
      expect(useTodayPlanStore.getState().pinReviewTasks("a", todayKey(), ["missing"])).toBe(0);
      expect(localStorage.getItem("researchquest-today-plan:a")).toBeNull();
      signIn("b");
      expect(useTodayPlanStore.getState().pinReviewTasks("a", todayKey(), ["mine"])).toBeNull();
      expect(localStorage.getItem("researchquest-today-plan:b")).toBeNull();
    });

    it.each([false, true])("preserves accepted review pins when writes fail (recover=%s)", (recover) => {
      signIn("a");
      const day = todayKey();
      const all = ["p", "s", "q", "z"].map((id) => task({ id, user_id: "a" }));
      useTasksStore.setState({ tasks: all });
      useTodayPlanStore.getState().pin("p");
      useTodayPlanStore.getState().pin("s");
      const key = "researchquest-today-plan:a";
      const write = localStorage.setItem.bind(localStorage);
      const deny = vi.spyOn(localStorage, "setItem").mockImplementation((name, value) => {
        if (name === key) throw new Error("write denied");
        write(name, value);
      });
      try {
        expect(useTodayPlanStore.getState().pinReviewTasks("a", day, ["q"])).toBe(1);
        if (recover) deny.mockRestore();
        expect(useTodayPlanStore.getState().pinReviewTasks("a", day, ["z"])).toBe(1);
        expect(useTodayPlanStore.getState().orderedIds).toEqual(["p", "s", "q", "z"]);
        expect(JSON.parse(localStorage.getItem(key)!).state.orderedIds)
          .toEqual(recover ? ["p", "s", "q", "z"] : ["p", "s"]);
      } finally { deny.mockRestore(); }
    });

    it.each([false, true])("preserves accepted local pin and a newer remote removal/addition (event=%s)", (event) => {
      signIn("a");
      const day = todayKey();
      useTasksStore.setState({ tasks: ["p", "s", "q", "r", "z"].map((id) => task({ id, user_id: "a" })) });
      useTodayPlanStore.getState().pin("p");
      useTodayPlanStore.getState().pin("s");
      const key = "researchquest-today-plan:a";
      const write = localStorage.setItem.bind(localStorage);
      const deny = vi.spyOn(localStorage, "setItem").mockImplementation((name, value) => {
        if (name === key) throw new Error("write denied");
        write(name, value);
      });
      try {
        expect(useTodayPlanStore.getState().pinReviewTasks("a", day, ["q"])).toBe(1);
      } finally { deny.mockRestore(); }
      localStorage.setItem(key, JSON.stringify({
        state: { dayKey: day, orderedIds: ["p", "r"], displayOrder: ["r", "p"], carry: [] },
      }));
      if (event) window.dispatchEvent(new StorageEvent("storage", { key }));
      expect(useTodayPlanStore.getState().orderedIds).toEqual(event ? ["p", "r", "q"] : ["p", "s", "q"]);
      expect(useTodayPlanStore.getState().pinReviewTasks("a", day, ["z"])).toBe(1);
      expect(useTodayPlanStore.getState().orderedIds).toEqual(["p", "r", "q", "z"]);
      expect(useTodayPlanStore.getState().displayOrder).toEqual(["r", "p"]);
      expect(JSON.parse(localStorage.getItem(key)!).state.orderedIds).toEqual(["p", "r", "q", "z"]);
    });

    it("picks up a change another tab made to this account's plan", () => {
      signIn("a");
      const key = "researchquest-today-plan:a";
      localStorage.setItem(key, JSON.stringify({ state: { dayKey: todayKey(), orderedIds: ["x"] } }));
      window.dispatchEvent(new StorageEvent("storage", { key }));
      expect(useTodayPlanStore.getState().orderedIds).toEqual(["x"]);
    });
  });

  it("consumes a pending focus target once", () => {
    const store = useTodayPlanStore.getState();
    store.setPendingFocusTaskId("b");
    expect(useTodayPlanStore.getState().consumePendingFocusTaskId()).toBe("b");
    expect(useTodayPlanStore.getState().pendingFocusTaskId).toBeNull();
    expect(useTodayPlanStore.getState().consumePendingFocusTaskId()).toBeNull();
  });
});
