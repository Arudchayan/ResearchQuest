/**
 * Expand-and-contract compatibility check (#1068).
 *
 * While a schema change is promoted, an OLD frontend/API and a NEW one talk to
 * the same database. A "client call set" is a list of named SQL statements one
 * client version issues; `runClientCalls` runs each in its own transaction that
 * is always rolled back, so the check never leaves data behind.
 *
 * Release suites run:
 *   old calls  x  schema before / after expand / after backfill
 *   new calls  x  schema after expand (before AND after backfill)
 * and, before retiring old calls (the contract step), old calls x the narrowed
 * schema: any failure there means the old calls are not yet safe to retire.
 *
 * @typedef {{ name: string; sql: string; expectRows?: number }} ClientCall
 */

/**
 * @param {{ exec: (sql: string) => string }} scratch
 * @param {ClientCall[]} calls
 * @returns {{ name: string; ok: boolean; error?: string }[]}
 */
export function runClientCalls(scratch, calls) {
  return calls.map((call) => {
    try {
      const out = scratch.exec(`BEGIN;\n${call.sql.trim().replace(/;$/, "")};\nROLLBACK;`).trim();
      if (call.expectRows !== undefined) {
        const rows = out === "" ? 0 : out.split("\n").filter((l) => l !== "BEGIN" && l !== "ROLLBACK").length;
        if (rows < call.expectRows) {
          return { name: call.name, ok: false, error: `expected at least ${call.expectRows} readable row(s), got ${rows}` };
        }
      }
      return { name: call.name, ok: true };
    } catch (error) {
      const line = String(error.message).split("\n").find((l) => /ERROR:/.test(l)) ?? String(error.message).split("\n")[0];
      try {
        scratch.exec("ROLLBACK");
      } catch {
        /* no open transaction */
      }
      return { name: call.name, ok: false, error: line.trim() };
    }
  });
}

/** One-line verdict used by release suites. */
export function summarizeCompat(label, results) {
  const failed = results.filter((r) => !r.ok);
  return failed.length === 0
    ? `${label}: ok (${results.length} call(s))`
    : `${label}: ${failed.length}/${results.length} failed — ${failed.map((f) => `${f.name} (${f.error})`).join("; ")}`;
}
