export const LEGACY_ENTITY_KEYS = ["notes", "papers", "ideas", "tasks", "topics"] as const;
export const ENTITY_KEYS = [...LEGACY_ENTITY_KEYS, "researchGoals"] as const;
export type EntityKey = (typeof ENTITY_KEYS)[number];
export type Selection = Record<EntityKey, boolean>;
/** `null` means the count could not be read, never zero. */
export type Counts = Record<EntityKey, number | null>;

export const labels: Record<EntityKey, string> = { notes: "Notes", papers: "Papers", ideas: "Ideas", tasks: "Tasks", topics: "Topics", researchGoals: "Research goals" };

export const countLabel = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;
