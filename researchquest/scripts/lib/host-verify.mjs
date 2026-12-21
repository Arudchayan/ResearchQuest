/**
 * Read-only release verification of deployed hosts. Everything takes URLs and
 * an injectable fetch so it can run against local fixture servers; it never
 * sends credentials and never changes a deployment.
 *
 * Check statuses are "pass" | "fail" | "skipped". A check that was not run is
 * "skipped" and is never counted as a pass.
 */
import { parseIdentity } from "./release-receipt.mjs";

const MAX_BODY = 2 * 1024 * 1024;

/** Reduce a user-supplied host to a bare http(s) origin; reject credentials. */
export function normalizeHost(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`invalid host URL: ${JSON.stringify(String(value).slice(0, 80))}`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`host must be http(s): ${url.protocol}`);
  }
  if (url.username || url.password) throw new Error("host URL must not embed credentials");
  return url.origin;
}

export async function fetchResource(url, { fetchImpl = fetch, timeoutMs = 15_000 } = {}) {
  try {
    const res = await fetchImpl(url, {
      redirect: "follow",
      headers: { accept: "text/html,application/json,*/*" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const headers = {};
    res.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    const body = (await res.text()).slice(0, MAX_BODY);
    return { ok: true, status: res.status, headers, body };
  } catch (error) {
    return { ok: false, status: 0, headers: {}, body: "", error: error?.message ?? String(error) };
  }
}

export const check = (name, status, detail, extra = {}) => ({ name, status, detail, ...extra });

const short = (sha) => (sha ? String(sha).slice(0, 12) : "?");

/** Compare the build identity a host serves with the expected commit. */
export async function verifyIdentity(host, { expectCommit, fetchImpl } = {}) {
  const res = await fetchResource(`${host}/build-identity.json`, { fetchImpl });
  if (!res.ok || res.status !== 200) {
    return {
      identity: null,
      checks: [check("build-identity", "fail", `GET ${host}/build-identity.json -> ${res.ok ? res.status : `error: ${res.error}`}`)],
    };
  }
  const identity = parseIdentity(res.body);
  if (!identity) {
    return {
      identity: null,
      checks: [check("build-identity", "fail", `${host}/build-identity.json is not a valid build identity (is the SPA fallback serving HTML?)`)],
    };
  }
  if (!expectCommit) {
    return {
      identity,
      checks: [check("build-identity", "skipped", `no expected commit supplied; host serves ${short(identity.commit)}`)],
    };
  }
  const same = identity.commit === expectCommit.toLowerCase();
  return {
    identity,
    checks: [
      check(
        "build-identity",
        same ? "pass" : "fail",
        same
          ? `serves expected commit ${short(identity.commit)}`
          : `expected commit ${short(expectCommit)} but host serves ${short(identity.commit)} (lockfile ${short(identity.lockfileSha256)}, receipt ${identity.receiptId})`,
      ),
    ],
  };
}

/** Verify every host and compare identities across hosts. */
export async function verifyHosts(hosts, { expectCommit, fetchImpl } = {}) {
  const origins = [...new Set(hosts.map(normalizeHost))];
  const results = [];
  for (const host of origins) {
    const { identity, checks } = await verifyIdentity(host, { expectCommit, fetchImpl });
    results.push({ host, identity, checks });
  }
  const crossChecks = [];
  if (results.length > 1) {
    const commits = new Set(results.map((r) => r.identity?.commit ?? "unreadable"));
    crossChecks.push(
      check(
        "hosts-agree",
        commits.size === 1 && !commits.has("unreadable") ? "pass" : "fail",
        results.map((r) => `${r.host}=${short(r.identity?.commit)}`).join(" vs "),
      ),
    );
  }
  const all = [...results.flatMap((r) => r.checks), ...crossChecks];
  return {
    schema: 1,
    expectCommit: expectCommit ?? null,
    hosts: results,
    checks: crossChecks,
    status: all.some((c) => c.status === "fail") ? "fail" : all.every((c) => c.status === "skipped") ? "skipped" : "pass",
  };
}

export function formatHostReport(report) {
  const lines = [`release host verification: ${report.status.toUpperCase()} (expected ${short(report.expectCommit)})`];
  for (const h of report.hosts) {
    const id = h.identity ? `commit ${h.identity.commit} lockfile ${h.identity.lockfileSha256} receipt ${h.identity.receiptId}` : "no readable identity";
    lines.push(`- ${h.host}: ${id}`);
    for (const c of h.checks) lines.push(`    [${c.status}] ${c.name}${c.route ? ` ${c.route}` : ""}: ${c.detail}`);
  }
  for (const c of report.checks) lines.push(`  [${c.status}] ${c.name}: ${c.detail}`);
  return lines.join("\n");
}
