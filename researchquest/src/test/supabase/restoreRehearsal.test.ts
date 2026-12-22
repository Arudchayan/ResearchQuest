/**
 * Local restore drill (#1065): backup -> clean destination -> validate schema,
 * disposable identity loads its seeded workspace, other tenants stay isolated.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rehearseRestore } from "../../../scripts/lib/restore-rehearsal.mjs";
import { PG_AVAILABLE, startScratch } from "../../../scripts/lib/scratch-pg.mjs";

const IDENTITY = "11111111-1111-1111-1111-111111111111";
const OTHER = "22222222-2222-2222-2222-222222222222";

describe.skipIf(!PG_AVAILABLE)("project-level restore rehearsal (local drill)", () => {
  let scratch: ReturnType<typeof startScratch>;
  beforeAll(() => {
    scratch = startScratch();
    scratch.exec(
      `INSERT INTO auth.users (id) VALUES ('${IDENTITY}'), ('${OTHER}');
       INSERT INTO public.tasks (user_id, title) VALUES ('${IDENTITY}', 'a1'), ('${IDENTITY}', 'a2'), ('${OTHER}', 'b1');
       INSERT INTO public.notes (user_id, markdown_body) VALUES ('${IDENTITY}', 'n'), ('${OTHER}', 'secret');`,
    );
  });
  afterAll(() => scratch?.stop());

  it("restores into a clean destination that serves the seeded workspace", () => {
    const result = rehearseRestore(scratch, {
      identity: IDENTITY,
      otherIdentity: OTHER,
      workspaceTables: ["tasks", "notes"],
    });
    expect(result.schemaDiff).toEqual({ onlyInA: [], onlyInB: [] });
    expect(result.counts).toEqual({ tasks: 2, notes: 1 });
    expect(result.leaked).toEqual({ tasks: 0, notes: 0 });
    expect(Object.keys(result.timings)).toEqual(["backupMs", "restoreMs", "validateSchemaMs", "loadWorkspaceMs"]);
    expect(result.ok).toBe(true);
  });

  it("fails the drill when tenant isolation does not survive the restore", () => {
    scratch.exec("DROP POLICY \"Users can view own notes\" ON public.notes; CREATE POLICY open_notes ON public.notes FOR SELECT USING (true)");
    const result = rehearseRestore(scratch, {
      identity: IDENTITY,
      otherIdentity: OTHER,
      workspaceTables: ["tasks", "notes"],
      restoredDb: "rq_restored_leaky",
    });
    expect(result.leaked.notes).toBe(1);
    expect(result.ok).toBe(false);
  });
});
