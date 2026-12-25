import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Dashboard } from "../../components/dashboard/Dashboard";
import { useAppStore } from "../../store/appStore";
import { completionActionDay, useTodayPlanStore } from "../../store/todayPlanStore";
import { todayKey } from "../../utils/time";
import type { Task } from "../../types/database";

const { fakeTask, beforeCreate } = vi.hoisted(() => {
  function fakeTask(overrides?: Partial<Task>): Task {
    const id = overrides?.id ?? "task-1";
    return {
      id,
      user_id: "user-1",
      title: `Task ${id}`,
      description: null,
      priority: "medium",
      due_date: null,
      completed: false,
      category: null,
      project_id: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
      ...overrides,
    };
  }
  return { fakeTask, beforeCreate: vi.fn<() => void | Promise<void>>() };
});

const localDateString = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const dateOffset = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return localDateString(date);
};

const { toastSuccess } = vi.hoisted(() => ({ toastSuccess: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: toastSuccess, error: vi.fn() } }));

vi.mock("../../hooks/useTasks", () => ({
  completionToastId: (id: string) => `task-completed-${id}`,
  useTasks: () => ({
    createTask: async (data: Partial<Task>) => {
      await beforeCreate();
      const task = fakeTask({
        id: `created-${data.title}`,
        title: data.title,
        due_date: data.due_date ?? null,
        priority: data.priority ?? "medium",
      });
      useAppStore.setState({
        tasks: [...useAppStore.getState().tasks, task],
      });
      return task;
    },
    updateTask: async (id: string, updates: Partial<Task>) => {
      useAppStore.setState({
        tasks: useAppStore.getState().tasks.map((task) =>
          task.id === id ? { ...task, ...updates } : task,
        ),
      });
      return true;
    },
    completeTask: async (id: string) => {
      const previous = useAppStore.getState().tasks.find((task) => task.id === id);
      useAppStore.setState({
        tasks: useAppStore.getState().tasks.map((task) =>
          task.id === id ? { ...task, completed: !task.completed } : task,
        ),
      });
      if (previous) {
        const day = completionActionDay(previous, !previous.completed);
        if (day) useTodayPlanStore.getState().recordCompletion(previous, !previous.completed, day);
      }
      return true;
    },
  }),
}));

function resetStore(overrides?: Record<string, unknown>) {
  useAppStore.setState({
    currentView: "dashboard",
    user: {
      id: "user-1",
      username: "Scholar",
      total_xp: 100,
      current_level: 1,
      current_streak: 0,
      longest_streak: 0,
      streak_freeze_tokens: 0,
      rest_days: 0,
      active_boost: null,
      theme_preference: "light",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    notes: [],
    papers: [],
    ideas: [],
    topics: {},
    tasks: [],
    notesLoading: false,
    papersLoading: false,
    ideasLoading: false,
    tasksLoading: false,
    topicsLoading: false,
    dataSyncErrors: {
      notes: null,
      papers: null,
      ideas: null,
      tasks: null,
      topics: null,
    },
    ...overrides,
  });
}

describe("Dashboard Today plan", () => {
  beforeEach(() => {
    resetStore();
    useTodayPlanStore.setState({
      dayKey: todayKey(),
      orderedIds: [],
      displayOrder: [],
      carry: [],
      completedIds: [],
      pendingFocusTaskId: null,
    });
    window.history.replaceState(null, "", "/");
  });

  it("lists due-today tasks and keeps overdue items in Needs attention", () => {
    resetStore({
      tasks: [
        fakeTask({
          id: "t-overdue",
          title: "Finish literature review",
          due_date: dateOffset(-5),
        }),
        fakeTask({
          id: "t-today",
          title: "Submit abstract",
          due_date: dateOffset(0),
        }),
        fakeTask({
          id: "t-future",
          title: "Future task",
          due_date: dateOffset(3),
        }),
        fakeTask({
          id: "t-done",
          title: "Done task",
          due_date: dateOffset(0),
          completed: true,
        }),
      ],
    });

    render(<Dashboard />);

    const deck = screen.getByRole("region", { name: "Today" });
    expect(screen.getByRole("heading", { name: "Today" }).tagName).toBe("H2");
    expect(
      within(deck).getByRole("button", { name: "Open task: Submit abstract" }),
    ).toBeInTheDocument();
    expect(
      within(deck).queryByRole("button", { name: "Open task: Finish literature review" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Open overdue task: Finish literature review" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Open task: Future task" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Open task: Done task" }),
    ).toBeNull();
  });

  it("moves an automatically included task ahead of a pinned task without pinning it", async () => {
    resetStore({
      tasks: [
        fakeTask({ id: "t-today", title: "Submit abstract", due_date: dateOffset(0) }),
      ],
    });

    render(<Dashboard />);

    fireEvent.change(screen.getByLabelText("Add what you will do today"), {
      target: { value: "Gym" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    expect(
      await screen.findByRole("button", { name: "Open task: Gym" }),
    ).toBeInTheDocument();

    // Pinned quick-add sorts before pure due-today rows.
    const openButtons = screen.getAllByRole("button", { name: /^Open task:/ });
    expect(openButtons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Open task: Gym",
      "Open task: Submit abstract",
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Move Gym down" }));
    expect(screen.getAllByRole("button", { name: /^Open task:/ })).toEqual([
      screen.getByRole("button", { name: "Open task: Submit abstract" }),
      screen.getByRole("button", { name: "Open task: Gym" }),
    ]);
    expect(useTodayPlanStore.getState().orderedIds).toEqual(["created-Gym"]);
    expect(useTodayPlanStore.getState().displayOrder).toEqual(["t-today", "created-Gym"]);
  });

  it("offers an explicit unpin control per pinned row", () => {
    resetStore({
      tasks: [
        fakeTask({ id: "t-today", title: "Submit abstract", due_date: dateOffset(0) }),
        fakeTask({ id: "t-pinned", title: "Read inbox" }),
      ],
    });
    useTodayPlanStore.setState({ dayKey: todayKey(), orderedIds: ["t-pinned"], pendingFocusTaskId: null });

    render(<Dashboard />);

    // Only the pinned row gets a remove control; pure due-today rows don't.
    expect(
      screen.getByRole("button", { name: "Unpin Read inbox" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Unpin Submit abstract" }),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Unpin Read inbox" }));

    expect(useTodayPlanStore.getState().orderedIds).toEqual([]);
    expect(
      screen.queryByRole("button", { name: "Open task: Read inbox" }),
    ).toBeNull();
    // The due-today row stays.
    expect(
      screen.getByRole("button", { name: "Open task: Submit abstract" }),
    ).toBeInTheDocument();
  });

  it("shows the empty prompt when nothing is planned", () => {
    render(<Dashboard />);

    const deck = screen.getByRole("region", { name: "Today" });
    expect(within(deck).getByText(/Add what you'll do today/)).toBeInTheDocument();
  });

  it("renders a skeleton while tasks are loading", () => {
    resetStore({ tasksLoading: true });
    render(<Dashboard />);

    const deck = screen.getByRole("region", { name: "Today" });
    expect(within(deck).getByRole("status")).toBeInTheDocument();
  });

  it("opens a Today row in Focus without claiming to start the timer", () => {
    resetStore({
      tasks: [
        fakeTask({ id: "t-today", title: "Submit abstract", due_date: dateOffset(0) }),
      ],
    });

    render(<Dashboard />);
    const open = screen.getByRole("button", { name: "Open in Focus: Submit abstract" });
    expect(open).toHaveTextContent("Open in Focus");
    expect(open).toHaveAttribute("title", expect.stringMatching(/timer starts when you press Start focus/));
    fireEvent.click(open);

    expect(window.location.pathname).toBe("/focus");
    expect(useAppStore.getState().currentView).toBe("focus");
    expect(useTodayPlanStore.getState().pendingFocusTaskId).toBe("t-today");
  });
});

describe("Dashboard Today plan behaviours", () => {
  beforeEach(() => {
    localStorage.clear();
    resetStore();
    useTodayPlanStore.setState({
      dayKey: todayKey(),
      orderedIds: [],
      displayOrder: [],
      carry: [],
      completedIds: [],
      pendingFocusTaskId: null,
    });
    window.history.replaceState(null, "", "/");
  });

  it("reviews upcoming and overdue tasks, skips safely, then pins only the explicit selection", () => {
    const tasks = [
      fakeTask({ id: "due", title: "Already due", due_date: dateOffset(0) }),
      fakeTask({ id: "over", title: "Overdue paper", due_date: dateOffset(-1) }),
      fakeTask({ id: "soon", title: "Upcoming notes", due_date: dateOffset(2) }),
      fakeTask({ id: "later", title: "Undated research" }),
      fakeTask({ id: "done", title: "Finished", completed: true }),
      fakeTask({ id: "foreign", title: "Other account secret", user_id: "other" }),
    ];
    resetStore({ tasks });
    const before = JSON.stringify(useAppStore.getState().tasks);
    render(<Dashboard />);
    const opener = screen.getByRole("button", { name: "Review today’s plan" });
    fireEvent.click(opener);
    let review = screen.getByRole("region", { name: "Planning review" });
    expect(within(review).getByText(/1 already on Today/)).toBeVisible();
    expect(within(review).queryByRole("checkbox", { name: "Review task: Already due" })).toBeNull();
    expect(within(review).queryByRole("checkbox", { name: "Review task: Finished" })).toBeNull();
    expect(within(review).queryByRole("checkbox", { name: "Review task: Other account secret" })).toBeNull();
    fireEvent.click(within(review).getByRole("checkbox", { name: "Review task: Overdue paper" }));
    fireEvent.click(within(review).getByRole("button", { name: "Skip review" }));
    expect(opener).toHaveFocus();
    expect(useTodayPlanStore.getState().orderedIds).toEqual([]);
    fireEvent.click(opener);
    review = screen.getByRole("region", { name: "Planning review" });
    expect(within(review).getByRole("checkbox", { name: "Review task: Overdue paper" })).not.toBeChecked();
    fireEvent.click(within(review).getByRole("checkbox", { name: "Review task: Overdue paper" }));
    fireEvent.click(within(review).getByRole("checkbox", { name: "Review task: Upcoming notes" }));
    fireEvent.click(within(review).getByRole("button", { name: "Add 2 to Today" }));
    expect(opener).toHaveFocus();
    expect(useTodayPlanStore.getState().orderedIds).toEqual(["over", "soon"]);
    expect(screen.getByRole("button", { name: "Open task: Overdue paper" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Open task: Upcoming notes" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Open task: Undated research" })).toBeNull();
    expect(JSON.stringify(useAppStore.getState().tasks)).toBe(before);
  });

  it("moves date eligibility across local midnight without reload (#936)", () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      vi.setSystemTime(new Date(2026, 5, 10, 23, 59, 0));
      resetStore({
        tasks: [
          fakeTask({ id: "a", title: "Due June 10", due_date: "2026-06-10" }),
          fakeTask({ id: "b", title: "Due June 11", due_date: "2026-06-11" }),
        ],
      });
      useTodayPlanStore.setState({ dayKey: "2026-06-10", orderedIds: [], displayOrder: [] });
      render(<Dashboard />);
      expect(screen.getByRole("button", { name: "Open task: Due June 10" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Open task: Due June 11" })).toBeNull();

      act(() => {
        vi.setSystemTime(new Date(2026, 5, 11, 0, 0, 5));
        vi.advanceTimersByTime(2 * 60 * 1000);
      });
      expect(screen.getByRole("button", { name: "Open task: Due June 11" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Open task: Due June 10" })).toBeNull();
      expect(
        screen.getByRole("button", { name: "Open overdue task: Due June 10" }),
      ).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a due-today task after unpin and explains why (#1008)", () => {
    resetStore({
      tasks: [fakeTask({ id: "t", title: "Due now", due_date: dateOffset(0) })],
    });
    useTodayPlanStore.setState({ dayKey: todayKey(), orderedIds: ["t"] });
    render(<Dashboard />);
    const unpin = screen.getByRole("button", { name: "Unpin Due now" });
    expect(unpin).toHaveAttribute("title", expect.stringMatching(/due today, so it stays/));
    fireEvent.click(unpin);
    expect(useTodayPlanStore.getState().orderedIds).toEqual([]);
    expect(screen.getByRole("button", { name: "Open task: Due now" })).toBeInTheDocument();
    expect(screen.getByText(/stays on Today because it is due today/)).toBeInTheDocument();
  });

  it("previews five overdue tasks with the full count and a scoped route (#1025)", () => {
    resetStore({
      tasks: Array.from({ length: 7 }, (_, i) =>
        fakeTask({ id: `o${i}`, title: `Late ${i}`, due_date: dateOffset(-2 - i) }),
      ),
    });
    render(<Dashboard />);
    expect(screen.getByRole("heading", { name: "Needs attention (7)" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Open overdue task:/ })).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "View all 7 overdue tasks" }));
    expect(window.location.pathname).toBe("/tasks");
    expect(window.location.search).toBe("?filter=overdue");
  });

  it("keeps newer capture text typed while the previous save is pending (#965)", async () => {
    resetStore();
    render(<Dashboard />);
    const input = screen.getByLabelText("Add what you will do today") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Capture A" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.change(input, { target: { value: "Capture B" } });
    expect(await screen.findByRole("button", { name: "Open task: Capture A" })).toBeInTheDocument();
    expect(input.value).toBe("Capture B");
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByRole("button", { name: "Open task: Capture B" })).toBeInTheDocument();
    expect(input.value).toBe("");
  });

  it("persists the unsent draft per account and clears it on save or discard (#1026)", async () => {
    const first = render(<Dashboard />);
    fireEvent.change(screen.getByLabelText("Add what you will do today"), {
      target: { value: "Half typed" },
    });
    first.unmount();
    render(<Dashboard />);
    const input = screen.getByLabelText("Add what you will do today") as HTMLInputElement;
    expect(input.value).toBe("Half typed");
    expect(localStorage.getItem("researchquest-today-draft:user-1")).toMatch(/\nHalf typed$/);
    fireEvent.change(input, { target: { value: "" } });
    expect(localStorage.getItem("researchquest-today-draft:user-1")).toBeNull();
  });

  it.each(["Tab B text", "Same text"])("keeps a later shared draft revision on save: %s (#1026)", async (later) => {
    const key = "researchquest-today-draft:user-1";
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => { finish = resolve; });
    beforeCreate.mockClear().mockReturnValueOnce(gate);
    const tabA = render(<Dashboard />);
    fireEvent.change(screen.getByLabelText("Add what you will do today"), { target: { value: "Same text" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    const submitted = localStorage.getItem(key);
    const next = `tab-b-revision\n${later}`;
    expect(submitted).not.toBe(next);
    localStorage.setItem(key, next);
    await act(async () => finish());
    expect(beforeCreate).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().tasks.filter(({ title }) => title === "Same text")).toHaveLength(1);
    expect(localStorage.getItem(key)).toBe(next);
    tabA.unmount();
    render(<Dashboard />);
    expect(screen.getByLabelText("Add what you will do today")).toHaveValue(later);
  });

  it("does not show another account's draft (#1026)", () => {
    localStorage.setItem("researchquest-today-draft:other-user", "secret");
    render(<Dashboard />);
    expect(
      (screen.getByLabelText("Add what you will do today") as HTMLInputElement).value,
    ).toBe("");
  });

  it("keeps focus and announces position after a keyboard reorder (#1027)", () => {
    resetStore({
      tasks: [
        fakeTask({ id: "a", title: "First", due_date: dateOffset(0) }),
        fakeTask({ id: "b", title: "Second", due_date: dateOffset(0) }),
      ],
    });
    render(<Dashboard />);
    const up = screen.getByRole("button", { name: "Move Second up" });
    up.focus();
    fireEvent.click(up);
    expect(screen.getByText("Moved Second to position 1 of 2")).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move Second down" }));
  });

  it("starts drags only from the named handle (#1028)", () => {
    resetStore({
      tasks: [fakeTask({ id: "a", title: "First", due_date: dateOffset(0) })],
    });
    render(<Dashboard />);
    const handle = screen.getByRole("img", { name: "Drag to reorder: First" });
    expect(handle).toHaveAttribute("draggable", "true");
    const row = handle.closest("li")!;
    expect(row).not.toHaveAttribute("draggable");
    expect(screen.getByRole("button", { name: "Open task: First" })).not.toHaveAttribute("draggable");
    expect(screen.getByRole("button", { name: "Open in Focus: First" })).not.toHaveAttribute("draggable");
  });

  it("undoes a completion back to the same position (#1030)", async () => {
    resetStore({
      tasks: ["a", "b", "c"].map((id) => fakeTask({ id, title: id.toUpperCase() })),
    });
    useTodayPlanStore.setState({ dayKey: todayKey(), orderedIds: ["a", "b", "c"], displayOrder: [] });
    render(<Dashboard />);
    const rows = () => screen.getAllByRole("button", { name: /^Open task:/ }).map((row) => row.textContent);
    toastSuccess.mockClear();
    await act(async () => fireEvent.click(screen.getByRole("checkbox", { name: "Mark complete: B" })));
    expect(rows()).toEqual(["A", "C"]);
    // Reordering the remaining rows must not give away B's slot.
    fireEvent.click(screen.getByRole("button", { name: "Move C up" }));
    expect(toastSuccess).toHaveBeenCalledWith("Completed “B”", expect.objectContaining({ id: "task-completed-b" }));
    const { action } = toastSuccess.mock.calls[0]![1];
    await act(async () => action.onClick());
    expect(rows()).toEqual(["C", "B", "A"]);
    expect(useAppStore.getState().tasks.find(({ id }) => id === "b")?.completed).toBe(false);
    await act(async () => action.onClick());
    expect(rows()).toEqual(["C", "B", "A"]);
  });

  it("shows a finished day with its history, and a new day next morning (#1031)", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      vi.setSystemTime(new Date(2026, 5, 10, 18, 0, 0));
      resetStore({ tasks: ["a", "b", "c"].map((id) => fakeTask({ id, title: id.toUpperCase() })) });
      useTodayPlanStore.setState({ dayKey: "2026-06-10", orderedIds: ["a", "b", "c"], displayOrder: [] });
      render(<Dashboard />);
      for (const title of ["A", "B", "C"]) {
        await act(async () => fireEvent.click(screen.getByRole("checkbox", { name: `Mark complete: ${title}` })));
      }
      expect(screen.getByText(/Today's plan is finished/)).toBeInTheDocument();
      const summary = screen.getByText("Completed today (3)");
      expect(summary.closest("details")).not.toHaveAttribute("open");
      expect(screen.getAllByRole("button", { name: /^Reopen /, hidden: true })).toHaveLength(3);
      act(() => {
        vi.setSystemTime(new Date(2026, 5, 11, 8, 0, 0));
        vi.advanceTimersByTime(14 * 60 * 60 * 1000);
      });
      expect(screen.queryByText(/^Completed today/)).toBeNull();
      expect(screen.getByText(/Add what you'll do today/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("offers yesterday's unfinished pins without changing dates (#1032)", () => {
    resetStore({
      tasks: [
        fakeTask({ id: "keep", title: "Keep me" }),
        fakeTask({ id: "skip", title: "Skip me" }),
        fakeTask({ id: "done", title: "Already done", completed: true }),
      ],
    });
    useTodayPlanStore.setState({ dayKey: "2000-01-01", orderedIds: ["keep", "skip", "done"], displayOrder: [], carry: [] });
    render(<Dashboard />);
    expect(screen.queryByRole("button", { name: /^Open task:/ })).toBeNull();
    const review = screen.getByText("Unfinished from an earlier day (2)").closest("details")!;
    expect(review).not.toHaveAttribute("open");
    fireEvent.click(within(review).getByRole("button", { name: "Add Keep me to Today", hidden: true }));
    expect(screen.getByRole("button", { name: "Open task: Keep me" })).toBeInTheDocument();
    expect(useTodayPlanStore.getState()).toMatchObject({ orderedIds: ["keep"], carry: ["skip", "done"] });
    fireEvent.click(within(review).getByRole("button", { name: "Dismiss the rest", hidden: true }));
    expect(screen.queryByText(/^Unfinished from an earlier day/)).toBeNull();
    expect(useAppStore.getState().tasks.every(({ due_date }) => due_date === null)).toBe(true);
  });

  it("moves an overdue task to tomorrow and undoes it (#1033)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 11, 31, 9, 0, 0));
      const original = fakeTask({ id: "o", title: "Late one", due_date: "2026-12-01", priority: "high" });
      const stored = { ...original, due_date: "2026-12-01T00:00:00+00:00" };
      resetStore({ tasks: [stored] });
      render(<Dashboard />);
      toastSuccess.mockClear();
      await act(async () => fireEvent.click(screen.getByRole("button", { name: /^Move Late one to tomorrow, .*Jan 1/ })));
      expect(screen.queryByRole("heading", { name: /^Needs attention/ })).toBeNull();
      expect(useAppStore.getState().tasks).toEqual([{ ...original, due_date: "2027-01-01" }]);
      expect(toastSuccess.mock.calls[0]![0]).toMatch(/Jan 1/);
      await act(async () => toastSuccess.mock.calls[0]![1].action.onClick());
      expect(useAppStore.getState().tasks).toEqual([original]);
      expect(screen.getByRole("heading", { name: "Needs attention (1)" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("captures a pin-only item with no due date (#1035)", async () => {
    render(<Dashboard />);
    const dated = screen.getByRole("checkbox", { name: "Set due date to today" });
    expect(dated).toBeChecked();
    fireEvent.click(dated);
    fireEvent.change(screen.getByLabelText("Add what you will do today"), { target: { value: "Maybe" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add" })));
    expect(useAppStore.getState().tasks[0]).toMatchObject({ title: "Maybe", due_date: null });
    expect(useTodayPlanStore.getState().orderedIds).toEqual(["created-Maybe"]);
    expect(screen.getByRole("button", { name: "Open task: Maybe" })).toBeInTheDocument();
  });
});
