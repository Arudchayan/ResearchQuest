// Today = checklist view only. This store owns the user's manual Today
// ordering/pinning for the current calendar day. It is not a data authority:
// due dates live on tasks, XP aggregates live in the shell store.
//
// Each account has its own stored plan. The fields below are the signed-in
// account's plan and switch with the shell's user.
import { create } from "zustand";
import { parseDateInput, todayKey } from "../utils/time";
import type { Task } from "../types/database";
import { completeOnboardingTip } from "./onboardingTipsStore";
import { useShellStore } from "./shellStore";
import { useTasksStore } from "./tasksStore";

// The pre-account plan. Also the prefix of each account's key.
const PLAN_KEY = "researchquest-today-plan";

interface TodayPlanDay {
  dayKey: string;
  // Keep the persisted field name for older plans; these IDs are manual pins.
  orderedIds: string[];
  displayOrder: string[];
  // Pins from earlier days that the user has not yet reviewed.
  carry?: string[];
  // Confirmed completions for this plan day, not inferred from due dates.
  completedIds?: string[];
}

interface TodayPlanState extends TodayPlanDay {
  ownerId: string | undefined;
  carry: string[];
  completedIds: string[];
  recordCompletion: (task: Task, completed: boolean, actionDay: string) => void;
  pendingFocusTaskId: string | null;
  dismissCarry: () => void;
  setOwner: (ownerId: string | undefined) => void;
  /** Move the pre-account plan's IDs that are this account's tasks. */
  adoptLegacyPlan: (tasks: Task[]) => void;
  pin: (id: string) => void;
  unpin: (id: string) => void;
  setDisplayOrder: (ids: string[]) => void;
  setPendingFocusTaskId: (id: string | null) => void;
  consumePendingFocusTaskId: () => string | null;
}

const emptyPlan = (): Required<TodayPlanDay> =>
  ({ dayKey: todayKey(), orderedIds: [], displayOrder: [], carry: [], completedIds: [] });

const planKey = (ownerId: string) => `${PLAN_KEY}:${encodeURIComponent(ownerId)}`;

const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];

function readPlan(key: string): Required<TodayPlanDay> | null {
  try {
    // `state` is the envelope the plan has always been stored in.
    const stored = JSON.parse(localStorage.getItem(key) ?? "null")?.state;
    if (typeof stored?.dayKey !== "string") return null;
    return {
      dayKey: stored.dayKey,
      orderedIds: ids(stored.orderedIds),
      displayOrder: ids(stored.displayOrder),
      carry: ids(stored.carry),
      completedIds: ids(stored.completedIds),
    };
  } catch {
    return null;
  }
}

function writePlan(key: string, { dayKey, orderedIds, displayOrder, carry = [], completedIds = [] }: TodayPlanDay) {
  try {
    localStorage.setItem(key, JSON.stringify({ state: { dayKey, orderedIds, displayOrder, carry, completedIds } }));
    return true;
  } catch {
    // Storage may be unavailable; the plan still works until reload.
    return false;
  }
}

/** The plan as of today: a new day starts empty and offers old pins for review. */
export function rollDay({ dayKey, orderedIds, displayOrder, carry = [], completedIds = [] }: TodayPlanDay): Required<TodayPlanDay> {
  return dayKey === todayKey()
    ? { dayKey, orderedIds, displayOrder, carry, completedIds }
    : { ...emptyPlan(), carry: [...new Set([...carry, ...orderedIds])] };
}

export const useTodayPlanStore = create<TodayPlanState>()((set, get) => {
  const save = (plan: TodayPlanDay) => {
    set(plan);
    const { ownerId } = get();
    if (ownerId) writePlan(planKey(ownerId), plan);
  };
  return {
    ...emptyPlan(),
    ownerId: undefined,
    pendingFocusTaskId: null,
    setOwner: (ownerId) => {
      if (ownerId === get().ownerId) return;
      set({
        ...((ownerId && readPlan(planKey(ownerId))) || emptyPlan()),
        ownerId,
        pendingFocusTaskId: null,
      });
    },
    adoptLegacyPlan: (tasks) => {
      const { ownerId } = get();
      const legacy = ownerId ? readPlan(PLAN_KEY) : null;
      if (!legacy) return;
      // The old plan names no account, so task ownership decides.
      const own = new Set(tasks.filter((task) => task.user_id === ownerId).map(({ id }) => id));
      const mine = (list: string[]) => list.filter((id) => own.has(id));
      const rest = (list: string[]) => list.filter((id) => !own.has(id));
      const adopted = { ...legacy, orderedIds: mine(legacy.orderedIds), displayOrder: mine(legacy.displayOrder) };
      if (!adopted.orderedIds.length && !adopted.displayOrder.length) return;
      const current = rollDay(get());
      const older = rollDay(adopted);
      const merged = {
        dayKey: current.dayKey,
        orderedIds: [...new Set([...current.orderedIds, ...older.orderedIds])],
        displayOrder: [...new Set([...current.displayOrder, ...older.displayOrder])],
        carry: [...new Set([...current.carry, ...older.carry])],
        completedIds: current.completedIds,
      };
      // Drop the originals only once this account's copy is stored.
      if (!writePlan(planKey(ownerId!), merged)) return;
      set(merged);
      const remaining = { ...legacy, orderedIds: rest(legacy.orderedIds), displayOrder: rest(legacy.displayOrder) };
      if (remaining.orderedIds.length || remaining.displayOrder.length) writePlan(PLAN_KEY, remaining);
      else localStorage.removeItem(PLAN_KEY);
    },
    pin: (id) => {
      const rolled = rollDay(get());
      const carry = rolled.carry.filter((itemId) => itemId !== id);
      if (rolled.orderedIds.includes(id)) {
        save({ ...rolled, carry });
        return;
      }
      save({ ...rolled, carry, orderedIds: [...rolled.orderedIds, id] });
      completeOnboardingTip("plan-today");
    },
    unpin: (id) => {
      const rolled = rollDay(get());
      save({
        ...rolled,
        orderedIds: rolled.orderedIds.filter((itemId) => itemId !== id),
        displayOrder: rolled.displayOrder.filter((itemId) => itemId !== id),
      });
    },
    setDisplayOrder: (order) => {
      const rolled = rollDay(get());
      const next = [...new Set(order)];
      // Rows not on screen (completed today) keep their slot, so undo restores it.
      rolled.displayOrder.forEach((id, index) => {
        if (!next.includes(id)) next.splice(index, 0, id);
      });
      save({ ...rolled, displayOrder: next });
    },
    recordCompletion: (task, completed, actionDay) => {
      if (task.user_id !== get().ownerId || actionDay !== todayKey()) return;
      const plan = rollDay(get());
      const known = plan.completedIds.includes(task.id);
      if (completed === known) return;
      save({
        ...plan,
        completedIds: completed
          ? [...plan.completedIds, task.id]
          : plan.completedIds.filter((id) => id !== task.id),
      });
    },
    dismissCarry: () => save({ ...rollDay(get()), carry: [] }),
    setPendingFocusTaskId: (pendingFocusTaskId) => set({ pendingFocusTaskId }),
    consumePendingFocusTaskId: () => {
      const id = get().pendingFocusTaskId;
      if (id) set({ pendingFocusTaskId: null });
      return id;
    },
  };
});

function syncPlanOwner() {
  const plan = useTodayPlanStore.getState();
  plan.setOwner(useShellStore.getState().user?.id);
  useTodayPlanStore.getState().adoptLegacyPlan(useTasksStore.getState().tasks);
}

useShellStore.subscribe((state, previous) => {
  if (state.user?.id !== previous.user?.id) syncPlanOwner();
});
useTasksStore.subscribe((state, previous) => {
  if (state.tasks !== previous.tasks) syncPlanOwner();
});
// Another tab changed this account's plan.
window.addEventListener("storage", (event) => {
  const { ownerId } = useTodayPlanStore.getState();
  if (!ownerId || event.key !== planKey(ownerId)) return;
  useTodayPlanStore.setState(readPlan(event.key) ?? emptyPlan());
});
syncPlanOwner();

export function isLocalDueToday(dueDate: string | undefined | null): boolean {
  const parsed = parseDateInput(dueDate);
  if (!parsed) return false;
  return todayKey(parsed) === todayKey();
}

/** Incomplete tasks due today, plus pinned ids, in the user's Today order. */
export function resolveTodayTasks(tasks: Task[], plan: TodayPlanDay): Task[] {
  const { orderedIds, displayOrder } = rollDay(plan);
  const pins = new Set(orderedIds);
  const eligible = new Map(
    tasks
      .filter((task) => !task.completed && (pins.has(task.id) || isLocalDueToday(task.due_date)))
      .map((task) => [task.id, task]),
  );
  const result: Task[] = [];

  for (const id of [...displayOrder, ...orderedIds]) {
    const task = eligible.get(id);
    if (!task) continue;
    result.push(task);
    eligible.delete(id);
  }

  return [...result, ...eligible.values()];
}

/** Capture the day and plan membership before the task write starts. */
export function completionActionDay(task: Task, completed: boolean): string | undefined {
  const state = useTodayPlanStore.getState();
  if (task.user_id !== state.ownerId) return;
  const plan = rollDay(state);
  if (!completed || plan.orderedIds.includes(task.id) || isLocalDueToday(task.due_date)) return plan.dayKey;
}

/** Planned for today and already done: the day's history. */
export function resolveCompletedToday(tasks: Task[], plan: TodayPlanDay): Task[] {
  const completedIds = new Set(rollDay(plan).completedIds);
  return tasks.filter((task) => task.completed && completedIds.has(task.id));
}
