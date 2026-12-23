/**
 * The boundary for list reads: each request has a deadline, and rows are
 * checked before they reach a store or the cache.
 */

export const LIST_READ_TIMEOUT_MS = 15_000;

export class ReadTimeoutError extends Error {
  constructor() {
    super("The read took too long.");
    this.name = "ReadTimeoutError";
  }
}

/** Settles by the deadline even when the transport ignores the abort signal. */
export async function withDeadline<T>(run: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new ReadTimeoutError();
      reject(error);
      controller.abort(error);
    }, LIST_READ_TIMEOUT_MS);
  });
  try {
    return await Promise.race([run(controller.signal), expired]);
  } finally {
    clearTimeout(timer);
  }
}

/** Retry backoff uses the same total read deadline and leaves no timer after abort. */
export function waitWithinReadDeadline(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

/** Cancels a Supabase query with the signal; test and demo builders may lack the method. */
export function abortable<Q>(query: Q, signal: AbortSignal): Q {
  (query as { abortSignal?: (signal: AbortSignal) => void }).abortSignal?.(signal);
  return query;
}

export type ListResource = "notes" | "papers" | "ideas" | "tasks" | "topics";

/** The field a record cannot be shown without, besides its ID. */
const REQUIRED: Partial<Record<ListResource, string>> = {
  papers: "title",
  ideas: "title",
  tasks: "title",
  topics: "name",
};

const isText = (value: unknown) => typeof value === "string";

/** Checked only when present, so older databases and new columns both pass. */
const FIELDS: Record<string, (value: unknown) => boolean> = {
  user_id: isText,
  title: isText,
  name: isText,
  markdown_body: isText,
  updated_at: isText,
  tags: Array.isArray,
  authors: Array.isArray,
  subtasks: Array.isArray,
  linked_note_ids: Array.isArray,
  linked_paper_ids: Array.isArray,
  completed: (value) => typeof value === "boolean",
};

export function isValidRow(resource: ListResource, row: unknown): boolean {
  if (!row || typeof row !== "object") return false;
  const record = row as Record<string, unknown>;
  const required = REQUIRED[resource];
  return (
    typeof record["id"] === "string" &&
    record["id"] !== "" &&
    (!required || isText(record[required])) &&
    Object.entries(FIELDS).every(([field, valid]) => record[field] == null || valid(record[field]))
  );
}

/** Carries the usable rows, which may be added to a list but never prove a deletion. */
export class RowContractError<T = unknown> extends Error {
  constructor(readonly rows: T[]) {
    super("A record arrived in an unexpected form.");
    this.name = "RowContractError";
  }
}

export function checkRows<T>(resource: ListResource, rows: readonly unknown[]): T[] {
  const valid = rows.filter((row) => isValidRow(resource, row)) as T[];
  if (valid.length !== rows.length) throw new RowContractError(valid);
  return valid;
}
