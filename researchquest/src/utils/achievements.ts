/**
 * Versioned badge catalogue. The server is the source of truth: the
 * `grant_achievements` RPC (supabase/migrations/1796913500_grant_achievements.sql)
 * holds the same types, titles, descriptions, XP and rules, and is the only
 * writer of earned rows. Keep this list, its order and the version in sync
 * with that migration (src/test/supabase/achievements.test.ts checks it).
 */
export const ACHIEVEMENT_CATALOGUE_VERSION = 2;

export type AchievementRule =
  | { key: "papers"; min: number }
  | { key: "insight_papers"; min: number }
  | { key: "notes"; min: number }
  | { key: "tasks_completed"; min: number }
  | { key: "focus_sessions"; min: number }
  | { key: "active_days"; min: number }
  | { key: "streak"; min: number };

export interface AchievementDefinition {
  type: string;
  title: string;
  description: string;
  /** What a locked badge still needs, shown on the profile. */
  rule: string;
  ruleKey: AchievementRule;
  xp: number;
}

/** Minimum focus-session length that counts, matching FOCUS_MIN_SESSION_MINUTES. */
export const ACHIEVEMENT_FOCUS_MIN_SECONDS = 25 * 60;

export const ACHIEVEMENT_CATALOGUE: readonly AchievementDefinition[] = [
  { type: "first_paper", title: "First Paper", description: "Added your first research paper",
    rule: "Add a paper to your library", ruleKey: { key: "papers", min: 1 }, xp: 50 },
  { type: "research_streak_7", title: "Research Streak", description: "7 days consecutive research activity",
    rule: "Keep a 7-day research streak", ruleKey: { key: "streak", min: 7 }, xp: 100 },
  { type: "note_master", title: "Note Master", description: "Written 50 notes",
    rule: "Write 50 notes", ruleKey: { key: "notes", min: 50 }, xp: 200 },
  { type: "task_warrior", title: "Task Warrior", description: "Completed 25 tasks",
    rule: "Complete 25 tasks", ruleKey: { key: "tasks_completed", min: 25 }, xp: 150 },
  { type: "insight_collector", title: "Insight Collector", description: "Added insights from 10 papers",
    rule: "Add key insights to 10 papers", ruleKey: { key: "insight_papers", min: 10 }, xp: 120 },
  { type: "first_note", title: "First Note", description: "Wrote your first note",
    rule: "Write a note", ruleKey: { key: "notes", min: 1 }, xp: 20 },
  { type: "note_taker_10", title: "Note Taker", description: "Written 10 notes",
    rule: "Write 10 notes", ruleKey: { key: "notes", min: 10 }, xp: 50 },
  { type: "first_task_done", title: "Task Starter", description: "Completed your first task",
    rule: "Complete a task", ruleKey: { key: "tasks_completed", min: 1 }, xp: 20 },
  { type: "library_builder_25", title: "Library Builder", description: "Added 25 research papers",
    rule: "Add 25 papers to your library", ruleKey: { key: "papers", min: 25 }, xp: 100 },
  { type: "first_focus", title: "Deep Focus", description: "Completed a 25-minute focus session",
    rule: "Finish a focus session of 25 minutes or more", ruleKey: { key: "focus_sessions", min: 1 }, xp: 25 },
  { type: "focus_regular_5", title: "Focus Regular", description: "Completed 5 focus sessions",
    rule: "Finish 5 focus sessions of 25 minutes or more", ruleKey: { key: "focus_sessions", min: 5 }, xp: 75 },
  { type: "active_days_30", title: "Dedicated Researcher", description: "Earned XP on 30 different days",
    rule: "Earn XP on 30 different days", ruleKey: { key: "active_days", min: 30 }, xp: 150 },
];

export const ACHIEVEMENT_TYPES: ReadonlySet<string> = new Set(ACHIEVEMENT_CATALOGUE.map(({ type }) => type));

export type AchievementCounts = Record<AchievementRule["key"], number>;

/** Types whose rule is met by `counts`, in catalogue order. */
export function eligibleAchievements(counts: AchievementCounts): string[] {
  return ACHIEVEMENT_CATALOGUE
    .filter(({ ruleKey }) => (counts[ruleKey.key] ?? 0) >= ruleKey.min)
    .map(({ type }) => type);
}
