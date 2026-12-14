export function validTaskSubtasks(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > 50) return false;
  const ids = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object" ||
      typeof item.id !== "string" || !item.id || [...item.id].length > 80 ||
      typeof item.title !== "string" || !item.title.trim() || [...item.title].length > 200 ||
      typeof item.done !== "boolean" || ids.has(item.id)) return false;
    ids.add(item.id);
  }
  return true;
}
