export type ProjectChoice = { id: string; name: string };

/** Maps project ids to display names. */
export function projectLabels(projects: readonly ProjectChoice[]): Map<string, string> {
  return new Map(projects.map((project) => [project.id, project.name.trim()]));
}

/** Label for a stored project id, including ids that no longer resolve. */
export function projectLabel(labels: ReadonlyMap<string, string>, id: string): string {
  return labels.get(id) ?? `Unknown project (${id.slice(0, 8)})`;
}

/** Display-only labels for the two task project selects.
 * Use the complete project list even if a filter shows only projects in use.
 * Native option text collapses whitespace, so count matches as they appear.
 */
export function projectOptionLabels(labels: ReadonlyMap<string, string>): Map<string, string> {
  const visible = (name: string) => name.trim().replace(/\s+/g, " ");
  const counts = new Map<string, number>([["No project", 1], ["All projects", 1]]);
  const prefixes = new Map<string, number>();
  for (const [id, name] of labels) {
    const key = visible(name);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const prefix = id.slice(0, 8);
    prefixes.set(prefix, (prefixes.get(prefix) ?? 0) + 1);
  }
  const result = new Map(labels);
  const used = new Set(counts.keys());
  // Stable across project list order, including a real name that looks like a suffix.
  for (const id of [...labels.keys()].sort()) {
    const name = labels.get(id)!;
    if ((counts.get(visible(name)) ?? 0) < 2) continue;
    const prefix = id.slice(0, 8);
    const suffix = prefixes.get(prefix) === 1 ? prefix : id;
    let option = `${name} · ${suffix}`;
    if (used.has(visible(option))) option = `${name} · ${id}`;
    while (used.has(visible(option))) option += ` · ${id}`;
    used.add(visible(option));
    result.set(id, option);
  }
  return result;
}
