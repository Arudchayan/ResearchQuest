#!/usr/bin/env node
/**
 * Print the register / batch / verify SQL for a batched backfill (#1067).
 *
 *   node scripts/render-backfill.mjs --job tasks_local_date --table tasks \
 *     --key id --set "local_date = created_at::date" --pending "local_date IS NULL" --batch 500
 *
 * Output goes to stdout only. Review it, run `register` once, repeat `batch`
 * until it reports status = done, then run `verify`. See docs/schema-operations.md.
 */
import { renderBackfill } from "./lib/backfill-template.mjs";

const arg = (n) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};
try {
  const sql = renderBackfill({
    job: arg("job") ?? "",
    table: arg("table") ?? "",
    key: arg("key") ?? "id",
    keyType: arg("key-type"),
    set: arg("set") ?? "",
    pending: arg("pending") ?? "",
    batchSize: arg("batch") ? Number(arg("batch")) : undefined,
  });
  console.log(`-- 1. progress table (once)\n${sql.progressTable}\n\n-- 2. register (once)\n${sql.register}\n\n-- 3. batch (repeat until status = 'done')\n${sql.batch}\n\n-- 4. verify\n${sql.verify}`);
} catch (error) {
  console.error(`render-backfill: ${error.message}`);
  process.exit(2);
}
