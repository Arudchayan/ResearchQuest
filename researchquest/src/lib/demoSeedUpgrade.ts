/**
 * The demo is stored once a visitor's browser writes to it, so a replaced sample
 * library would otherwise stay until Reset. A stored copy is swapped only when
 * everything a visitor can edit still matches a previously shipped seed; any
 * difference, however small, keeps their copy.
 */
type Row = Record<string, unknown>;

/** Fingerprints of earlier seeds, taken with `demoSeedFingerprint`. */
const PREVIOUS_SEEDS = new Set(["15857-fc119d27"]);

/** No control writes these: the app logs activity and grants badges by itself. */
const AUTOMATIC_TABLES = new Set(["user_profiles", "daily_logs", "research_achievements"]);
/** Running totals the app keeps. Every other profile column is the visitor's. */
const AUTOMATIC_PROFILE = new Set([
  "total_xp", "current_level", "current_streak", "longest_streak", "last_activity_date",
  "notes_count", "papers_count", "tasks_completed_count", "papers_with_insights_count",
]);
/** Seeded relative to the day of the first visit. */
const RELATIVE_DATES = new Set(["due_date", "target_date", "next_review_date", "start_date"]);
const CLOCK_FIELDS = new Set(["created_at", "updated_at", "completed_at", "at"]);

/** A quest the app suggested by itself and nobody has marked any progress on. */
function isSuggestedQuest(row: Row): boolean {
  return !String(row.id).startsWith("quest-000") && row.progress_count === 0 && row.status === "active" &&
    row.target_count === 1 && String(row.objective).startsWith('Review and enrich "');
}

export function demoSeedFingerprint(tables: Record<string, Row[]>): string {
  const anchor = Date.parse(String(tables.tasks?.find((row) => row.id === "task-0001")?.due_date));
  const canonical = (value: unknown, key: string): unknown => {
    if (CLOCK_FIELDS.has(key)) return undefined;
    if (RELATIVE_DATES.has(key) && typeof value === "string") return (Date.parse(value) - anchor) / 86_400_000;
    if (Array.isArray(value)) return value.map((item) => canonical(item, ""));
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v, k)]),
    );
  };
  const content = Object.keys(tables)
    .filter((name) => !AUTOMATIC_TABLES.has(name))
    .sort()
    .flatMap((name) => {
      const rows = (tables[name] ?? []).filter((row) => name !== "topic_quests" || !isSuggestedQuest(row));
      rows.sort((a, b) => String(a.id).localeCompare(String(b.id)));
      return rows.length ? [[name, rows.map((row) => canonical(row, ""))]] : [];
    });
  const profile = Object.entries(tables.user_profiles?.[0] ?? {}).filter(([key]) => !AUTOMATIC_PROFILE.has(key));
  const text = JSON.stringify([content, canonical(Object.fromEntries(profile), "")]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return `${text.length}-${hash.toString(16)}`;
}

/**
 * State kept under other keys that names records by ID. The current library
 * reuses IDs for other records, so an unsaved note edit, a task pinned to Today
 * or a running focus session would attach itself to the wrong one.
 */
function hasStateOnOldRecords(owner: string): boolean {
  const stored = (key: string): { orderedIds?: unknown[]; status?: string } => {
    try {
      return (JSON.parse(localStorage.getItem(key) ?? "null") as { state?: object } | null)?.state ?? {};
    } catch {
      return {};
    }
  };
  // The draft of a brand new note names no record, so it survives a swap.
  const drafts = `rq:note-draft:${owner}:`;
  const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? "");
  return keys.some((key) => key.startsWith(drafts) && key !== `${drafts}compose`) ||
    (stored(`researchquest-today-plan:${encodeURIComponent(owner)}`).orderedIds?.length ?? 0) > 0 ||
    ["running", "paused"].includes(stored("researchquest-focus-timer").status ?? "");
}

export function isUntouchedPreviousSeed(tables: Record<string, Row[]>): boolean {
  const intact = Object.values(tables).every(
    (rows) => Array.isArray(rows) && rows.every((row) => row !== null && typeof row === "object"),
  );
  return intact && PREVIOUS_SEEDS.has(demoSeedFingerprint(tables)) &&
    !hasStateOnOldRecords(String(tables.user_profiles?.[0]?.id));
}
