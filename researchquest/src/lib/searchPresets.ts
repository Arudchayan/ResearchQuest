/** Explicit, account-keyed browser-local presets. No result content or network writes. */
export const SEARCH_PRESET_TYPES = ["all", "note", "paper", "idea", "task", "open", "completed", "topic"] as const;
export type SearchPresetType = typeof SEARCH_PRESET_TYPES[number];
export type SearchCriteria = {
  query: string;
  type: SearchPresetType;
  topic: string;
  recent: boolean;
  yearFrom: string;
  yearTo: string;
};
export type NewSearchPreset = SearchCriteria & { name: string };
export type SearchPreset = NewSearchPreset & { id: string };
export const MAX_SEARCH_PRESETS = 10;
export const searchPresetsKey = (userId: string) => `rq.search-presets.v1:${userId}`;
const year = (value: unknown): value is string => typeof value === "string" && (value === "" || /^\d{4}$/.test(value));

function validCriteria(value: unknown): value is NewSearchPreset {
  if (!value || typeof value !== "object") return false;
  const p = value as Partial<NewSearchPreset>;
  return typeof p.name === "string" && p.name === p.name.trim() && p.name.length > 0 && p.name.length <= 60 &&
    typeof p.query === "string" && p.query === p.query.trim() && p.query.length > 0 && p.query.length <= 512 &&
    SEARCH_PRESET_TYPES.includes(p.type as SearchPresetType) &&
    typeof p.topic === "string" && p.topic.length <= 100 && typeof p.recent === "boolean" &&
    year(p.yearFrom) && year(p.yearTo) &&
    (p.type === "paper" || (!p.yearFrom && !p.yearTo));
}

function read(userId: string): SearchPreset[] {
  const raw = localStorage.getItem(searchPresetsKey(userId));
  let data: unknown;
  try { data = JSON.parse(raw ?? "[]"); } catch { return []; }
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const ids = new Set<string>();
  return data.filter((p): p is SearchPreset => {
    if (!validCriteria(p)) return false;
    const id = (p as Partial<SearchPreset>).id;
    if (typeof id !== "string" || !id || id.length > 100 || ids.has(id) || seen.has(p.name.toLowerCase())) return false;
    seen.add(p.name.toLowerCase());
    ids.add(id);
    return true;
  }).slice(0, MAX_SEARCH_PRESETS).map(({ id, name, query, type, topic, recent, yearFrom, yearTo }) =>
    ({ id, name, query, type, topic, recent, yearFrom, yearTo }));
}

export function readSearchPresets(userId: string): SearchPreset[] {
  if (!userId) return [];
  try { return read(userId); } catch { return []; }
}

type Change = { presets: SearchPreset[]; error?: never } | { presets?: never; error: string };

function change(userId: string, update: (current: SearchPreset[]) => SearchPreset[] | string): Change {
  if (!userId) return { error: "Sign in to manage saved searches." };
  try {
    const next = update(read(userId));
    if (typeof next === "string") return { error: next };
    const key = searchPresetsKey(userId);
    const expected = next.length ? JSON.stringify(next) : null;
    if (expected !== null) localStorage.setItem(key, expected);
    else localStorage.removeItem(key);
    if (localStorage.getItem(key) !== expected) throw new Error("Saved search write was not confirmed.");
    return { presets: next };
  } catch {
    return { error: "Browser storage is unavailable. Could not confirm changes to saved searches." };
  }
}

export function saveSearchPreset(userId: string, preset: NewSearchPreset): Change {
  const p = { ...preset, name: preset.name.trim(), query: preset.query.trim() };
  if (!validCriteria(p)) return { error: "Use a name of 1–60 characters and a query of 1–512 characters." };
  return change(userId, current => {
    if (current.some(item => item.name.toLowerCase() === p.name.toLowerCase())) return "That name is already saved. Choose a different name.";
    if (current.length >= MAX_SEARCH_PRESETS) return "Delete a saved search before adding another (limit 10).";
    return [...current, { ...p, id: crypto.randomUUID() }];
  });
}

export function deleteSearchPreset(userId: string, id: string): Change {
  return change(userId, current => current.some(p => p.id === id)
    ? current.filter(p => p.id !== id)
    : "This saved search is no longer available.");
}

/** Called on deliberate sign-out, account deletion and demo reset. */
export function clearSearchPresets(userId: string): boolean {
  if (!userId) return true;
  try {
    const key = searchPresetsKey(userId);
    localStorage.removeItem(key);
    return localStorage.getItem(key) === null;
  } catch { return false; }
}
