import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { apiContractVersion, buildCompatRecord, formatCompatRecord } from "../../../scripts/lib/compat-record.mjs";

const PREV = "a".repeat(40);
const CUR = "b".repeat(40);
const dirs: string[] = [];
const deployed = [{ slug: "api", version: 5, verify_jwt: false }];

function repo(migrations: Record<string, string>, apiVersion = "1.0.0") {
  const d = mkdtempSync(path.join(tmpdir(), "rq-compat-"));
  dirs.push(d);
  mkdirSync(path.join(d, "supabase", "migrations"), { recursive: true });
  mkdirSync(path.join(d, "supabase", "functions", "api"), { recursive: true });
  writeFileSync(path.join(d, "supabase", "functions", "api", "openapi.fixture.yaml"), `openapi: "3.1.0"\ninfo:\n  title: X\n  version: "${apiVersion}"\npaths: {}\n`);
  for (const [f, sql] of Object.entries(migrations)) writeFileSync(path.join(d, "supabase", "migrations", f), sql);
  return d;
}
const previous = (over = {}) => ({
  frontendSha: PREV,
  apiContractVersion: "1.0.0",
  migrations: { head: "1700000001" },
  functions: [{ slug: "api", version: 4, verifyJwt: false }],
  ...over,
});
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe("compat record", () => {
  it("reads the checked-in API contract version", () => {
    expect(apiContractVersion("../supabase/functions/api/openapi.fixture.yaml")).toBe("1.0.0");
  });

  it("selects the previous frontend when additive migrations and the same contract", () => {
    const root = repo({ "1700000001_a.sql": "create table a();", "1700000002_b.sql": "alter table a add column x int;" });
    const r = buildCompatRecord({ frontendSha: CUR, repoRoot: root, deployed, previous: previous() });
    expect(r.rollback).toMatchObject({ compatible: true, lastCompatibleRollback: PREV, forwardOnlyMigrations: [] });
    expect(r.migrations).toEqual({ count: 2, head: "1700000002" });
    expect(formatCompatRecord(r)).toContain("COMPATIBLE");
  });

  it("names forward-only migrations added since the previous release", () => {
    const root = repo({
      "1700000001_a.sql": "drop table old_thing;", // already shipped: ignored
      "1700000002_b.sql": "alter table a drop column x;",
      "1700000003_c.sql": "-- rq:forward-only\nupdate a set y = 1;",
    });
    const r = buildCompatRecord({ frontendSha: CUR, repoRoot: root, deployed, previous: previous() });
    expect(r.rollback?.compatible).toBe(false);
    expect(r.rollback?.lastCompatibleRollback).toBeNull();
    expect(r.rollback?.forwardOnlyMigrations.map((m: { file: string }) => m.file)).toEqual(["1700000002_b.sql", "1700000003_c.sql"]);
    expect(formatCompatRecord(r)).toContain("forward-only migration 1700000002_b.sql");
  });

  it("flags a changed API contract and a changed function mode", () => {
    const root = repo({ "1700000001_a.sql": "" }, "2.0.0");
    const r = buildCompatRecord({ frontendSha: CUR, repoRoot: root, deployed: [{ slug: "api", version: 5, verify_jwt: true }], previous: previous() });
    expect(r.rollback?.reasons).toEqual([
      "API contract changed 1.0.0 -> 2.0.0",
      "function api verify_jwt changed false -> true",
    ]);
  });

  it("reports rollback as not evaluated without a previous record", () => {
    const r = buildCompatRecord({ frontendSha: CUR, repoRoot: repo({}), deployed });
    expect(r.rollback).toBeNull();
    expect(formatCompatRecord(r)).toContain("NOT evaluated");
  });

  it("rejects bad SHAs", () => {
    expect(() => buildCompatRecord({ frontendSha: "x", repoRoot: repo({}), deployed })).toThrow(/40-character/);
    expect(() => buildCompatRecord({ frontendSha: CUR, repoRoot: repo({}), deployed, previous: { frontendSha: "z" } })).toThrow(/previous record/);
  });

  it("CLI writes a record for the real repository", () => {
    const d = mkdtempSync(path.join(tmpdir(), "rq-compat-cli-"));
    dirs.push(d);
    const fns = path.join(d, "fns.json");
    const out = path.join(d, "out.json");
    writeFileSync(fns, JSON.stringify(deployed));
    const r = spawnSync("node", ["scripts/compat-record.mjs", "--frontend-sha", CUR, "--functions", fns, "--out", out], { encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(`frontend ${CUR}`);
    expect(spawnSync("node", ["scripts/compat-record.mjs"], { encoding: "utf8" }).status).toBe(2);
  });
});
