import { compareNewestLibraryRows, type LibraryContinuation } from "./libraryContinuation";

/**
 * One rule decides which copy of a record the user sees, whether the copy came
 * from a realtime event, a list read or a save response:
 *
 * 1. Copies are ordered by the revision the database assigned (`updated_at`,
 *    to the microsecond). An older copy never replaces a newer one.
 * 2. While a save is in flight the visible row is a local draft stamped by this
 *    device's clock, so it cannot be ordered. Server copies wait and are
 *    replayed through rule 1 when the save settles.
 */

/** True when `copy` is an older revision of the same record than `seen`. */
export function isStaleRow(copy: LibraryContinuation, seen: LibraryContinuation): boolean {
  return compareNewestLibraryRows(copy, seen) > 0;
}

const saves = new Map<string, { pending: number; replays: (() => void)[] }>();

export function beginSave(id: string): void {
  const save = saves.get(id);
  if (save) save.pending += 1;
  else saves.set(id, { pending: 1, replays: [] });
}

/** Call after the save's own result has been applied to the visible row. */
export function endSave(id: string): void {
  const save = saves.get(id);
  if (!save || --save.pending > 0) return;
  saves.delete(id);
  save.replays.forEach((replay) => replay());
}

export function isSaving(id: string): boolean {
  return saves.has(id);
}

/** Queue `replay` until the record's saves settle. False when none is in flight. */
export function deferUntilSaved(id: string, replay: () => void): boolean {
  return Boolean(saves.get(id)?.replays.push(replay));
}

/** The records on screen belong to another account now. */
export function forgetSaves(): void {
  saves.clear();
}
