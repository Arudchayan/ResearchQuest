/**
 * Render the batched, resumable backfill procedure (#1067) for one job.
 *
 * Shape of every backfill:
 *   1. register   - estimate rows (rows_total) and create the progress row;
 *   2. batch      - ONE statement/transaction: take the next `batchSize` rows
 *                   after last_key that still match the pending predicate,
 *                   update them and advance last_key + rows_done atomically;
 *   3. verify     - nothing pending, rows_done = rows_total.
 *
 * Why it resumes exactly once: the progress row and the data change commit in
 * the same transaction, so a stopped run either committed a whole batch or
 * none of it; the keyset (last_key) plus the pending predicate means a row
 * already updated is never selected again.
 */
const IDENT = /^[a-z_][a-z0-9_]*$/;
const TYPE = /^[a-z_][a-z0-9_ ]*$/;

export const PROGRESS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS public.schema_backfill_progress (
  job text PRIMARY KEY,
  table_name text NOT NULL,
  last_key text,
  rows_done bigint NOT NULL DEFAULT 0,
  rows_total bigint NOT NULL,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done')),
  started_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Operator-only audit table: RLS on and no policies, so only the service role
-- and the migration owner can read or write it.
ALTER TABLE public.schema_backfill_progress ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.schema_backfill_progress FROM anon, authenticated;`;

/**
 * @param {{ job: string; table: string; key: string; keyType?: string;
 *   set: string; pending: string; batchSize?: number }} spec
 *   `set` is the SET clause body, `pending` the predicate that is true only
 *   for rows the backfill still has to change (it must become false after SET).
 */
export function renderBackfill(spec) {
  const { job, table, key, set, pending } = spec;
  const keyType = spec.keyType ?? "uuid";
  const batchSize = spec.batchSize ?? 1000;
  if (!/^[a-z0-9_]+$/.test(job)) throw new Error("job must be lowercase letters, digits, underscore");
  for (const [label, v] of [["table", table], ["key", key]]) {
    if (!IDENT.test(v)) throw new Error(`${label} must be a plain lowercase identifier`);
  }
  if (!TYPE.test(keyType)) throw new Error("keyType must be a plain type name");
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100000) {
    throw new Error("batchSize must be an integer between 1 and 100000");
  }
  if (!set.trim() || !pending.trim()) throw new Error("set and pending are required");
  if (/;/.test(set + pending)) throw new Error("set and pending must be single SQL fragments (no semicolons)");

  const register = `
INSERT INTO public.schema_backfill_progress (job, table_name, rows_total)
SELECT '${job}', '${table}', count(*) FROM public.${table} WHERE ${pending}
ON CONFLICT (job) DO NOTHING;`;

  const batch = `
WITH progress AS (
  SELECT last_key FROM public.schema_backfill_progress
  WHERE job = '${job}' AND status = 'running' FOR UPDATE
), next_batch AS (
  SELECT t.${key} FROM public.${table} t
  WHERE EXISTS (SELECT 1 FROM progress)
    AND ((SELECT last_key FROM progress) IS NULL
         OR t.${key} > (SELECT last_key FROM progress)::${keyType})
    AND (${pending})
  ORDER BY t.${key} LIMIT ${batchSize}
), changed AS (
  UPDATE public.${table} AS t SET ${set}
  FROM next_batch b WHERE t.${key} = b.${key}
  RETURNING t.${key}
)
UPDATE public.schema_backfill_progress s
SET last_key = COALESCE((SELECT ${key}::text FROM changed ORDER BY ${key} DESC LIMIT 1), s.last_key),
    rows_done = s.rows_done + (SELECT count(*) FROM changed),
    status = CASE WHEN (SELECT count(*) FROM changed) = 0 THEN 'done' ELSE 'running' END,
    updated_at = now()
WHERE s.job = '${job}' AND s.status = 'running'
RETURNING s.rows_done, s.rows_total, s.status;`;

  const verify = `
SELECT s.rows_done, s.rows_total, s.status,
       (SELECT count(*) FROM public.${table} WHERE ${pending}) AS still_pending
FROM public.schema_backfill_progress s WHERE s.job = '${job}';`;

  return { progressTable: PROGRESS_TABLE_SQL, register, batch, verify };
}
