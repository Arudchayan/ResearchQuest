/**
 * Deployed owner-policy receipt (#1071).
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildPolicyReceipt,
  formatPolicyReceipt,
  loadWaivers,
} from "../../../scripts/lib/policy-receipt.mjs";
import { PG_AVAILABLE, startScratch } from "../../../scripts/lib/scratch-pg.mjs";

const leak = {
  schemaname: "public",
  tablename: "leak",
  policyname: "leak_all",
  cmd: "SELECT",
  qual: "true",
  with_check: null,
};
const waiver = {
  table: "leak",
  policy: "leak_all",
  owner: "release-owner",
  expires: "2027-01-31",
  reason: "Public reference table, reviewed",
};

describe("policy receipt", () => {
  it("ships with no standing waivers", () => {
    expect(loadWaivers()).toEqual([]);
  });

  it("passes with zero permissive policies", () => {
    const receipt = buildPolicyReceipt({ rows: [], waivers: [], today: "2026-12-20" });
    expect(receipt.ok).toBe(true);
    expect(formatPolicyReceipt(receipt)).toContain("policy receipt OK");
  });

  it("fails an unexpected policy", () => {
    const receipt = buildPolicyReceipt({ rows: [leak], waivers: [], today: "2026-12-20" });
    expect(receipt.ok).toBe(false);
    expect(receipt.unexpected).toHaveLength(1);
    expect(formatPolicyReceipt(receipt)).toContain("UNEXPECTED leak.leak_all");
  });

  it("shows a documented waiver with its owner and expiry", () => {
    const receipt = buildPolicyReceipt({ rows: [leak], waivers: [waiver], today: "2026-12-20" });
    expect(receipt.ok).toBe(true);
    const text = formatPolicyReceipt(receipt);
    expect(text).toContain("owner=release-owner");
    expect(text).toContain("expires=2027-01-31");
  });

  it("fails once a waiver has expired", () => {
    const receipt = buildPolicyReceipt({ rows: [leak], waivers: [waiver], today: "2027-02-01" });
    expect(receipt.ok).toBe(false);
    expect(receipt.problems[0]).toMatch(/expired on 2027-01-31/);
  });

  it("rejects a waiver without an owner, reason or valid expiry", () => {
    const receipt = buildPolicyReceipt({
      rows: [leak],
      waivers: [{ table: "leak", policy: "leak_all", expires: "soon" }],
      today: "2026-12-20",
    });
    expect(receipt.ok).toBe(false);
    expect(receipt.problems.join("\n")).toMatch(/owner is required/);
    expect(receipt.problems.join("\n")).toMatch(/expires must be YYYY-MM-DD/);
  });

  it("notes a waiver that matches nothing deployed", () => {
    const receipt = buildPolicyReceipt({ rows: [], waivers: [waiver], today: "2026-12-20" });
    expect(receipt.ok).toBe(true);
    expect(receipt.stale).toEqual(["leak.leak_all"]);
  });
});

describe.skipIf(!PG_AVAILABLE)("policy receipt against a disposable schema", () => {
  let scratch: ReturnType<typeof startScratch>;
  beforeAll(() => {
    scratch = startScratch();
  });
  afterAll(() => scratch?.stop());

  const run = () =>
    spawnSync(
      "node",
      ["scripts/policy-receipt.mjs", "--socket-dir", scratch.socketDir, "--today", "2026-12-20"],
      { encoding: "utf8" },
    );

  it("passes on the owner-scoped baseline and fails when an unexpected policy appears", () => {
    expect(run().status).toBe(0);
    scratch.exec(
      "CREATE TABLE public.leak(id int); ALTER TABLE public.leak ENABLE ROW LEVEL SECURITY; " +
        "CREATE POLICY leak_all ON public.leak FOR SELECT USING (true)",
    );
    const failed = run();
    expect(failed.status).toBe(1);
    expect(failed.stdout).toContain("UNEXPECTED leak.leak_all");
  });

  it("runs the inventory in a READ ONLY transaction", () => {
    expect(readFileSync(path.join(process.cwd(), "scripts", "policy-receipt.mjs"), "utf8")).toContain("BEGIN READ ONLY");
    expect(() => scratch.exec("BEGIN READ ONLY; CREATE TABLE public.nope(id int); ROLLBACK;")).toThrow(/read-only/);
  });
});
