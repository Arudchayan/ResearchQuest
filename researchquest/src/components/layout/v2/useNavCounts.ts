import { useShallow } from "zustand/react/shallow";

import { useLocalDayKey } from "../../../hooks/useLocalDayKey";
import { useRecordCount } from "../../../hooks/useRecordCount";
import type { AppView } from "../../../lib/router";
import { useAppStore } from "../../../store/appStore";
import { resolveTodayTasks, useTodayPlanStore } from "../../../store/todayPlanStore";

export interface NavCount {
  /** "7", or "100+" while older records have not been loaded. */
  text: string;
  /** The same, as a phrase: "7 papers". */
  description: string;
}

/** How much is behind each destination. Nothing for an empty one, or while the number is not known. */
export function useNavCounts(): Partial<Record<AppView, NavCount>> {
  // The plan rolls over at midnight, and so does its number.
  useLocalDayKey();
  const plan = useTodayPlanStore(useShallow(({ dayKey, orderedIds, displayOrder }) => ({ dayKey, orderedIds, displayOrder })));
  const loaded = useAppStore(useShallow((state) => ({
    planned: resolveTodayTasks(state.tasks, plan).length,
    open: state.tasks.filter((task) => !task.completed).length,
    papers: state.papers.length,
    notes: state.notes.length,
    ideas: state.ideas.filter((idea) => !idea.archived_at).length,
    topics: state.topics.length,
  })));
  // Only completed tasks arrive in pages, so the open ones are always all there.
  const tasksKnown = useRecordCount("tasks", 0) !== null;
  const counts = {
    dashboard: [tasksKnown ? loaded.planned.toLocaleString() : null, "task planned today", "tasks planned today"],
    tasks: [tasksKnown ? loaded.open.toLocaleString() : null, "open task", "open tasks"],
    papers: [useRecordCount("papers", loaded.papers), "paper", "papers"],
    notes: [useRecordCount("notes", loaded.notes), "note", "notes"],
    ideas: [useRecordCount("ideas", loaded.ideas), "idea", "ideas"],
    topics: [useRecordCount("topics", loaded.topics), "topic", "topics"],
  } satisfies Partial<Record<AppView, [string | null, string, string]>>;

  const result: Partial<Record<AppView, NavCount>> = {};
  for (const [view, [text, one, many]] of Object.entries(counts) as [keyof typeof counts, [string | null, string, string]][]) {
    if (text && text !== "0") result[view] = { text, description: `${text} ${text === "1" ? one : many}` };
  }
  return result;
}
