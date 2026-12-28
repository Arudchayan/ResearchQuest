import { supabase } from "../lib/supabase";
import { jsonbBytes } from "./jsonbBytes";

/** Rows per table, parents before the records that refer to them. */
export type RestorePlan = Record<string, Record<string, unknown>[]>;
export type TableCounts = { added: number; alreadyPresent: number; notRestored?: number };
export interface RestoredPart {
  imported: number;
  skipped: number;
  notRestored: number;
  tables: Record<string, TableCounts>;
}

/**
 * How much one call restores. The function takes up to 20 MiB, but it
 * stored 0.6 to 1 MiB a second when measured, and Supabase usually stops a
 * request after 8 seconds.
 */
export const RESTORE_CALL_BYTES = 2 * 1024 * 1024;

/** As few parts as fit the limit, in order, so a link never comes before its records. */
export function splitPlan(plan: RestorePlan, limit = RESTORE_CALL_BYTES): RestorePlan[] {
  // The table names and brackets around the rows.
  const empty = jsonbBytes(Object.fromEntries(Object.keys(plan).map((table) => [table, []])));
  let size = empty;
  let part: RestorePlan = {};
  const parts = [part];
  for (const [table, rows] of Object.entries(plan)) {
    for (const row of rows) {
      const bytes = jsonbBytes(row) + 2;
      if (size + bytes > limit && size > empty) {
        part = {};
        parts.push(part);
        size = empty;
      }
      size += bytes;
      (part[table] ??= []).push(row);
    }
  }
  return parts.length > 1 ? parts : [plan];
}

/** `rolled-back`: the database kept nothing of the failed part. `unconfirmed`: it did not say. */
export class RestoreFailure extends Error {
  constructor(readonly outcome: "rolled-back" | "unconfirmed", message: string) {
    super(message);
  }
}

const TIMED_OUT = "57014";
/** What the server says it did, unchecked. */
interface Receipt {
  readonly imported?: unknown;
  readonly skipped?: unknown;
  readonly notRestored?: unknown;
  readonly tables?: Readonly<Record<string, Receipt>>;
}

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;

function readReceipt(plan: RestorePlan, receipt: Receipt | null): RestoredPart {
  const { imported, skipped, notRestored = 0 } = receipt ?? {};
  const expected = Object.values(plan).reduce((sum, rows) => sum + rows.length, 0);
  if (!isCount(imported) || !isCount(skipped) || !isCount(notRestored) || imported + skipped + notRestored !== expected) {
    throw new RestoreFailure("unconfirmed", "The server did not return the number of restored records.");
  }
  return {
    imported, skipped, notRestored,
    tables: Object.fromEntries(Object.entries(plan).flatMap(([table, rows]) => {
      const entry = rows.length ? receipt?.tables?.[table] : undefined;
      return entry ? [[table, {
        added: Number(entry.imported), alreadyPresent: Number(entry.skipped),
        ...(entry.notRestored ? { notRestored: Number(entry.notRestored) } : {}),
      }]] : [];
    })),
  };
}

/**
 * Restore in parts, each stored whole or not at all. Only a small backup is one
 * part, so a failure can leave the earlier parts stored. Rows already stored are
 * skipped, so the same backup can then be restored again to add the rest.
 *
 * Returns false when the database has no restore function yet.
 */
export async function restoreWorkspace(plan: RestorePlan, onStored: (part: RestoredPart) => void): Promise<boolean> {
  const queue = splitPlan(plan);
  for (let part = queue.shift(); part; part = queue.shift()) {
    const { data, error } = await Promise.resolve(supabase.rpc("restore_workspace_backup", { p_data: part }))
      .catch((reason: unknown) => { throw new RestoreFailure("unconfirmed", String(reason)); });
    // PGRST202 means the function was not dispatched. A SQL 42883 can come from
    // inside it and must not trigger a different writer.
    if (error?.code === "PGRST202") return false;
    if (error?.code === TIMED_OUT) {
      const smaller = splitPlan(part, jsonbBytes(part) / 2);
      if (smaller.length > 1) {
        queue.unshift(...smaller);
        continue;
      }
    }
    if (error) {
      throw new RestoreFailure(/^((22|23|42|P0)[0-9A-Z]{3}|57014)$/.test(error.code) ? "rolled-back" : "unconfirmed", error.message);
    }
    onStored(readReceipt(part, data as Receipt | null));
  }
  return true;
}
