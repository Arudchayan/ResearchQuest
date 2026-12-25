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
  pinReviewTasks: (ownerId: string, day: string, ids: readonly string[]) => number | null;
  unpin: (id: string) => void;
  setDisplayOrder: (ids: string[]) => void;
  setPendingFocusTaskId: (id: string | null) => void;
  consumePendingFocusTaskId: () => string | null;
}

const emptyPlan = (): Required<TodayPlanDay> =>
  ({ dayKey: todayKey(), orderedIds: [], displayOrder: [], carry: [], completedIds: [] });

const planKey = (ownerId: string) => `${PLAN_KEY}:${encodeURIComponent(ownerId)}`;

// One key per task: two tabs completing different tasks never overwrite
// each other's receipt, even if neither has received the other's storage event.
const receiptPrefix = (ownerId: string) => `researchquest-today-done:${encodeURIComponent(ownerId)}:`;

function readReceipts(ownerId: string, day: string, prune = false): string[] | null {
  const prefix = receiptPrefix(ownerId);
  const today = `${prefix}${day}:`;
  const completed: string[] = [];
  const expired: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(today)) completed.push(key.slice(today.length));
      else if (prune && key?.startsWith(prefix) && key.slice(prefix.length, prefix.length + 10) < day) expired.push(key);
    }
    for (const key of expired) localStorage.removeItem(key);
    return completed;
  } catch {
    return null;
  }
}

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
      completedIds: [],
    };
  } catch {
    return null;
  }
}

function writePlan(key: string, { dayKey, orderedIds, displayOrder, carry = [] }: TodayPlanDay) {
  try {
    localStorage.setItem(key, JSON.stringify({ state: { dayKey, orderedIds, displayOrder, carry } }));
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

// Keep only unpersisted local pin deltas for the active owner/day. A
// readable old disk snapshot cannot erase accepted in-memory changes, and a
// newer snapshot must retain its deliberate removals and ordering.
type PendingPinChanges = {
  ownerId: string;
  day: string;
  observed: string | null;
  added: Set<string>;
  removed: Set<string>;
};
let pendingPins: PendingPinChanges | null = null;

function planStamp(plan: TodayPlanDay | null): string | null {
  return plan ? JSON.stringify([plan.dayKey, plan.orderedIds, plan.displayOrder, plan.carry ?? []]) : null;
}

function pendingFor(ownerId: string, day: string) {
  return pendingPins?.ownerId === ownerId && pendingPins.day === day ? pendingPins : null;
}

function reconcileReviewPlan(ownerId: string, current: Required<TodayPlanDay>, stored: Required<TodayPlanDay> | null): Required<TodayPlanDay> {
  if (!stored || stored.dayKey !== current.dayKey) return current;
  const pending = pendingFor(ownerId, current.dayKey);
  if (!pending) return { ...stored, completedIds: current.completedIds };
  const stamp = planStamp(stored);
  if (stamp === pending.observed) return current;
  // A genuinely new remote plan takes precedence for everything except local
  // pin additions/removals that failed to persist. Satisfied deltas retire.
  const remote = new Set(stored.orderedIds);
  for (const id of pending.added) if (remote.has(id)) pending.added.delete(id);
  for (const id of pending.removed) if (!remote.has(id)) pending.removed.delete(id);
  pending.observed = stamp;
  const orderedIds = [...stored.orderedIds.filter((id) => !pending.removed.has(id)), ...pending.added];
  return {
    ...stored,
    orderedIds: [...new Set(orderedIds)],
    displayOrder: stored.displayOrder.filter((id) => !pending.removed.has(id)),
    carry: stored.carry.filter((id) => !pending.added.has(id)),
    completedIds: current.completedIds,
  };
}

function loadOwnerPlan(ownerId: string): Required<TodayPlanDay> {
  const plan = rollDay(readPlan(planKey(ownerId)) ?? emptyPlan());
  return { ...plan, completedIds: readReceipts(ownerId, plan.dayKey, true) ?? [] };
}

export const useTodayPlanStore = create<TodayPlanState>()((set, get) => {
  const save = (plan: TodayPlanDay, previous = rollDay(get())) => {
    const { ownerId } = get();
    const diskBefore = ownerId ? readPlan(planKey(ownerId)) : null;
    const observed = planStamp(diskBefore);
    set(plan);
    if (!ownerId) return;
    if (writePlan(planKey(ownerId), plan)) {
      pendingPins = null;
      return;
    }
    const pending = pendingFor(ownerId, plan.dayKey) ?? {
      ownerId, day: plan.dayKey, observed, added: new Set<string>(), removed: new Set<string>(),
    };
    const before = new Set(previous.orderedIds);
    const after = new Set(plan.orderedIds);
    for (const id of after) if (!before.has(id)) {
      pending.removed.delete(id);
      pending.added.add(id);
    }
    for (const id of before) if (!after.has(id)) {
      if (!pending.added.delete(id) || diskBefore?.orderedIds.includes(id)) pending.removed.add(id);
    }
    pending.observed = observed;
    pendingPins = pending;
  };
  return {
    ...emptyPlan(),
    ownerId: undefined,
    pendingFocusTaskId: null,
    setOwner: (ownerId) => {
      if (ownerId === get().ownerId) return;
      pendingPins = null;
      set({
        ...(ownerId ? loadOwnerPlan(ownerId) : emptyPlan()),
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
    pinReviewTasks: (ownerId, day, ids) => {
      if (!ownerId || get().ownerId !== ownerId || useShellStore.getState().user?.id !== ownerId || day !== todayKey()) return null;
      // Apply the selection against the current account/day and current rows,
      // not the snapshot displayed when the review opened.
      const rolled = rollDay(get());
      const stored = readPlan(planKey(ownerId));
      // A newer same-day plan in another tab may precede its storage event.
      const base = reconcileReviewPlan(ownerId, rolled, stored);
      const tasks = useTasksStore.getState().tasks.filter((task) => task.user_id === ownerId);
      const planned = new Set(resolveTodayTasks(tasks, base).map((task) => task.id));
      const eligible = new Set(tasks.filter((task) => !task.completed).map((task) => task.id));
      const added = [...new Set(ids)].filter((id) => eligible.has(id) && !planned.has(id));
      if (!added.length) return 0;
      const included = new Set(added);
      save({
        ...base,
        orderedIds: [...new Set([...base.orderedIds, ...added])],
        carry: base.carry.filter((id) => !included.has(id)),
      }, base);
      completeOnboardingTip("plan-today");
      return added.length;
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
      const ownerId = get().ownerId;
      if (!ownerId || task.user_id !== ownerId || actionDay !== todayKey()) return;
      const plan = rollDay(get());
      const key = `${receiptPrefix(ownerId)}${actionDay}:${task.id}`;
      const fallback = new Set(plan.completedIds);
      if (completed) fallback.add(task.id);
      else fallback.delete(task.id);
      try {
        if (completed) localStorage.setItem(key, "1");
        else localStorage.removeItem(key);
        const completedIds = readReceipts(ownerId, actionDay);
        if (completedIds) { set({ ...plan, completedIds }); return; }
      } catch {
        // Keep working locally if browser storage is unavailable.
      }
      set({ ...plan, completedIds: [...fallback] });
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
  const state = useTodayPlanStore.getState();
  const { ownerId } = state;
  if (!ownerId) return;
  if (event.key === planKey(ownerId)) {
    const stored = readPlan(planKey(ownerId));
    const current = rollDay(state);
    if (pendingFor(ownerId, current.dayKey) && stored?.dayKey === current.dayKey) {
      const merged = reconcileReviewPlan(ownerId, current, stored);
      useTodayPlanStore.setState({ ...merged, completedIds: readReceipts(ownerId, merged.dayKey, true) ?? merged.completedIds });
    } else {
      // An explicit remote clear or day change ends the pending local scope.
      pendingPins = null;
      useTodayPlanStore.setState(loadOwnerPlan(ownerId));
    }
  } else if (event.key?.startsWith(receiptPrefix(ownerId))) {
    const plan = rollDay(state);
    const completedIds = readReceipts(ownerId, plan.dayKey);
    if (completedIds) useTodayPlanStore.setState({ ...plan, completedIds });
  }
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
