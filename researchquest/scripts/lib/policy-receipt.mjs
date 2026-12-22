/**
 * Deployed owner-policy receipt (#1071): turns the read-only inventory from
 * docs/deploy-runbook.md into a pass/fail release receipt with documented
 * waivers (owner + expiry).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "./scratch-pg.mjs";

export const WAIVERS_PATH = path.join(REPO_ROOT, "supabase", "policy-waivers.json");

/** The runbook's inventory query, verbatim in meaning; read-only. */
export const POLICY_INVENTORY_SQL = `
SELECT schemaname, tablename, policyname, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND (
    qual = 'true'
    OR with_check = 'true'
    OR qual ILIKE '%USING (true)%'
  )
ORDER BY tablename, policyname`;

export function loadWaivers(file = WAIVERS_PATH) {
  return JSON.parse(readFileSync(file, "utf8")).waivers ?? [];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * @param {{ rows: any[]; waivers: any[]; today: string }} input
 *   rows: inventory rows; today: YYYY-MM-DD (injected for determinism)
 */
export function buildPolicyReceipt({ rows, waivers, today }) {
  const problems = [];
  const waived = [];
  const unexpected = [];
  const used = new Set();

  waivers.forEach((w, i) => {
    const label = `waiver #${i + 1} (${w.table ?? "?"}.${w.policy ?? "?"})`;
    if (!w.table || !w.policy) problems.push(`${label}: table and policy are required`);
    if (!w.owner || !String(w.owner).trim()) problems.push(`${label}: owner is required`);
    if (!w.reason || !String(w.reason).trim()) problems.push(`${label}: reason is required`);
    if (!ISO_DATE.test(String(w.expires ?? ""))) problems.push(`${label}: expires must be YYYY-MM-DD`);
  });

  for (const row of rows) {
    const idx = waivers.findIndex((w) => w.table === row.tablename && w.policy === row.policyname);
    const w = waivers[idx];
    if (!w) {
      unexpected.push(row);
      continue;
    }
    used.add(idx);
    if (ISO_DATE.test(String(w.expires ?? "")) && w.expires < today) {
      problems.push(`waiver for ${row.tablename}.${row.policyname} expired on ${w.expires} (owner ${w.owner})`);
      unexpected.push(row);
    } else {
      waived.push({ ...row, owner: w.owner, expires: w.expires, reason: w.reason });
    }
  }
  const stale = waivers
    .filter((_, i) => !used.has(i))
    .map((w) => `${w.table}.${w.policy}`);

  const ok = unexpected.length === 0 && problems.length === 0;
  return { today, rows: rows.length, unexpected, waived, stale, problems, ok };
}

export function formatPolicyReceipt(r) {
  const lines = [`Deployed owner-policy receipt (${r.today}): ${r.rows} permissive polic${r.rows === 1 ? "y" : "ies"} found`];
  for (const w of r.waived) {
    lines.push(`  waived  ${w.tablename}.${w.policyname} [${w.cmd}] owner=${w.owner} expires=${w.expires} — ${w.reason}`);
  }
  for (const u of r.unexpected) {
    lines.push(`  UNEXPECTED ${u.tablename}.${u.policyname} [${u.cmd}] qual=${u.qual} with_check=${u.with_check}`);
  }
  for (const p of r.problems) lines.push(`  problem: ${p}`);
  for (const s of r.stale) lines.push(`  note: waiver for ${s} matches no deployed policy; remove it`);
  lines.push(r.ok ? "policy receipt OK" : "policy receipt FAILED");
  return lines.join("\n");
}
