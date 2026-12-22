/**
 * Per-release compatibility and rollback record.
 *
 * Captures the frontend SHA, deployed Edge function versions/modes, the API
 * contract version and the migration head, and (given the previous record)
 * says whether reverting only the frontend is safe and which migrations are
 * forward-only. Forward-only detection is conservative: an explicit
 * `-- rq:forward-only` marker or a destructive statement (drop, rename,
 * column type change, NOT NULL) in a migration added since the previous
 * record. It is a review aid, not a proof; a human confirms in the rehearsal.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { normalizeDeployed } from "./function-settings.mjs";

const SHA_RE = /^[0-9a-f]{40}$/;
const DESTRUCTIVE =
  /\bdrop\s+(table|column|type|view|function|policy|constraint)\b|\brename\s+(to|column)\b|\balter\s+column\s+\S+\s+(set\s+data\s+)?type\b|\bset\s+not\s+null\b|\btruncate\b/i;
const MARKER = /--\s*rq:forward-only\b/i;

export function listMigrations(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((f) => ({ file: f, version: /^(\d+)_.*\.sql$/.exec(f)?.[1] }))
    .filter((m) => m.version)
    .sort((a, b) => (a.version.length - b.version.length) || a.version.localeCompare(b.version));
}

export function apiContractVersion(openapiPath) {
  if (!existsSync(openapiPath)) return null;
  const m = /^info:\s*\n(?:[ \t]+.*\n)*?[ \t]+version:\s*["']?([^"'\n]+)["']?/m.exec(readFileSync(openapiPath, "utf8"));
  return m ? m[1].trim() : null;
}

export function forwardOnlyMigrations(dir, sinceVersion) {
  const out = [];
  for (const m of listMigrations(dir)) {
    if (sinceVersion != null && (m.version.length - sinceVersion.length || m.version.localeCompare(sinceVersion)) <= 0) continue;
    const sql = readFileSync(path.join(dir, m.file), "utf8");
    const why = MARKER.test(sql) ? "marked -- rq:forward-only" : DESTRUCTIVE.test(sql) ? "contains a destructive statement" : null;
    if (why) out.push({ file: m.file, version: m.version, reason: why });
  }
  return out;
}

export function buildCompatRecord({ frontendSha, repoRoot, deployed, previous }) {
  const sha = String(frontendSha ?? "").toLowerCase();
  if (!SHA_RE.test(sha)) throw new Error("frontend SHA must be a full 40-character hex SHA");
  const migrationsDir = path.join(repoRoot, "supabase", "migrations");
  const all = listMigrations(migrationsDir);
  const record = {
    schema: 1,
    frontendSha: sha,
    functions: normalizeDeployed(deployed).map(({ slug, version, verifyJwt }) => ({ slug, version, verifyJwt })),
    apiContractVersion: apiContractVersion(path.join(repoRoot, "supabase", "functions", "api", "openapi.fixture.yaml")),
    migrations: { count: all.length, head: all.at(-1)?.version ?? null },
    rollback: null,
  };
  if (previous) {
    if (!SHA_RE.test(String(previous.frontendSha))) throw new Error("previous record has no valid frontendSha");
    const reasons = [];
    const forwardOnly = forwardOnlyMigrations(migrationsDir, previous.migrations?.head ?? null);
    for (const f of forwardOnly) reasons.push(`forward-only migration ${f.file} (${f.reason})`);
    if (previous.apiContractVersion !== record.apiContractVersion) {
      reasons.push(`API contract changed ${previous.apiContractVersion} -> ${record.apiContractVersion}`);
    }
    const prevModes = new Map((previous.functions ?? []).map((f) => [f.slug, f.verifyJwt]));
    for (const f of record.functions) {
      if (prevModes.has(f.slug) && prevModes.get(f.slug) !== f.verifyJwt) {
        reasons.push(`function ${f.slug} verify_jwt changed ${prevModes.get(f.slug)} -> ${f.verifyJwt}`);
      }
    }
    record.rollback = {
      previousFrontendSha: previous.frontendSha,
      compatible: reasons.length === 0,
      lastCompatibleRollback: reasons.length === 0 ? previous.frontendSha : null,
      forwardOnlyMigrations: forwardOnly,
      reasons,
    };
  }
  return record;
}

export function formatCompatRecord(record) {
  const lines = [
    `release compatibility record: frontend ${record.frontendSha}`,
    `  API contract ${record.apiContractVersion ?? "unknown"}, migration head ${record.migrations.head ?? "none"} (${record.migrations.count} migrations)`,
    ...record.functions.map((f) => `  function ${f.slug}: version ${f.version ?? "?"}, verify_jwt ${f.verifyJwt}`),
  ];
  if (!record.rollback) lines.push("  rollback: no previous record supplied, compatibility NOT evaluated (skipped)");
  else {
    const r = record.rollback;
    lines.push(`  rollback to ${r.previousFrontendSha}: ${r.compatible ? "COMPATIBLE" : "NOT COMPATIBLE"}`);
    for (const reason of r.reasons) lines.push(`    - ${reason}`);
    if (!r.compatible) lines.push("    last compatible rollback: none among the supplied records");
  }
  return lines.join("\n");
}
