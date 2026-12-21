/**
 * Release receipt helpers: a compact, secret-free build identity (source
 * commit + lockfile SHA-256) that is both published next to the built site
 * (`dist/build-identity.json`) and attached to the CI release receipt.
 *
 * Only whitelisted fields are ever emitted, so environment secrets cannot
 * leak into the public file.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const IDENTITY_SCHEMA = 1;
const SHA1_RE = /^[0-9a-f]{40}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;

export function sha256Hex(data) {
  return createHash("sha256").update(data).digest("hex");
}

export function lockfileDigest(file) {
  return sha256Hex(readFileSync(file));
}

/** The id ties a build to the exact (commit, lockfile) pair it was made from. */
export function receiptIdFor(commit, lockfileSha256) {
  return sha256Hex(`${commit}\n${lockfileSha256}`).slice(0, 16);
}

export function buildIdentity({ commit, lockfileSha256 }) {
  const c = String(commit ?? "").toLowerCase();
  if (!SHA1_RE.test(c)) throw new Error("commit must be a full 40-character hex SHA");
  if (!SHA256_RE.test(lockfileSha256 ?? "")) {
    throw new Error("lockfileSha256 must be a 64-character hex digest");
  }
  return {
    schema: IDENTITY_SCHEMA,
    commit: c,
    lockfileSha256,
    receiptId: receiptIdFor(c, lockfileSha256),
  };
}

/** Parse untrusted JSON from a host back into a safe identity (or null). */
export function parseIdentity(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const { commit, lockfileSha256, receiptId } = raw;
  if (!SHA1_RE.test(String(commit)) || !SHA256_RE.test(String(lockfileSha256))) return null;
  return { schema: raw.schema ?? null, commit, lockfileSha256, receiptId: String(receiptId ?? "").slice(0, 32) };
}

/**
 * Downloadable CI receipt: the identity plus the CI job that produced it.
 * `env` values come from GitHub-provided run variables only (never event text).
 */
export function buildReceipt(identity, env = {}) {
  return {
    ...identity,
    build: {
      runId: env.GITHUB_RUN_ID ?? null,
      runAttempt: env.GITHUB_RUN_ATTEMPT ?? null,
      job: env.GITHUB_JOB ?? null,
      workflow: env.GITHUB_WORKFLOW ?? null,
    },
  };
}
