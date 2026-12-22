/**
 * App-facing schema contract (#980): compares supabase/app-contract.json (the
 * columns, nullability and RPC signatures the frontend relies on) with a
 * projection of the migrated scratch schema.
 *
 * A SQL replay can succeed while a column the app reads is renamed or an RPC
 * argument changes type; this check names the affected frontend shape and the
 * SQL signature instead.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { typeFamily } from "./type-family.mjs";
import {
  MIGRATIONS_DIR,
  REPO_ROOT,
  applyTableSnapshots,
  droppedColumns,
  fillSnapshotColumns,
  repoMigrationFiles,
  snapshotShapeProblems,
  startScratch,
  tablesCreatedByReplay,
} from "./scratch-pg.mjs";
import { fileVersion } from "./migration-history.mjs";
import { applyMigration } from "./migration-replay.mjs";
import { projectSchema } from "./schema-projection.mjs";

export const APP_CONTRACT_PATH = path.join(REPO_ROOT, "supabase", "app-contract.json");
export const TYPES_PATH = path.join(REPO_ROOT, "researchquest", "src", "types", "database.ts");

export function loadAppContract(file = APP_CONTRACT_PATH) {
  return JSON.parse(readFileSync(file, "utf8"));
}

/**
 * Build the repo-order scratch schema the contract is checked against.
 * @param {{ from?: number; keep?: boolean }} [opts]
 */
export function buildContractScratch(opts = {}) {
  const from = opts.from ?? 1765500000;
  const scratch = startScratch();
  try {
    const files = repoMigrationFiles().filter((f) => (fileVersion(f) ?? 0) >= from);
    const created = tablesCreatedByReplay(files);
    applyTableSnapshots(scratch, undefined, { skipTables: created });
    for (const f of files) {
      const step = applyMigration(scratch, MIGRATIONS_DIR, f);
      if (step.status === "failed") throw new Error(`${f}: ${step.error}`);
    }
    // Before the column fill, which would otherwise paper over a difference.
    const problems = snapshotShapeProblems(scratch, created);
    if (problems.length > 0) throw new Error(problems.join("\n"));
    fillSnapshotColumns(scratch, undefined, {
      skipColumns: droppedColumns(files.map((f) => path.join(MIGRATIONS_DIR, f))),
    });
  } catch (error) {
    scratch.stop();
    throw error;
  }
  return scratch;
}

/**
 * @param {ReturnType<typeof projectSchema>} projection
 * @param {any} contract
 * @returns {string[]} violations (empty when the contract holds)
 */
export function compareContract(projection, contract) {
  const violations = [];
  for (const [table, def] of Object.entries(contract.tables ?? {})) {
    const actual = projection.tables[table];
    const shape = `${def.shape} (${def.source})`;
    if (!actual) {
      violations.push(`table public.${table} is missing; frontend shape ${shape} reads it`);
      continue;
    }
    for (const [column, want] of Object.entries(def.columns)) {
      const sql = `${table}.${column} ${want.type}${want.notNull ? " NOT NULL" : ""}`;
      const have = actual.columns[column];
      if (!have) {
        violations.push(`${shape} requires column \`${sql}\`; the scratch schema has no ${table}.${column}`);
        continue;
      }
      const haveFamily = typeFamily(have.type);
      if (haveFamily !== want.type) {
        violations.push(`${shape} requires \`${sql}\`; the scratch schema has ${table}.${column} ${have.type}`);
      }
      if (want.notNull && !have.notNull) {
        violations.push(`${shape} requires \`${sql}\`; the scratch schema allows NULL in ${table}.${column}`);
      }
    }
  }
  for (const fn of contract.functions ?? []) {
    const sql = `${fn.name}(${fn.args}) returns ${fn.returns}`;
    const candidates = projection.functions.filter((f) => f.name === fn.name);
    const exact = candidates.find((f) => f.args === fn.args && f.returns === fn.returns);
    if (exact) continue;
    const have = candidates.map((f) => `${f.name}(${f.args}) returns ${f.returns}`).join("; ");
    violations.push(
      `RPC call in ${fn.caller} expects \`${sql}\`; the scratch schema has ${have || "no such function"}`,
    );
  }
  return violations;
}

/**
 * Keep the contract and the handwritten TypeScript interfaces in step: every
 * interface field is either a contract column or listed as clientOnly, and
 * every contract column is a field of the interface.
 *
 * @param {any} contract
 * @param {string} typesSource contents of src/types/database.ts
 */
export function compareShapeParity(contract, typesSource) {
  const problems = [];
  for (const [table, def] of Object.entries(contract.tables ?? {})) {
    const m = new RegExp(`export interface ${def.shape}\\b[^{]*\\{([\\s\\S]*?)\\n\\}`).exec(typesSource);
    if (!m) {
      problems.push(`interface ${def.shape} (table ${table}) not found in ${def.source}`);
      continue;
    }
    const fields = new Set([...m[1].matchAll(/^\s{2}([a-z_]+)\??:/gm)].map((x) => x[1]));
    for (const f of fields) {
      if (!(f in def.columns) && !(def.clientOnly ?? []).includes(f)) {
        problems.push(`${def.shape}.${f} is not in the contract for ${table}; add it as a column or clientOnly`);
      }
    }
    for (const c of Object.keys(def.columns)) {
      if (!fields.has(c)) problems.push(`contract column ${table}.${c} is not a field of ${def.shape}`);
    }
  }
  return problems;
}
