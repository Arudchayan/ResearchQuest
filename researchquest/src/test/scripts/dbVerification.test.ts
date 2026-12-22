import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { migrationHead, summaryLine, verifyDatabase } from "../../../scripts/lib/db-verification.mjs";

const REV = "c".repeat(40);
const dirs: string[] = [];
function repo(withConfig = true) {
  const d = mkdtempSync(path.join(tmpdir(), "rq-db-"));
  dirs.push(d);
  mkdirSync(path.join(d, "supabase", "migrations"), { recursive: true });
  writeFileSync(path.join(d, "supabase", "migrations", "1700000001_a.sql"), "");
  writeFileSync(path.join(d, "supabase", "migrations", "1700000010_b.sql"), "");
  if (withConfig) writeFileSync(path.join(d, "supabase", "config.toml"), "");
  return d;
}
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe("database verification receipt", () => {
  it("reports skipped visibly without a credential and never runs the dry run", () => {
    let ran = false;
    const r = verifyDatabase({ env: {}, repoRoot: repo(), revision: REV, run: () => ((ran = true), { status: 0 }) });
    expect(r.status).toBe("skipped");
    expect(ran).toBe(false);
    expect(summaryLine(r)).toContain("SKIPPED");
    expect(summaryLine(r)).toContain("did NOT run");
  });

  it("skips without a linked config", () => {
    const r = verifyDatabase({ env: { SUPABASE_ACCESS_TOKEN: "x" }, repoRoot: repo(false), revision: REV, run: () => ({ status: 0 }) });
    expect(r.status).toBe("skipped");
  });

  it("identifies a completed dry run with target, revision and migration head", () => {
    const r = verifyDatabase({ env: { SUPABASE_ACCESS_TOKEN: "x" }, repoRoot: repo(), revision: REV, target: "staging", run: () => ({ status: 0 }) });
    expect(r).toMatchObject({ status: "completed", target: "staging", revision: REV, migrations: { count: 2, head: "1700000010" } });
    expect(JSON.stringify(r)).not.toContain('"x"');
  });

  it("reports failed when the dry run exits non-zero", () => {
    const r = verifyDatabase({ env: { SUPABASE_ACCESS_TOKEN: "x" }, repoRoot: repo(), revision: REV, run: () => ({ status: 3 }) });
    expect(r.status).toBe("failed");
  });

  it("handles a missing migrations directory", () => {
    expect(migrationHead("/nonexistent-rq")).toEqual({ count: 0, head: null });
  });

  it("CLI without a token exits 0, warns, and merges a skipped result into the receipt", () => {
    const d = mkdtempSync(path.join(tmpdir(), "rq-db-cli-"));
    dirs.push(d);
    const receipt = path.join(d, "receipt.json");
    writeFileSync(receipt, JSON.stringify({ commit: REV }));
    const r = spawnSync("node", ["scripts/db-dry-run.mjs", "--receipt", receipt], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, GITHUB_SHA: REV },
    });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("::warning title=Database verification skipped::");
    const merged = JSON.parse(readFileSync(receipt, "utf8"));
    expect(merged.commit).toBe(REV);
    expect(merged.databaseVerification.status).toBe("skipped");
  });
});
