#!/usr/bin/env node
/**
 * Compare supabase/app-contract.json with the migrated scratch schema (#980)
 * and with the handwritten TypeScript shapes. Needs a local PostgreSQL.
 *
 * Run: `pnpm run check:app-contract` (from researchquest/)
 */
import { readFileSync } from "node:fs";
import {
  TYPES_PATH,
  buildContractScratch,
  compareContract,
  compareShapeParity,
  loadAppContract,
} from "./lib/app-contract.mjs";
import { PG_AVAILABLE } from "./lib/scratch-pg.mjs";
import { projectSchema } from "./lib/schema-projection.mjs";

if (!PG_AVAILABLE) {
  console.error("app contract: no local PostgreSQL found (install postgresql-17 or set RQ_PG_BIN).");
  process.exit(2);
}
const contract = loadAppContract();
const scratch = buildContractScratch();
let problems;
try {
  problems = [
    ...compareContract(projectSchema(scratch), contract),
    ...compareShapeParity(contract, readFileSync(TYPES_PATH, "utf8")),
  ];
} finally {
  scratch.stop();
}
if (problems.length) {
  console.error(`app contract FAILED (${problems.length} problem(s)):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("app contract OK: scratch schema satisfies the frontend shapes and RPC signatures.");
