import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildIdentity,
  buildReceipt,
  lockfileDigest,
  parseIdentity,
  sha256Hex,
} from "../../../scripts/lib/release-receipt.mjs";

const COMMIT = "a".repeat(40);
const dirs: string[] = [];
function tmp() {
  const d = mkdtempSync(path.join(tmpdir(), "rq-receipt-"));
  dirs.push(d);
  return d;
}
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe("release receipt", () => {
  it("produces distinct receipts for different lockfiles and the same commit", () => {
    const dir = tmp();
    writeFileSync(path.join(dir, "a.yaml"), "lockfileVersion: 9\nA\n");
    writeFileSync(path.join(dir, "b.yaml"), "lockfileVersion: 9\nB\n");
    const a = buildIdentity({ commit: COMMIT, lockfileSha256: lockfileDigest(path.join(dir, "a.yaml")) });
    const b = buildIdentity({ commit: COMMIT, lockfileSha256: lockfileDigest(path.join(dir, "b.yaml")) });
    expect(a.lockfileSha256).not.toBe(b.lockfileSha256);
    expect(a.receiptId).not.toBe(b.receiptId);
    expect(a.lockfileSha256).toBe(sha256Hex("lockfileVersion: 9\nA\n"));
  });

  it("rejects malformed commits and digests", () => {
    expect(() => buildIdentity({ commit: "abc", lockfileSha256: "0".repeat(64) })).toThrow(/40-character/);
    expect(() => buildIdentity({ commit: COMMIT, lockfileSha256: "zz" })).toThrow(/64-character/);
  });

  it("only exposes whitelisted fields when parsing a host response", () => {
    const text = JSON.stringify({ commit: COMMIT, lockfileSha256: "0".repeat(64), receiptId: "r", secret: "x" });
    expect(parseIdentity(text)).toEqual({ schema: null, commit: COMMIT, lockfileSha256: "0".repeat(64), receiptId: "r" });
    expect(parseIdentity("<html>")).toBeNull();
    expect(parseIdentity(JSON.stringify({ commit: "nope" }))).toBeNull();
  });

  it("names the CI job in the receipt", () => {
    const id = buildIdentity({ commit: COMMIT, lockfileSha256: "1".repeat(64) });
    expect(buildReceipt(id, { GITHUB_RUN_ID: "42", GITHUB_JOB: "build", SECRET: "no" }).build).toEqual({
      runId: "42", runAttempt: null, job: "build", workflow: null,
    });
  });

  it("CLI writes dist/build-identity.json matching the receipt and the lockfile", () => {
    const dir = tmp();
    const lock = path.join(dir, "pnpm-lock.yaml");
    writeFileSync(lock, "lock\n");
    const receipt = path.join(dir, "receipt.json");
    execFileSync("node", [
      "scripts/write-build-identity.mjs", "--commit", COMMIT, "--lockfile", lock,
      "--dist", path.join(dir, "dist"), "--receipt", receipt,
    ], { env: { PATH: process.env.PATH, GITHUB_RUN_ID: "7", GITHUB_JOB: "build" } });
    const published = JSON.parse(readFileSync(path.join(dir, "dist", "build-identity.json"), "utf8"));
    const r = JSON.parse(readFileSync(receipt, "utf8"));
    expect(r.receiptId).toBe(published.receiptId);
    expect(r.lockfileSha256).toBe(sha256Hex("lock\n"));
    expect(r.build.runId).toBe("7");
  });

  it("CLI skips the identity file, without failing the deploy, when no commit is known", () => {
    const dist = path.join(tmp(), "dist");
    execFileSync("node", ["scripts/write-build-identity.mjs", "--dist", dist], {
      env: { PATH: process.env.PATH }, stdio: "pipe",
    });
    expect(existsSync(path.join(dist, "build-identity.json"))).toBe(false);
  });

  it.each([
    ["a receipt is requested without a commit", ["--receipt", "never-written.json"]],
    ["the commit is malformed", ["--commit", "abc"]],
  ])("CLI fails when %s", (_name, args) => {
    expect(() => execFileSync("node", ["scripts/write-build-identity.mjs", ...args, "--dist", path.join(tmp(), "dist")], {
      env: { PATH: process.env.PATH }, stdio: "pipe",
    })).toThrow();
  });
});
