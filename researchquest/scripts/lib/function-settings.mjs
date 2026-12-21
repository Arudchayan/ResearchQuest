/**
 * Read-only receipt comparing deployed Edge function settings with the
 * checked-in contract in supabase/config.toml. It never changes a deployment
 * and only emits slugs, versions and verify_jwt modes (no credentials).
 */

/** Parse `[functions.<slug>]` tables: `enabled` and `verify_jwt` booleans. */
export function parseFunctionContract(toml) {
  const contract = {};
  let current = null;
  for (const raw of toml.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const table = /^\[functions\.([A-Za-z0-9_-]+)\]$/.exec(line);
    if (table) {
      current = { enabled: true, verifyJwt: null };
      contract[table[1]] = current;
      continue;
    }
    if (/^\[/.test(line)) {
      current = null;
      continue;
    }
    const kv = current && /^(enabled|verify_jwt)\s*=\s*(true|false)$/.exec(line);
    if (kv) current[kv[1] === "enabled" ? "enabled" : "verifyJwt"] = kv[2] === "true";
  }
  return contract;
}

/** Accept the Management API list shape or `{ functions: [...] }`. */
export function normalizeDeployed(json) {
  const list = Array.isArray(json) ? json : json?.functions;
  if (!Array.isArray(list)) throw new Error("deployed settings must be an array (or {functions: [...]})");
  return list.map((f) => ({
    slug: String(f.slug ?? f.name ?? ""),
    verifyJwt: typeof f.verify_jwt === "boolean" ? f.verify_jwt : f.verifyJwt ?? null,
    version: f.version ?? null,
    status: f.status ?? null,
  }));
}

const mode = (v) => (v === true ? "verify_jwt=true" : v === false ? "verify_jwt=false" : "unknown");

export function compareFunctionSettings(contract, deployedJson) {
  const deployed = normalizeDeployed(deployedJson);
  const bySlug = new Map(deployed.map((f) => [f.slug, f]));
  const rows = [];
  for (const [slug, expected] of Object.entries(contract)) {
    if (!expected.enabled) continue;
    const actual = bySlug.get(slug);
    if (!actual) {
      rows.push({ slug, status: "fail", expected: mode(expected.verifyJwt), actual: "not deployed", version: null });
    } else if (expected.verifyJwt === null || actual.verifyJwt === null) {
      rows.push({ slug, status: "fail", expected: mode(expected.verifyJwt), actual: mode(actual.verifyJwt), version: actual.version, note: "mode not readable" });
    } else {
      const ok = expected.verifyJwt === actual.verifyJwt;
      rows.push({ slug, status: ok ? "pass" : "fail", expected: mode(expected.verifyJwt), actual: mode(actual.verifyJwt), version: actual.version });
    }
  }
  for (const f of deployed) {
    if (!contract[f.slug]) {
      rows.push({ slug: f.slug, status: "fail", expected: "not in supabase/config.toml", actual: mode(f.verifyJwt), version: f.version, note: "undeclared function" });
    }
  }
  return { schema: 1, status: rows.some((r) => r.status === "fail") ? "fail" : "pass", functions: rows };
}

export function formatFunctionReport(report) {
  const lines = [`edge function settings: ${report.status.toUpperCase()}`];
  for (const r of report.functions) {
    lines.push(`  [${r.status}] ${r.slug}: current ${r.actual}, expected ${r.expected}${r.version != null ? ` (version ${r.version})` : ""}${r.note ? ` - ${r.note}` : ""}`);
  }
  return lines.join("\n");
}

/**
 * GET-only fetch of deployed settings. A bearer token from the environment is
 * optional (the Management API needs one) and is never printed or stored.
 */
export async function fetchDeployed(url, { token, fetchImpl = fetch } = {}) {
  const u = new URL(url);
  if (u.protocol !== "https:" && u.hostname !== "127.0.0.1" && u.hostname !== "localhost") {
    throw new Error("deployed settings URL must be https");
  }
  const res = await fetchImpl(u, {
    method: "GET",
    headers: { accept: "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`deployed settings request failed: HTTP ${res.status}`);
  return res.json();
}
