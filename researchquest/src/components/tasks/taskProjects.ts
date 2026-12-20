export type ProjectChoice = { id: string; name: string };

/**
 * Maps project ids to display names. Projects that share a name get a short
 * id suffix so each choice stays distinguishable while the id remains the
 * stored value.
 */
export function projectLabels(projects: readonly ProjectChoice[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const project of projects) {
    const key = project.name.trim().toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const labels = new Map<string, string>();
  for (const project of projects) {
    const name = project.name.trim() || "Untitled project";
    const duplicated = (counts.get(project.name.trim().toLowerCase()) ?? 0) > 1;
    labels.set(project.id, duplicated ? `${name} (${project.id.slice(0, 8)})` : name);
  }
  return labels;
}

/** Label for a stored project id, including ids that no longer resolve. */
export function projectLabel(labels: ReadonlyMap<string, string>, id: string): string {
  return labels.get(id) ?? `Unknown project (${id.slice(0, 8)})`;
}
