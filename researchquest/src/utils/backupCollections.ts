export const backupTables = {
  notes: "notes", papers: "papers", ideas: "ideas", tasks: "tasks", topics: "topics",
  topicNotes: "topic_notes", topicPapers: "topic_papers", topicIdeas: "topic_ideas", topicQuests: "topic_quests",
} as const;

export const backupCollections = Object.keys(backupTables) as (keyof typeof backupTables)[];
