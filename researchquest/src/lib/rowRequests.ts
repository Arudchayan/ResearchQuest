import { supabase } from "./supabase";
import type { Fields } from "./rowMerge";
import { extractFunctionErrorMessage } from "../utils/errors";

export interface StoredRow {
  id: string;
  user_id: string;
  updated_at: string;
}

/** A stored record of any kind. */
export type AnyRow = StoredRow & Fields;

export interface RowError {
  message?: string;
  code?: string;
}

export interface Reply {
  data: unknown;
  error: RowError | null;
  status?: number;
}

/** Wraps the write of one kind of record, for databases that lack some columns. */
export type SendRow = (id: string, fields: Fields, send: (fields: Fields) => PromiseLike<Reply>) => PromiseLike<Reply>;

/** Why a request gave nothing to go on with: ask again later, no such record, or an error. */
export type Stop = "waiting" | { status: "missing" } | { status: "failed"; error: RowError };

/** The request got no answer about the record itself, so asking again is right. */
const isTransient = ({ error, status }: Reply) =>
  error !== null && status !== undefined && (status === 0 || status === 401 || status === 408 || status === 429 || status >= 500);

const ask = (request: PromiseLike<Reply>): Promise<Reply> =>
  Promise.resolve(request).catch((reason: unknown) => ({
    data: null, status: 0, error: { message: extractFunctionErrorMessage(reason, "The request did not complete") },
  }));

/** An expired session reads as "no rows", which must not pass for a deletion. */
async function isSignedIn(userId: string): Promise<boolean> {
  const session = await Promise.resolve(supabase.auth.getSession()).catch(() => null);
  return session?.data.session?.user.id === userId;
}

function stopFor(reply: Reply): Stop | null {
  if (isTransient(reply)) return "waiting";
  return reply.error ? { status: "failed", error: reply.error } : null;
}

export async function readRow(table: string, id: string, userId: string): Promise<{ row: AnyRow } | { stop: Stop }> {
  const reply = await ask(supabase.from(table).select("*").eq("id", id).eq("user_id", userId).maybeSingle());
  const stop = stopFor(reply);
  if (stop) return { stop };
  if (!reply.data) return { stop: (await isSignedIn(userId)) ? { status: "missing" } : "waiting" };
  return { row: reply.data as AnyRow };
}

/** Write to one revision of a record. A null row means that it has moved on. */
export async function writeRow(
  table: { readonly name: string; readonly write?: SendRow }, id: string, userId: string, values: Fields, revision: string | null,
): Promise<{ row: Fields | null } | { stop: Stop }> {
  const send = (fields: Fields): PromiseLike<Reply> => {
    const update = supabase.from(table.name).update(fields).eq("id", id).eq("user_id", userId);
    return (revision === null ? update.is("updated_at", null) : update.eq("updated_at", revision))
      // The whole row: a new revision shown over an older copy would let the
      // next save pass its check and undo whatever that copy had missed.
      .select();
  };
  const reply = await ask(table.write ? table.write(id, values, send) : send(values));
  const stop = stopFor(reply);
  if (stop) return { stop };
  const [row] = (reply.data ?? []) as Fields[];
  return { row: row ?? null };
}
