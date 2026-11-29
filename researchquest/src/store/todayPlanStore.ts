// Today = checklist view only. This store owns the user's manual Today
// ordering/pinning for the current calendar day. It is not a data authority:
// due dates live on tasks, XP aggregates live in the shell store.
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { parseDateInput, todayKey } from "../utils/time";
import type { Task } from "../types/database";
import { completeOnboardingTip } from "./onboardingTipsStore";

interface TodayPlanDay {
  dayKey: string;
  // Keep the persisted field name for older plans; these IDs are manual pins.
  orderedIds: string[];
  displayOrder: string[];
}

interface TodayPlanState extends TodayPlanDay {
  pendingFocusTaskId: string | null;
  pin: (id: string) => void;
  unpin: (id: string) => void;
  setDisplayOrder: (ids: string[]) => void;
  setPendingFocusTaskId: (id: string | null) => void;
  consumePendingFocusTaskId: () => string | null;
}

function rollDay({ dayKey, orderedIds, displayOrder }: TodayPlanDay): TodayPlanDay {
  const today = todayKey();
  return dayKey === today
    ? { dayKey, orderedIds, displayOrder }
    : { dayKey: today, orderedIds: [], displayOrder: [] };
}

export const useTodayPlanStore = create<TodayPlanState>()(
  persist(
    (set, get) => ({
      dayKey: todayKey(),
      orderedIds: [],
      displayOrder: [],
      pendingFocusTaskId: null,
      pin: (id) => {
        const rolled = rollDay(get());
        if (rolled.orderedIds.includes(id)) {
          set(rolled);
          return;
        }
        set({ ...rolled, orderedIds: [...rolled.orderedIds, id] });
        completeOnboardingTip("plan-today");
      },
      unpin: (id) => {
        const rolled = rollDay(get());
        set({
          ...rolled,
          orderedIds: rolled.orderedIds.filter((itemId) => itemId !== id),
          displayOrder: rolled.displayOrder.filter((itemId) => itemId !== id),
        });
      },
      setDisplayOrder: (ids) =>
        set({ ...rollDay(get()), displayOrder: [...new Set(ids)] }),
      setPendingFocusTaskId: (pendingFocusTaskId) => set({ pendingFocusTaskId }),
      consumePendingFocusTaskId: () => {
        const id = get().pendingFocusTaskId;
        if (id) set({ pendingFocusTaskId: null });
        return id;
      },
    }),
    {
      name: "researchquest-today-plan",
      partialize: (state) => ({
        dayKey: state.dayKey,
        orderedIds: state.orderedIds,
        displayOrder: state.displayOrder,
      }),
    },
  ),
);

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
