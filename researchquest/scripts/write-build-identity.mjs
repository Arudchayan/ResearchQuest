#!/usr/bin/env node
/**
 * Write the post-build identity file (no frontend bundle change).
 *
 *   node scripts/write-build-identity.mjs [--receipt release-receipt.json]
 *
 * Writes dist/build-identity.json ({commit, lockfileSha256, receiptId}) and,
 * with --receipt, the downloadable CI receipt that also names the CI job.
 * Commit comes from --commit, GITHUB_SHA or VERCEL_GIT_COMMIT_SHA. The
 * lockfile digest is reproducible with `sha256sum researchquest/pnpm-lock.yaml`
 * at that commit.
 *
 * A deploy build may have no commit variable (CLI deploys, or Vercel system
 * variables not exposed). That must not block the deploy: without --receipt a
 * missing commit warns and writes nothing, and verify:hosts then reports the
 * host as having no identity. A malformed commit is always an error.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildIdentity, buildReceipt, lockfileDigest } from "./lib/release-receipt.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function arg(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
}

try {
  const commit = arg("--commit") ?? process.env.GITHUB_SHA ?? process.env.VERCEL_GIT_COMMIT_SHA;
  if (!commit && !process.argv.includes("--receipt")) {
    console.warn("build identity SKIPPED: no commit variable set; dist/build-identity.json was not written");
    process.exit(0);
  }
  const identity = buildIdentity({
    commit,
    lockfileSha256: lockfileDigest(arg("--lockfile") ?? path.join(root, "pnpm-lock.yaml")),
  });
  const dist = arg("--dist") ?? path.join(root, "dist");
  mkdirSync(dist, { recursive: true });
  writeFileSync(path.join(dist, "build-identity.json"), `${JSON.stringify(identity)}\n`);
  const receiptPath = arg("--receipt");
  if (receiptPath) {
    writeFileSync(receiptPath, `${JSON.stringify(buildReceipt(identity, process.env), null, 2)}\n`);
  }
  console.log(`build identity: commit ${identity.commit} lockfile ${identity.lockfileSha256} receipt ${identity.receiptId}`);
} catch (error) {
  console.error(`build identity FAILED: ${error.message}`);
  process.exit(1);
}
