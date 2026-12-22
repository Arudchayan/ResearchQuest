/**
 * App type drift against the migrated scratch schema (#980).
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  TYPES_PATH,
  buildContractScratch,
  compareContract,
  compareShapeParity,
  loadAppContract,
} from "../../../scripts/lib/app-contract.mjs";
import { PG_AVAILABLE } from "../../../scripts/lib/scratch-pg.mjs";
import { projectSchema } from "../../../scripts/lib/schema-projection.mjs";

const contract = loadAppContract();

describe("app contract vs handwritten TypeScript shapes", () => {
  const types = readFileSync(TYPES_PATH, "utf8");

  it("every interface field is a contract column or declared client-only", () => {
    expect(compareShapeParity(contract, types)).toEqual([]);
  });

  it("detects an interface field the contract does not know", () => {
    const drifted = types.replace("export interface Task {", "export interface Task {\n  estimate_minutes?: number;");
    expect(compareShapeParity(contract, drifted)).toEqual([
      "Task.estimate_minutes is not in the contract for tasks; add it as a column or clientOnly",
    ]);
  });

  it("detects a contract column the interface lost", () => {
    const drifted = types.replace(/(export interface Task \{[\s\S]*?)\n {2}category\?: string \| null;/, "$1");
    expect(compareShapeParity(contract, drifted)).toEqual([
      "contract column tasks.category is not a field of Task",
    ]);
  });
});

describe.skipIf(!PG_AVAILABLE)("app contract vs migrated scratch schema", () => {
  let scratch: ReturnType<typeof buildContractScratch>;
  beforeAll(() => {
    scratch = buildContractScratch();
  }, 120_000);
  afterAll(() => scratch?.stop());

  it("holds for the migrated schema", () => {
    expect(compareContract(projectSchema(scratch), contract)).toEqual([]);
  });

  it("names the frontend shape and SQL signature when a required task field is renamed", () => {
    scratch.exec("BEGIN; ALTER TABLE public.tasks RENAME COLUMN title TO name; COMMIT;");
    try {
      // Schema boot still works: the table exists and accepts rows under its new shape.
      expect(scratch.exec("SELECT count(*) FROM public.tasks").trim()).toBe("0");
      const violations = compareContract(projectSchema(scratch), contract);
      expect(violations).toHaveLength(1);
      expect(violations[0]).toContain("Task (researchquest/src/types/database.ts)");
      expect(violations[0]).toContain("`tasks.title text NOT NULL`");
      expect(violations[0]).toContain("no tasks.title");
    } finally {
      scratch.exec("ALTER TABLE public.tasks RENAME COLUMN name TO title");
    }
  });

  it("catches loosened nullability and a changed RPC signature", () => {
    scratch.exec("ALTER TABLE public.tasks ALTER COLUMN title DROP NOT NULL");
    scratch.exec("ALTER FUNCTION public.research_clear_if_current(uuid, text) RENAME TO research_clear_if_current_v2");
    try {
      const violations = compareContract(projectSchema(scratch), contract);
      expect(violations.some((v) => v.includes("allows NULL in tasks.title"))).toBe(true);
      expect(
        violations.some(
          (v) =>
            v.includes("researchquest/src/utils/clearBackup.ts") &&
            v.includes("research_clear_if_current(p_attempt_id uuid, p_fingerprint text) returns text") &&
            v.includes("no such function"),
        ),
      ).toBe(true);
    } finally {
      scratch.exec("ALTER FUNCTION public.research_clear_if_current_v2(uuid, text) RENAME TO research_clear_if_current");
      scratch.exec("ALTER TABLE public.tasks ALTER COLUMN title SET NOT NULL");
    }
    expect(compareContract(projectSchema(scratch), contract)).toEqual([]);
  });
});
