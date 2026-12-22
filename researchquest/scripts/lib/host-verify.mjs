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
export async function verifyHosts(hosts, { expectCommit, fetchImpl, config, routes } = {}) {
  const origins = [...new Set(hosts.map(normalizeHost))];
  const results = [];
  for (const host of origins) {
    const { identity, checks } = await verifyIdentity(host, { expectCommit, fetchImpl });
    if (config) checks.push(...(await verifyHosting(host, { config, routes, fetchImpl })));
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

// ---------------------------------------------------------------------------
// Hosting boundary: response headers and SPA rewrites (vercel.base.json).
// ---------------------------------------------------------------------------

/**
 * Expected headers for a path, from the checked-in Vercel rules. Rules whose
 * value depends on the deployment (the CSP) are listed in `present`: the
 * header must exist but its value is not compared.
 */
export function expectedHeaders(config, requestPath) {
  const exact = {};
  for (const { source, headers } of config.headers) {
    if (!new RegExp(`^${source}$`).test(requestPath)) continue;
    for (const { key, value } of headers) exact[key.toLowerCase()] = value;
  }
  return { exact, present: ["content-security-policy"] };
}

function compareHeaders(res, expected) {
  const problems = [];
  for (const [key, value] of Object.entries(expected.exact)) {
    const actual = res.headers[key];
    if (actual === undefined) problems.push(`missing ${key}`);
    else if (actual !== value) problems.push(`${key} is "${actual.slice(0, 120)}", expected "${value}"`);
  }
  for (const key of expected.present) if (res.headers[key] === undefined) problems.push(`missing ${key}`);
  return problems;
}

const looksLikeShell = (res) =>
  /text\/html/i.test(res.headers["content-type"] ?? "") && /<div[^>]+id=["']root["']/.test(res.body);

/** Check document headers, the SPA deep link and one built asset on a host. */
export async function verifyHosting(host, { config, routes = ["/"], fetchImpl } = {}) {
  const checks = [];
  let assetPath = null;
  for (const route of routes) {
    const res = await fetchResource(`${host}${route}`, { fetchImpl });
    if (!res.ok || res.status !== 200) {
      checks.push(check("document", "fail", `${host}${route} -> ${res.ok ? `HTTP ${res.status}` : `error: ${res.error}`} (expected the SPA shell)`, { route }));
      continue;
    }
    if (!looksLikeShell(res)) {
      checks.push(check("document", "fail", `${host}${route} returned 200 but not the SPA shell (content-type "${res.headers["content-type"] ?? "none"}")`, { route }));
      continue;
    }
    const problems = compareHeaders(res, expectedHeaders(config, route));
    checks.push(
      check("document", problems.length ? "fail" : "pass", problems.length ? `${host}${route}: ${problems.join("; ")}` : "SPA shell with expected headers", { route }),
    );
    assetPath ??= /\/assets\/[^"'\s>]+\.js/.exec(res.body)?.[0] ?? null;
  }
  if (!assetPath) {
    checks.push(check("asset", "skipped", "no built /assets/*.js reference found in a passing document, asset headers not checked"));
  } else {
    const res = await fetchResource(`${host}${assetPath}`, { fetchImpl });
    const problems = res.ok && res.status === 200 ? compareHeaders(res, expectedHeaders(config, assetPath)) : [`HTTP ${res.status || res.error}`];
    if (res.ok && res.status === 200 && looksLikeShell(res)) problems.push("served the SPA shell instead of the asset");
    checks.push(check("asset", problems.length ? "fail" : "pass", problems.length ? `${host}${assetPath}: ${problems.join("; ")}` : "immutable asset headers as expected", { route: assetPath }));
  }
  return checks;
}
