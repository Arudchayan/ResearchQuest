/**
 * The demo is stored once a visitor's browser writes to it, so a replaced sample
 * library would otherwise stay until Reset. A stored copy is swapped only when
 * everything a visitor can edit still matches a previously shipped seed; any
 * difference, however small, keeps their copy.
 */
type Row = Record<string, unknown>;

/** Fingerprints of earlier seeds, taken with `demoSeedFingerprint`. */
const PREVIOUS_SEEDS = new Set(["15299-8c77b9b2"]);

/** Written by the app on its own, so they say nothing about the visitor. */
const AUTOMATIC_TABLES = new Set(["user_profiles", "daily_logs", "research_achievements", "topic_quests"]);
const PREFERENCES = ["username", "theme_preference", "rest_days", "auto_create_reading_tasks"];
/** Seeded relative to the day of the first visit. */
const RELATIVE_DATES = new Set(["due_date", "target_date", "next_review_date", "start_date"]);
const CLOCK_FIELDS = new Set(["created_at", "updated_at", "completed_at", "at"]);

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
    .filter((name) => !AUTOMATIC_TABLES.has(name) && (tables[name] ?? []).length > 0)
    .sort()
    .map((name) => [
      name,
      [...tables[name]!].sort((a, b) => String(a.id).localeCompare(String(b.id))).map((row) => canonical(row, "")),
    ]);
  const profile = tables.user_profiles?.[0];
  const text = JSON.stringify([content, PREFERENCES.map((field) => profile?.[field])]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return `${text.length}-${hash.toString(16)}`;
}

export function isUntouchedPreviousSeed(tables: Record<string, Row[]>): boolean {
  const intact = Object.values(tables).every(
    (rows) => Array.isArray(rows) && rows.every((row) => row !== null && typeof row === "object"),
  );
  return intact && PREVIOUS_SEEDS.has(demoSeedFingerprint(tables));
}
