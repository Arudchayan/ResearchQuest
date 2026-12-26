import { useShallow } from "zustand/react/shallow";

import { useLocalDayKey } from "../../../hooks/useLocalDayKey";
import type { AppView } from "../../../lib/router";
import { useAppStore } from "../../../store/appStore";
import { useLibraryPagingStore } from "../../../store/libraryPagingStore";
import { resolveTodayTasks, useTodayPlanStore } from "../../../store/todayPlanStore";

export interface NavCount {
  /** "7", or "200+" while older records have not been loaded. */
  text: string;
  /** The same, as a phrase: "7 papers". */
  description: string;
}

/** How much is behind each destination. Nothing for an empty one, or one with no useful number. */
export function useNavCounts(): Partial<Record<AppView, NavCount>> {
  // The plan rolls over at midnight, and so does its number.
  useLocalDayKey();
  const plan = useTodayPlanStore(useShallow(({ dayKey, orderedIds, displayOrder }) => ({ dayKey, orderedIds, displayOrder })));
  const counts = useAppStore(useShallow((state) => ({
    dashboard: resolveTodayTasks(state.tasks, plan).length,
    tasks: state.tasks.filter((task) => !task.completed).length,
    papers: state.papers.length,
    notes: state.notes.length,
    ideas: state.ideas.filter((idea) => !idea.archived_at).length,
    topics: state.topics.length,
  })));
  const partial = useLibraryPagingStore(useShallow((state) => ({
    papers: state.pages.papers?.done === false,
    notes: state.pages.notes?.done === false,
    ideas: state.pages.ideas?.done === false,
  })));

  const nouns = {
    dashboard: ["task planned today", "tasks planned today"],
    tasks: ["open task", "open tasks"],
    papers: ["paper", "papers"],
    notes: ["note", "notes"],
    ideas: ["idea", "ideas"],
    topics: ["topic", "topics"],
  } as const;
  const result: Partial<Record<AppView, NavCount>> = {};
  for (const [view, [one, many]] of Object.entries(nouns) as [keyof typeof nouns, readonly [string, string]][]) {
    const count = counts[view];
    if (count === 0) continue;
    const text = `${count.toLocaleString()}${view in partial && partial[view as keyof typeof partial] ? "+" : ""}`;
    result[view] = { text, description: `${text} ${text === "1" ? one : many}` };
  }
  return result;
}
