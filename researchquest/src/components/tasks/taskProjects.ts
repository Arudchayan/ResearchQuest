export type ProjectChoice = { id: string; name: string };

/** Maps project ids to display names. */
export function projectLabels(projects: readonly ProjectChoice[]): Map<string, string> {
  return new Map(projects.map((project) => [project.id, project.name.trim()]));
}

/** Label for a stored project id, including ids that no longer resolve. */
export function projectLabel(labels: ReadonlyMap<string, string>, id: string): string {
  return labels.get(id) ?? `Unknown project (${id.slice(0, 8)})`;
}
