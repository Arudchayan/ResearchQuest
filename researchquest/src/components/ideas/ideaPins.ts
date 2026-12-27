import { toast } from "sonner";

import type { useIdeas } from "../../hooks/useIdeas";
import type { Idea } from "../../types/database";

const MAX_PINNED = 5;

/** An idea's place among the pinned ones. An archived idea keeps its place, and has none until it is back. */
export const pinOf = ({ pin_order: order, archived_at: archived }: Idea): number | null =>
  typeof order === "number" && !archived ? order : null;

/** Pinned ideas in the order they were given. */
export const pinnedIdeas = (ideas: readonly Idea[]): Idea[] =>
  ideas.filter((idea) => pinOf(idea) !== null).sort((a, b) => pinOf(a)! - pinOf(b)!);

export function ideaPins(ideas: readonly Idea[], updateIdea: ReturnType<typeof useIdeas>["updateIdea"]) {
  const pinned = pinnedIdeas(ideas);
  const place = (idea: Idea, order: number | null) => updateIdea(idea.id, { pin_order: order }, idea.stage);
  return {
    pinned,
    toggle: (idea: Idea) => {
      if (pinOf(idea) !== null) return void place(idea, null);
      if (pinned.length >= MAX_PINNED) return void toast.error(`Up to ${MAX_PINNED} ideas can be pinned. Unpin one first.`);
      void place(idea, Math.max(-1, ...pinned.map((other) => pinOf(other)!)) + 1);
    },
    /** Trades places with the pinned idea before or after it. */
    shift: (idea: Idea, by: -1 | 1) => {
      const other = pinned[pinned.findIndex(({ id }) => id === idea.id) + by];
      if (!other) return;
      void place(idea, pinOf(other));
      void place(other, pinOf(idea));
    },
  };
}
export type IdeaPins = ReturnType<typeof ideaPins>;
