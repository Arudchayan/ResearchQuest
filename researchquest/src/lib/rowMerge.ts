/**
 * Field-level three-way merge for one stored row.
 *
 * `mine` is what this device wants to store, `known` is what it had seen when
 * the user made the edit, and `theirs` is what the database holds now. A field
 * only the user changed is kept, a field only the other side changed is left
 * alone, and a field both changed is a conflict nobody but the user can settle.
 */
export interface Fields {
  [column: string]: unknown;
  title?: string;
  name?: string;
  markdown_body?: string;
  doi?: string | null;
}

/** Lists of independent entries, where two devices adding different ones agree. */
const SET_FIELDS = new Set([
  "tags", "topic_ids", "linked_entity_ids", "linked_note_ids", "linked_paper_ids", "access_links",
]);
/** Objects whose keys are edited independently. */
const MAP_FIELDS = new Set(["evidence_annotations"]);

const isBlank = (value: unknown) => value === undefined || value === null || value === "";

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value !== "object" || value === null) return value;
  // jsonb does not keep the key order it was sent.
  return Object.fromEntries(
    Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, item]) => [key, canonical(item)]),
  );
}

/** Whether two copies of a field say the same thing, however each was spelled. */
export function sameField(key: string, a: unknown, b: unknown): boolean {
  if (a === b || (isBlank(a) && isBlank(b))) return true;
  if (typeof a === "string" && typeof b === "string") {
    // `...Z` and `...+00:00` are one instant; a calendar day is only itself.
    return key.endsWith("_at") && Date.parse(a) === Date.parse(b);
  }
  if (typeof a !== "object" || typeof b !== "object") return false;
  if (SET_FIELDS.has(key) || MAP_FIELDS.has(key)) {
    a ??= SET_FIELDS.has(key) ? [] : {};
    b ??= SET_FIELDS.has(key) ? [] : {};
  }
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const map = (value: unknown): Fields =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Fields) : {};

function mergeSet(mine: unknown, base: unknown, theirs: unknown): unknown[] {
  const [wanted, before, stored] = [list(mine), list(base), list(theirs)];
  // Entries can be objects, such as a link with its label.
  const has = (items: unknown[], item: unknown) => items.some((other) => sameField("", other, item));
  const kept = stored.filter((item) => has(wanted, item) || !has(before, item));
  return [...kept, ...wanted.filter((item) => !has(before, item) && !has(kept, item))];
}

/** Null when one entry was changed both here and elsewhere. */
function mergeMap(mine: unknown, base: unknown, theirs: unknown): Fields | null {
  const [wanted, before, stored] = [map(mine), map(base), map(theirs)];
  const merged = { ...stored };
  for (const key of new Set([...Object.keys(wanted), ...Object.keys(before)])) {
    if (sameField(key, wanted[key], before[key]) || sameField(key, wanted[key], stored[key])) continue;
    if (!sameField(key, stored[key], before[key])) return null;
    if (key in wanted) merged[key] = wanted[key];
    else delete merged[key];
  }
  return merged;
}

/**
 * The fields to write so `theirs` ends up with the user's edit, and the names
 * of the ones that clash. `known` lists the copies the user can have edited
 * from, starting with the one on screen; empty when the record was not loaded.
 */
export function mergeFields(
  mine: Fields,
  known: readonly Fields[],
  theirs: Fields,
): { fields: Fields; conflicts: string[] } {
  const fields: Fields = {};
  const conflicts: string[] = [];
  for (const [key, value] of Object.entries(mine)) {
    if (value === undefined || sameField(key, value, theirs[key])) continue;
    if (known.some((copy) => key in copy && sameField(key, copy[key], theirs[key]))) {
      fields[key] = value;
      continue;
    }
    const base = known[0]?.[key];
    // Sent along with a form, but not what the user edited.
    if (known.length > 0 && sameField(key, value, base)) continue;
    const merged = SET_FIELDS.has(key) ? mergeSet(value, base, theirs[key])
      : MAP_FIELDS.has(key) ? mergeMap(value, base, theirs[key]) : null;
    if (merged) {
      if (!sameField(key, merged, theirs[key])) fields[key] = merged;
    } else if (known.length === 0) fields[key] = value;
    else conflicts.push(key);
  }
  return { fields, conflicts };
}
