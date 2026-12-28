import { backupTables } from "./backupCollections";
import { md5 } from "./md5";

interface Row {
  readonly [column: string]: unknown;
  readonly id?: unknown;
  readonly user_id?: unknown;
}

/** Projects and Milestones keep their IDs here: their restore function maps them. */
const RESTORED_WITH_OWN_IDS = { researchProjects: "rq-project", researchMilestones: "rq-milestone" } as const;
const COLLECTIONS = [...Object.keys(backupTables), "researchGoals"];

/** A record ID, alone or inside a link in a note. */
const ID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[\w-]+/gi;

const uuid = (hex: string) => hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");

function newIds(backup: object, userId: string): Map<string, string> {
  const ids = new Map<string, string>();
  const profile = (backup as { user?: { id?: unknown } | null }).user?.id;
  const add = (key: string, kind: string) => {
    const rows = (backup as Record<string, unknown>)[key];
    if (!Array.isArray(rows)) return;
    for (const row of rows as (Row | null)[]) {
      const owner = row?.user_id ?? profile;
      if (typeof row?.id !== "string" || typeof owner !== "string" || owner === userId) continue;
      const id = row.id.toLowerCase();
      ids.set(id, uuid(md5(`${kind}:${userId}:${owner.toLowerCase()}:${id}`)));
      ids.set(owner.toLowerCase(), userId);
    }
  };
  COLLECTIONS.forEach((key) => add(key, "rq-record"));
  Object.entries(RESTORED_WITH_OWN_IDS).forEach(([key, kind]) => add(key, kind));
  return ids;
}

/**
 * A backup made by another account, as records of this one.
 *
 * IDs are unique across accounts, so while the first account exists its records
 * cannot be stored again under the same ones. Each gets an ID derived from both
 * accounts, so restoring the file twice adds nothing the second time, and every
 * mention of an ID in the file changes with it: links between records, evidence
 * notes, and links written in text. The account's own backups are returned as
 * they are.
 */
export function toOwnBackup<T extends object>(backup: T, userId: string): T {
  const ids = newIds(backup, userId);
  if (ids.size === 0) return backup;
  const text = (value: string) => value.replace(ID, (found) => ids.get(found.toLowerCase()) ?? found);
  const convert = (value: unknown): unknown => {
    if (typeof value === "string") return text(value);
    if (Array.isArray(value)) return value.map(convert);
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [text(key), convert(item)]));
  };
  return {
    ...backup,
    ...Object.fromEntries(COLLECTIONS.filter((key) => key in backup).map((key) => [key, convert((backup as Row)[key])])),
  };
}
