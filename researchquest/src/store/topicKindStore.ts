import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { Topic } from "../types/database";

/**
 * A topic's kind lives on its `topics.kind` column. This local store only holds
 * values picked before that column existed, until they are copied to the account.
 */
export type TopicKind = NonNullable<Topic["kind"]>;

export const TOPIC_KINDS: TopicKind[] = ["research", "area", "subject"];

export const TOPIC_KIND_LABELS: Record<TopicKind, string> = {
  research: "Research",
  area: "Area",
  subject: "Subject",
};

/** PostgREST's answers for a column the database does not have yet. */
export function isMissingColumn(error: { code?: string } | null | undefined): boolean {
  return error?.code === "42703" || error?.code === "PGRST204";
}

export function isTopicKind(value: unknown): value is TopicKind {
  return TOPIC_KINDS.includes(value as TopicKind);
}

/** The stored kind, else a not-yet-copied local one, else Research. */
export function topicKindOf(
  topic: Pick<Topic, "id" | "kind">,
  local: Record<string, TopicKind>,
): TopicKind {
  return topic.kind ?? local[topic.id] ?? "research";
}

export interface TopicKindState {
  kinds: Record<string, TopicKind>;
  setKind: (id: string, kind: TopicKind) => void;
  kindOf: (id: string) => TopicKind;
  /** Drop all assignments. P1 Batch 3 note: a sign-out flow DOES exist
   * (Sidebar handleLogout → supabase.auth.signOut()), but Sidebar lives in
   * components/layout (owned by another crew) — call
   * useTopicKindStore.getState().clearKinds() alongside the signOut there, or
   * subscribe to the SIGNED_OUT auth event, when that file is next touched. */
  clearKinds: () => void;
}

export const useTopicKindStore = create<TopicKindState>()(
  persist(
    (set, get) => ({
      kinds: {},
      setKind: (id, kind) =>
        set((state) => ({ kinds: { ...state.kinds, [id]: kind } })),
      kindOf: (id) => get().kinds[id] ?? "research",
      clearKinds: () => set({ kinds: {} }),
    }),
    { name: "researchquest-topic-kinds" },
  ),
);
